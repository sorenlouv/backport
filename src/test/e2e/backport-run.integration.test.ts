/**
 * End-to-end tests for `backportRun` that run real git commands, with the Github API mocked.
 * No network access or credentials are needed.
 *
 * Backport clones from and pushes to `https://x-access-token:<token>@github.com/<owner>/<repo>.git`.
 * The git config used by these tests rewrites that url (via `insteadOf`) to a bare repository in the sandbox.
 * So everything between the options and the push is real: clone, fetch, cherry-pick, conflict handling and push.
 */

import childProcess from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { findUp } from 'find-up';
import type { Mock } from 'vitest';
import type { BackportResponse } from '../../entrypoint.api.js';
import { backportRun } from '../../entrypoint.api.js';
import { logger } from '../../lib/logger.js';
import {
  cleanupFetchMock,
  mockFetchResponse,
  mockGraphqlRequest,
  setupFetchMock,
} from '../helpers/mock-fetch.js';
import { getSandboxPath, resetSandbox } from '../helpers/sandbox.js';

const execFile = promisify(childProcess.execFile);

const GRAPHQL_URL = 'http://localhost/graphql';
const REST_URL = 'http://localhost/rest';
const GITHUB_TOKEN = 'my-token';

const sandboxPath = getSandboxPath({ filename: import.meta.filename });
const remotesPath = path.join(sandboxPath, 'remotes');
const upstreamRepoPath = path.join(remotesPath, 'my-org/my-repo.git');
const forkRepoPath = path.join(remotesPath, 'my-user/my-repo.git');
const homePath = path.join(sandboxPath, 'home');
const gitConfigPath = path.join(sandboxPath, 'gitconfig');

vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

type SourceCommit = { sha: string; message: string; pullNumber: number };

