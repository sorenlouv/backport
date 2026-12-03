import { Octokit } from '@octokit/rest';
import type { BackportResponse } from '../../entrypoint.api.js';
import { backportRun } from '../../entrypoint.api.js';
import { getShortSha } from '../../lib/github/commit-formatters.js';
import { getDevGithubToken } from '../helpers/get-dev-github-token.js';
import {
  deleteBranchIfExists,
  getSuccessResult,
  listBranchNames,
} from '../helpers/github-fixture-repos.js';
import { getAuthenticatedUser } from '../helpers/github-user.js';
import { getSandboxPath, resetSandbox } from '../helpers/sandbox.js';

vi.unmock('find-up');

vi.setConfig({ testTimeout: 25_000, hookTimeout: 25_000 });

const githubToken = getDevGithubToken();
const octokit = new Octokit({ auth: githubToken });
const sandboxPath = getSandboxPath({ filename: import.meta.filename });

// repo
const REPO_OWNER = 'backport-org';
const REPO_NAME = 'integration-test';

// In fork mode, backport pushes to the authenticated user's fork, which must exist
const FORK_OWNER = getAuthenticatedUser();

// commit 1
const COMMIT_SHA_1 = '5bf29b7d847ea3dbde9280448f0f62ad0f22d3ad';
const BRANCH_WITH_ONE_COMMIT = `backport/7.x/commit-${getShortSha(
  COMMIT_SHA_1,
)}`;

// commit 2
const COMMIT_SHA_2 = '59d6ff1ca90a4ce210c0a4f0e159214875c19d60';
const BRANCH_WITH_TWO_COMMITS = `backport/7.x/commit-${getShortSha(
  COMMIT_SHA_1,
)}_commit-${getShortSha(COMMIT_SHA_2)}`;