describe('backportRun with real git', () => {
  let cleanCommit: SourceCommit;
  let conflictingCommit: SourceCommit;

  // creates the remote repositories and points git and backport at the sandbox
  async function setup() {
    await resetSandbox(sandboxPath);
    await fs.mkdir(homePath, { recursive: true });

    // Use a dedicated git config instead of the one on the machine.
    // It redirects Github urls to the bare repositories in the sandbox.
    await fs.writeFile(
      gitConfigPath,
      [
        '[user]',
        '  name = Git Committer',
        '  email = committer@example.com',
        '[init]',
        '  defaultBranch = main',
        `[url "${remotesPath}/"]`,
        `  insteadOf = https://x-access-token:${GITHUB_TOKEN}@github.com/`,
      ].join('\n'),
    );
    vi.stubEnv('GIT_CONFIG_GLOBAL', gitConfigPath);
    vi.stubEnv('GIT_CONFIG_NOSYSTEM', '1');

    // backport stores its config and the cloned repositories in the home directory
    vi.spyOn(os, 'homedir').mockReturnValue(homePath);

    // there is no project config (`.backportrc.json`)
    vi.mocked(findUp).mockResolvedValue(undefined as any);

    ({ cleanCommit, conflictingCommit } = await createRemoteRepositories());

    setupFetchMock();
  }

  function teardown() {
    vi.unstubAllEnvs();
    cleanupFetchMock();
  }

  function runBackport(
    commit: SourceCommit,
    options: Parameters<typeof backportRun>[0]['options'] = {},
    { exitCodeOnFailure = false }: { exitCodeOnFailure?: boolean } = {},
  ) {
    return backportRun({
      exitCodeOnFailure,
      options: {
        repoOwner: 'my-org',
        repoName: 'my-repo',
        githubToken: GITHUB_TOKEN,
        githubApiBaseUrlV3: REST_URL,
        githubApiBaseUrlV4: GRAPHQL_URL,
        interactive: false,
        sha: commit.sha,
        targetBranches: ['7.x'],
        ...options,
      },
    });
  }

  describe('when the commit applies cleanly', () => {
    const backportBranch = 'backport/7.x/pr-42';
    let response: BackportResponse;
    let api: ReturnType<typeof mockGithubApi>;
    let logMessages: string[];

    // the backport runs once, and each test inspects a part of the outcome
    beforeAll(async () => {
      await setup();
      api = mockGithubApi(cleanCommit);
      response = await runBackport(cleanCommit);

      // the logger is mocked for all tests, and mocks are cleared before every test
      const { spy } = logger as unknown as { spy: Mock<(msg: string) => void> };
      logMessages = spy.mock.calls.map(([message]) => message);
    });

    afterAll(teardown);

    it('returns the created pull request', () => {
      expect(response.results).toEqual([
        {
          status: 'success',
          targetBranch: '7.x',
          pullRequestNumber: 100,
          pullRequestUrl: 'https://github.com/my-org/my-repo/pull/100',
        },
      ]);
    });

    it('pushes the backport branch to the fork only', async () => {
      expect(await listBranches(forkRepoPath)).toContain(backportBranch);
      expect(await listBranches(upstreamRepoPath)).toEqual(['7.x', 'main']);
    });

    it('cherry-picks the commit on top of the target branch', async () => {
      const parentSha = await git(
        forkRepoPath,
        'rev-parse',
        `${backportBranch}~1`,
      );
      const targetBranchSha = await git(upstreamRepoPath, 'rev-parse', '7.x');
      expect(parentSha).toBe(targetBranchSha);

      const changedFiles = await git(
        forkRepoPath,
        'show',
        '--format=',
        '--name-only',
        backportBranch,
      );
      expect(changedFiles).toBe('cherry.md');

      const message = await git(
        forkRepoPath,
        'log',
        '-1',
        '--format=%B',
        backportBranch,
      );
      expect(message).toBe(
        `Add cherry (#42)\n\n(cherry picked from commit ${cleanCommit.sha})`,
      );
    });

    it('keeps the author of the source commit', async () => {
      const author = await git(
        forkRepoPath,
        'log',
        '-1',
        '--format=%an <%ae>',
        backportBranch,
      );
      expect(author).toBe('Source Author <author@example.com>');
    });

    it('creates the pull request from the fork', () => {
      expect(api.createPullRequestCalls).toEqual([
        expect.objectContaining({
          title: '[7.x] Add cherry (#42)',
          head: `my-user:${backportBranch}`,
          base: '7.x',
        }),
      ]);
    });

    it('posts a status comment on the source pull request', () => {
      expect(api.statusCommentCalls).toHaveLength(1);
      expect(api.statusCommentCalls[0].body).toContain(
        '## 💚 All backports created successfully',
      );
    });

    // Consumers forward the log to their own output, where an error stands out.
    // E.g. kibana-github-actions turns every error into an annotation on the workflow run.
    it('does not log errors or warnings', () => {
      expect(logMessages).not.toEqual([]);
      expect(
        logMessages.filter(
          (message) =>
            message.startsWith('[ERROR]') || message.startsWith('[WARN]'),
        ),
      ).toEqual([]);
    });

    it('removes the local backport branch after pushing', async () => {
      const repoPath = path.join(
        homePath,
        '.backport/repositories/my-org/my-repo',
      );
      expect(await listBranches(repoPath)).not.toContain(backportBranch);
    });
  });

  describe('when the commit conflicts with the target branch', () => {
    const backportBranch = 'backport/7.x/pr-43';

    beforeEach(setup);
    afterEach(teardown);

    it('fails with the conflicting files and does not push', async () => {
      const api = mockGithubApi(conflictingCommit);
      const response = await runBackport(conflictingCommit, {
        publishStatusCommentOnFailure: true,
      });

      expect(response.results).toEqual([
        {
          status: 'error',
          targetBranch: '7.x',
          errorCode: 'merge-conflict-exception',
          errorMessage:
            'Commit could not be cherrypicked due to conflicts in: fruits.md',
          errorContext: expect.objectContaining({
            code: 'merge-conflict-exception',
            conflictingFiles: ['fruits.md'],
          }),
        },
      ]);

      expect(await listBranches(forkRepoPath)).not.toContain(backportBranch);
      expect(api.createPullRequestCalls).toHaveLength(0);

      expect(api.statusCommentCalls).toHaveLength(1);
      expect(api.statusCommentCalls[0].body).toContain(
        'Backport failed because of merge conflicts',
      );
    });

    it('commits the conflict markers when `conflictResolution` is "commit"', async () => {
      const api = mockGithubApi(conflictingCommit);
      const response = await runBackport(conflictingCommit, {
        conflictResolution: 'commit',
      });

      expect(response.results).toEqual([
        expect.objectContaining({ status: 'success', targetBranch: '7.x' }),
      ]);

      const file = await git(
        forkRepoPath,
        'show',
        `${backportBranch}:fruits.md`,
      );
      expect(file).toBe(
        [
          'apple',
          '<<<<<<< HEAD',
          'bilberry',
          '=======',
          'blueberry',
          `>>>>>>> ${conflictingCommit.sha.slice(0, 7)} (Change banana to blueberry (#43))`,
        ].join('\n'),
      );

      expect(api.createPullRequestCalls).toHaveLength(1);
      expect(api.createPullRequestCalls[0].body).toContain(
        'The following files contain committed conflict markers:\n - `fruits.md`',
      );
    });

    it('takes the incoming change when `conflictResolution` is "theirs"', async () => {
      const api = mockGithubApi(conflictingCommit);
      const response = await runBackport(conflictingCommit, {
        conflictResolution: 'theirs',
      });

      expect(response.results).toEqual([
        expect.objectContaining({ status: 'success', targetBranch: '7.x' }),
      ]);

      const file = await git(
        forkRepoPath,
        'show',
        `${backportBranch}:fruits.md`,
      );
      expect(file).toBe('apple\nblueberry');

      expect(api.createPullRequestCalls).toHaveLength(1);
      expect(api.createPullRequestCalls[0].body).toContain(
        'This PR was created with conflicts auto-resolved in favor of the source commit',
      );
    });
  });

  describe('when labels and reviewers cannot be added to the pull request', () => {
    beforeEach(setup);
    afterEach(teardown);

    it('reports a successful backport with warnings', async () => {
      // registered before `mockGithubApi`, so they take precedence over its successful responses
      mockFetchResponse({
        url: `${REST_URL}/repos/my-org/my-repo/issues/100/labels`,
        method: 'POST',
        statusCode: 403,
        responseBody: { message: 'Resource not accessible by integration' },
      });
      mockFetchResponse({
        url: `${REST_URL}/repos/my-org/my-repo/pulls/100/requested_reviewers`,
        method: 'POST',
        statusCode: 422,
        responseBody: {
          message:
            'Reviews may only be requested from collaborators. One or more of the users or teams you specified is not a collaborator of the my-org/my-repo repository.',
        },
      });
      mockGithubApi(cleanCommit);

      const response = await runBackport(cleanCommit, {
        targetPRLabels: ['backport'],
        reviewers: ['not-a-collaborator'],
      });

      expect(response.results).toEqual([
        {
          status: 'success',
          targetBranch: '7.x',
          pullRequestNumber: 100,
          pullRequestUrl: 'https://github.com/my-org/my-repo/pull/100',
          warnings: [
            {
              code: 'add-reviewers-failed',
              message:
                'Could not request reviews from not-a-collaborator on #100: Reviews may only be requested from collaborators. One or more of the users or teams you specified is not a collaborator of the my-org/my-repo repository.',
            },
            {
              code: 'add-labels-failed',
              message:
                'Could not add the labels backport to #100: Resource not accessible by integration',
            },
          ],
        },
      ]);
    });
  });

  // The CLI exits with `process.exitCode`
  describe('exit code', () => {
    beforeEach(async () => {
      process.exitCode = undefined;
      await setup();
    });
    afterEach(() => {
      teardown();
      process.exitCode = undefined;
    });

    it('is 1 when the backport to the target branch fails', async () => {
      mockGithubApi(conflictingCommit);
      const response = await runBackport(
        conflictingCommit,
        {},
        { exitCodeOnFailure: true },
      );

      expect(response.results).toEqual([
        expect.objectContaining({
          status: 'error',
          errorCode: 'merge-conflict-exception',
        }),
      ]);
      expect(process.exitCode).toBe(1);
    });

    it('is 1 when the backport to one of the target branches fails', async () => {
      mockGithubApi(cleanCommit);
      // the second target branch does not exist
      mockGraphqlRequest({
        apiBaseUrl: GRAPHQL_URL,
        operationName: 'GetBranchId',
        body: { data: { repository: { ref: null } } },
      });
      const response = await runBackport(
        cleanCommit,
        { targetBranches: ['7.x', 'missing-branch'] },
        { exitCodeOnFailure: true },
      );

      expect(response.results).toEqual([
        expect.objectContaining({ status: 'success', targetBranch: '7.x' }),
        expect.objectContaining({
          status: 'error',
          targetBranch: 'missing-branch',
        }),
      ]);
      expect(process.exitCode).toBe(1);
    });

    it('is not set when the backports to all target branches succeed', async () => {
      mockGithubApi(cleanCommit);
      const response = await runBackport(
        cleanCommit,
        {},
        { exitCodeOnFailure: true },
      );

      expect(response.results).toEqual([
        expect.objectContaining({ status: 'success', targetBranch: '7.x' }),
      ]);
      expect(process.exitCode).toBeUndefined();
    });

    // e.g. backport-github-action and kibana-github-actions, which read the results instead
    it('is not set when `exitCodeOnFailure` is false', async () => {
      mockGithubApi(conflictingCommit);
      const response = await runBackport(conflictingCommit);

      expect(response.results).toEqual([
        expect.objectContaining({ status: 'error' }),
      ]);
      expect(process.exitCode).toBeUndefined();
    });
  });

  describe('when `fork` is disabled', () => {
    beforeEach(setup);
    afterEach(teardown);
    it('pushes the backport branch to the upstream repository', async () => {
      const api = mockGithubApi(cleanCommit);
      const response = await runBackport(cleanCommit, { fork: false });

      expect(response.results).toEqual([
        expect.objectContaining({ status: 'success', targetBranch: '7.x' }),
      ]);

      expect(await listBranches(upstreamRepoPath)).toContain(
        'backport/7.x/pr-42',
      );
      expect(api.createPullRequestCalls).toEqual([
        expect.objectContaining({ head: 'my-org:backport/7.x/pr-42' }),
      ]);
    });
  });

  describe('when the home directory is read-only', () => {
    beforeEach(async () => {
      await setup();
      await fs.chmod(homePath, 0o555);
    });

    afterEach(async () => {
      await fs.chmod(homePath, 0o755);
      teardown();
    });

    it('backports without the global config when a `workdir` is given', async () => {
      const api = mockGithubApi(cleanCommit);
      const response = await runBackport(cleanCommit, {
        workdir: path.join(sandboxPath, 'workdir'),
      });

      expect(response.results).toEqual([
        expect.objectContaining({ status: 'success', targetBranch: '7.x' }),
      ]);
      expect(api.createPullRequestCalls).toHaveLength(1);
      expect(await fs.readdir(homePath)).toEqual([]);
    });
  });

  describe('when `sourceBranch` does not exist', () => {
    beforeEach(setup);
    afterEach(teardown);

    // the source branch is checked out after the push, to clean up the backport branch
    it('fails with an unhandled error for the target branch', async () => {
      const api = mockGithubApi(cleanCommit);
      const response = await runBackport(cleanCommit, { sourceBranch: 'foo' });

      expect(response.results).toEqual([
        expect.objectContaining({
          status: 'error',
          targetBranch: '7.x',
          errorCode: 'unhandled-exception',
          errorMessage: expect.stringContaining(
            "error: pathspec 'foo' did not match any file(s) known to git",
          ),
        }),
      ]);
      expect(api.createPullRequestCalls).toHaveLength(0);
    });
  });

  describe('when `dryRun` is enabled', () => {
    beforeEach(setup);
    afterEach(teardown);
    it('does not push, create a pull request or post a status comment', async () => {
      const api = mockGithubApi(cleanCommit);
      const response = await runBackport(cleanCommit, { dryRun: true });

      expect(response.results).toEqual([
        expect.objectContaining({
          status: 'success',
          pullRequestUrl: 'this-is-a-dry-run',
        }),
      ]);

      expect(await listBranches(forkRepoPath)).toEqual(['7.x', 'main']);
      expect(api.createPullRequestCalls).toHaveLength(0);
      expect(api.statusCommentCalls).toHaveLength(0);
    });
  });
});