describe('entrypoint.module', () => {
  describe('when a single commit is backported', () => {
    let res: BackportResponse;
    let pullRequestResponse: Awaited<ReturnType<typeof octokit.pulls.get>>;

    beforeAll(async () => {
      await resetState();
      res = await backportRun({
        options: {
          workdir: sandboxPath,
          githubToken,
          repoOwner: 'backport-org',
          repoName: 'integration-test',
          sha: COMMIT_SHA_1,
          targetBranches: ['7.x'],
        },
      });

      const { pullRequestNumber } = getSuccessResult(res.results[0]);

      pullRequestResponse = await octokit.pulls.get({
        owner: REPO_OWNER,
        repo: REPO_NAME,
        pull_number: pullRequestNumber,
      });
    });

    it('returns the backport result', () => {
      expect(res).toEqual({
        commits: [
          {
            author: { email: 'sorenlouv@gmail.com', name: 'Søren Louv-Jansen' },
            targetPullRequestStates: [],
            sourceBranch: 'master',
            sourceCommit: {
              committedDate: '2020-08-15T10:37:41Z',
              message: 'Add ❤️ emoji',
              sha: COMMIT_SHA_1,
              branchLabelMapping: undefined,
            },
            suggestedTargetBranches: [],
            sourcePullRequest: undefined,
          },
        ],
        results: [
          {
            pullRequestNumber: expect.any(Number),
            pullRequestUrl: expect.stringContaining(
              'https://github.com/backport-org/integration-test/pull/',
            ),
            status: 'success',
            targetBranch: '7.x',
          },
        ],
      });
    });

    it('pull request: status code', () => {
      expect(pullRequestResponse.status).toEqual(200);
    });

    it('pull request: title', () => {
      expect(pullRequestResponse.data.title).toEqual('[7.x] Add ❤️ emoji');
    });

    it('pull request: body', () => {
      expect(pullRequestResponse.data.body).toMatchInlineSnapshot(`
        "# Backport

        This will backport the following commits from \`master\` to \`7.x\`:
         - Add ❤️ emoji (5bf29b7d)

        <!--- Backport version: 1.2.3-mocked -->

        ### Questions ?
        Please refer to the [Backport tool documentation](https://github.com/sorenlouv/backport)"
      `);
    });

    it('pull request: head branch is in fork repo', () => {
      expect(pullRequestResponse.data.head.label).toEqual(
        `${FORK_OWNER}:${BRANCH_WITH_ONE_COMMIT}`,
      );
    });

    it('pull request: base branch', () => {
      expect(pullRequestResponse.data.base.label).toEqual('backport-org:7.x');
    });

    it('does not create a backport branch in origin (backport-org/integration-test)', async () => {
      expect(await getBackportBranches(REPO_OWNER)).toEqual([]);
    });

    it('creates the backport branch in the fork', async () => {
      expect(await getBackportBranches(FORK_OWNER)).toEqual([
        BRANCH_WITH_ONE_COMMIT,
      ]);
    });
  });

  describe('when two commits are backported', () => {
    let res: BackportResponse;
    let pullRequestResponse: Awaited<ReturnType<typeof octokit.pulls.get>>;

    beforeAll(async () => {
      await resetState();
      res = await backportRun({
        options: {
          workdir: sandboxPath,
          githubToken,
          repoOwner: 'backport-org',
          repoName: 'integration-test',
          sha: [COMMIT_SHA_1, COMMIT_SHA_2],
          targetBranches: ['7.x'],
        },
      });

      const { pullRequestNumber } = getSuccessResult(res.results[0]);

      pullRequestResponse = await octokit.pulls.get({
        owner: REPO_OWNER,
        repo: REPO_NAME,
        pull_number: pullRequestNumber,
      });
    });

    it('returns the backport result containing both commits', () => {
      expect(res).toEqual({
        commits: [
          {
            author: { email: 'sorenlouv@gmail.com', name: 'Søren Louv-Jansen' },
            targetPullRequestStates: [],
            sourceBranch: 'master',
            sourceCommit: {
              committedDate: '2020-08-15T10:37:41Z',
              message: 'Add ❤️ emoji',
              sha: COMMIT_SHA_1,
              branchLabelMapping: undefined,
            },
            suggestedTargetBranches: [],
            sourcePullRequest: undefined,
          },
          {
            author: { email: 'sorenlouv@gmail.com', name: 'Søren Louv-Jansen' },
            suggestedTargetBranches: [],
            targetPullRequestStates: [],
            sourceBranch: 'master',
            sourceCommit: {
              committedDate: '2020-08-15T10:44:04Z',
              message: 'Add family emoji (#2)',
              sha: COMMIT_SHA_2,
            },
            sourcePullRequest: undefined,
          },
        ],
        results: [
          {
            pullRequestNumber: expect.any(Number),
            pullRequestUrl: expect.stringContaining(
              'https://github.com/backport-org/integration-test/pull/',
            ),
            status: 'success',
            targetBranch: '7.x',
          },
        ],
      });
    });

    it('pull request: status code', () => {
      expect(pullRequestResponse.status).toEqual(200);
    });

    it('pull request: title', () => {
      expect(pullRequestResponse.data.title).toEqual(
        '[7.x] Add ❤️ emoji | Add family emoji (#2)',
      );
    });

    it('pull request: body', () => {
      expect(pullRequestResponse.data.body).toMatchInlineSnapshot(`
        "# Backport

        This will backport the following commits from \`master\` to \`7.x\`:
         - Add ❤️ emoji (5bf29b7d)
         - Add family emoji (#2) (59d6ff1c)

        <!--- Backport version: 1.2.3-mocked -->

        ### Questions ?
        Please refer to the [Backport tool documentation](https://github.com/sorenlouv/backport)"
      `);
    });

    it('pull request: head branch contains both commits in name', () => {
      expect(pullRequestResponse.data.head.label).toEqual(
        `${FORK_OWNER}:${BRANCH_WITH_TWO_COMMITS}`,
      );
    });

    it('pull request: base branch', () => {
      expect(pullRequestResponse.data.base.label).toEqual('backport-org:7.x');
    });
  });

  describe('when disabling fork mode', () => {
    let res: BackportResponse;
    let pullRequestResponse: Awaited<ReturnType<typeof octokit.pulls.get>>;

    beforeAll(async () => {
      await resetState();
      res = await backportRun({
        options: {
          fork: false,
          workdir: sandboxPath,
          githubToken,
          repoOwner: 'backport-org',
          repoName: 'integration-test',
          sha: COMMIT_SHA_1,
          targetBranches: ['7.x'],
        },
      });

      const { pullRequestNumber } = getSuccessResult(res.results[0]);

      pullRequestResponse = await octokit.pulls.get({
        owner: REPO_OWNER,
        repo: REPO_NAME,
        pull_number: pullRequestNumber,
      });
    });

    it('pull request: title', () => {
      expect(pullRequestResponse.data.title).toEqual('[7.x] Add ❤️ emoji');
    });

    it('pull request: body', () => {
      expect(pullRequestResponse.data.body).toMatchInlineSnapshot(`
        "# Backport

        This will backport the following commits from \`master\` to \`7.x\`:
         - Add ❤️ emoji (5bf29b7d)

        <!--- Backport version: 1.2.3-mocked -->

        ### Questions ?
        Please refer to the [Backport tool documentation](https://github.com/sorenlouv/backport)"
      `);
    });

    it('pull request: head branch is in origin (non-fork) repo', () => {
      expect(pullRequestResponse.data.head.label).toEqual(
        `backport-org:${BRANCH_WITH_ONE_COMMIT}`,
      );
    });

    it('pull request: base branch', () => {
      expect(pullRequestResponse.data.base.label).toEqual('backport-org:7.x');
    });

    it('returns pull request', () => {
      expect(res).toEqual({
        commits: [
          {
            author: { email: 'sorenlouv@gmail.com', name: 'Søren Louv-Jansen' },
            targetPullRequestStates: [],
            sourceBranch: 'master',
            sourceCommit: {
              committedDate: '2020-08-15T10:37:41Z',
              message: 'Add ❤️ emoji',
              sha: COMMIT_SHA_1,
              branchLabelMapping: undefined,
            },
            suggestedTargetBranches: [],
            sourcePullRequest: undefined,
          },
        ],
        results: [
          {
            pullRequestNumber: expect.any(Number),
            pullRequestUrl: expect.stringContaining(
              'https://github.com/backport-org/integration-test/pull/',
            ),
            status: 'success',
            targetBranch: '7.x',
          },
        ],
      });
    });

    it('creates the backport branch in origin (backport-org/integration-test)', async () => {
      expect(await getBackportBranches(REPO_OWNER)).toEqual([
        BRANCH_WITH_ONE_COMMIT,
      ]);
    });

    it('does not create a backport branch in the fork', async () => {
      expect(await getBackportBranches(FORK_OWNER)).toEqual([]);
    });
  });
});

// Only the branches backport creates, so that other branches in the repos do not affect the tests
async function getBackportBranches(owner: string) {
  const names = await listBranchNames(octokit, { owner, repo: REPO_NAME });
  return names.filter((name) => name.startsWith('backport/'));
}

// Deletes the branches that previous runs created, in origin and in the fork.
// Deleting the head branch of a pull request also closes the pull request.
async function resetState() {
  for (const owner of [REPO_OWNER, FORK_OWNER]) {
    const names = await listBranchNames(octokit, { owner, repo: REPO_NAME });
    for (const branch of names.filter((n) => n !== 'master' && n !== '7.x')) {
      await deleteBranchIfExists(octokit, { owner, repo: REPO_NAME, branch });
    }
  }

  await resetSandbox(sandboxPath);
}