// runs git without a shell, so arguments need no quoting
async function git(cwd: string, ...args: string[]) {
  const { stdout } = await execFile('git', args, { cwd });
  return stdout.trim();
}

async function listBranches(repoPath: string) {
  const branches = await git(repoPath, 'branch', '--format=%(refname:short)');
  return branches.split('\n').toSorted((a, b) => a.localeCompare(b));
}

/**
 * Creates the upstream repository (`my-org/my-repo`) and a fork of it (`my-user/my-repo`) as bare repositories:
 *
 *   main: [initial] - [Add cherry (#42)] - [Change banana to blueberry (#43)]
 *   7.x:  [initial] - [Change banana to bilberry]
 *
 * "Add cherry" applies cleanly to `7.x`. "Change banana to blueberry" conflicts with it.
 */
async function createRemoteRepositories() {
  const seedPath = path.join(sandboxPath, 'seed');
  await fs.mkdir(seedPath, { recursive: true });
  await fs.mkdir(path.dirname(upstreamRepoPath), { recursive: true });
  await fs.mkdir(path.dirname(forkRepoPath), { recursive: true });

  async function commitFile(
    filename: string,
    content: string,
    message: string,
  ) {
    await fs.writeFile(path.join(seedPath, filename), content);
    await git(seedPath, 'add', filename);
    await git(
      seedPath,
      '-c',
      'user.name=Source Author',
      '-c',
      'user.email=author@example.com',
      'commit',
      `--message=${message}`,
    );
    return git(seedPath, 'rev-parse', 'HEAD');
  }

  await git(seedPath, 'init');
  await commitFile('fruits.md', 'apple\nbanana\n', 'Add fruits');
  await git(seedPath, 'branch', '7.x');

  const cleanSha = await commitFile(
    'cherry.md',
    'cherry\n',
    'Add cherry (#42)',
  );
  const conflictingSha = await commitFile(
    'fruits.md',
    'apple\nblueberry\n',
    'Change banana to blueberry (#43)',
  );

  await git(seedPath, 'checkout', '7.x');
  await commitFile(
    'fruits.md',
    'apple\nbilberry\n',
    'Change banana to bilberry',
  );

  await git(sandboxPath, 'clone', '--bare', seedPath, upstreamRepoPath);
  await git(sandboxPath, 'clone', '--bare', upstreamRepoPath, forkRepoPath);

  return {
    cleanCommit: {
      sha: cleanSha,
      message: 'Add cherry (#42)',
      pullNumber: 42,
    },
    conflictingCommit: {
      sha: conflictingSha,
      message: 'Change banana to blueberry (#43)',
      pullNumber: 43,
    },
  };
}

// Mocks the Github API requests for backporting a single commit
function mockGithubApi(commit: SourceCommit) {
  mockGraphqlRequest({
    apiBaseUrl: GRAPHQL_URL,
    operationName: 'GithubConfigOptions',
    headers: { 'x-oauth-scopes': 'repo' },
    body: {
      data: {
        viewer: { login: 'my-user' },
        repository: {
          isPrivate: false,
          illegalBackportBranch: null,
          defaultBranchRef: {
            name: 'main',
            target: {
              __typename: 'Commit',
              remoteConfigHistory: { edges: [] },
            },
          },
        },
      },
    },
  });

  mockGraphqlRequest({
    apiBaseUrl: GRAPHQL_URL,
    operationName: 'CommitsBySha',
    body: {
      data: {
        repository: {
          object: {
            __typename: 'Commit',
            repository: { name: 'my-repo', owner: { login: 'my-org' } },
            sha: commit.sha,
            message: commit.message,
            committedDate: '2024-01-15T00:00:00Z',
            author: { name: 'Source Author', email: 'author@example.com' },
            associatedPullRequests: {
              edges: [
                {
                  node: {
                    title: commit.message,
                    url: `https://github.com/my-org/my-repo/pull/${commit.pullNumber}`,
                    number: commit.pullNumber,
                    labels: { nodes: [] },
                    baseRefName: 'main',
                    mergeCommit: {
                      __typename: 'Commit',
                      remoteConfigHistory: { edges: [] },
                      sha: commit.sha,
                      message: commit.message,
                    },
                    timelineItems: { edges: [] },
                  },
                },
              ],
            },
          },
        },
      },
    },
  });

  // on conflict: looks for unbackported commits that touched the conflicting file
  mockGraphqlRequest({
    apiBaseUrl: GRAPHQL_URL,
    operationName: 'CommitsByAuthor',
    body: {
      data: {
        repository: {
          ref: { target: { __typename: 'Commit', history: { edges: [] } } },
        },
      },
    },
  });

  // validates that the target branch exists
  mockGraphqlRequest({
    apiBaseUrl: GRAPHQL_URL,
    operationName: 'GetBranchId',
    body: { data: { repository: { ref: { id: 'branch-ref-id' } } } },
  });

  const createPullRequestCalls = mockFetchResponse({
    url: `${REST_URL}/repos/my-org/my-repo/pulls`,
    method: 'POST',
    responseBody: {
      number: 100,
      html_url: 'https://github.com/my-org/my-repo/pull/100',
    },
  });

  // labels added to the target pull request
  mockFetchResponse({
    url: `${REST_URL}/repos/my-org/my-repo/issues/100/labels`,
    method: 'POST',
    responseBody: {},
  });

  const statusCommentCalls = mockFetchResponse({
    url: `${REST_URL}/repos/my-org/my-repo/issues/${commit.pullNumber}/comments`,
    method: 'POST',
    responseBody: {},
  });

  return { createPullRequestCalls, statusCommentCalls };
}
