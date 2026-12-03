import crypto from 'node:crypto';
import { Octokit } from '@octokit/rest';
import type { ValidConfigOptions } from '../../../options/options.js';
import { createOptions } from '../../../test/factories.js';
import { getDevGithubToken } from '../../../test/helpers/get-dev-github-token.js';
import {
  closeOpenPullRequests,
  deleteBranchIfExists,
  listBranchNames,
} from '../../../test/helpers/github-fixture-repos.js';
import type { BackportError } from '../../backport-error.js';
import type { PullRequestPayload } from '../v3/create-pull-request/create-pull-request.js';
import { createPullRequest } from '../v3/create-pull-request/create-pull-request.js';
import { disablePullRequestAutoMerge } from './disable-pull-request-auto-merge.js';
import { enablePullRequestAutoMerge } from './enable-pull-request-auto-merge.js';
import { fetchPullRequestAutoMergeMethod } from './fetch-pull-request-auto-merge-method.js';

// The test repo requires auto-merge being enabled in options, as well as all merge types enabled (merge, squash, rebase)
// The test pull requests should be open, and not currently able to be merged (e.g. because it requires an approval),
// otherwise it will be merged when auto-merge is turned on
const TEST_REPO_OWNER = 'backport-org';
const TEST_REPO_NAME = 'repo-with-auto-merge-enabled';
const INITIAL_SHA = '70aa879411e95b6662f8ddcb80a944fc4444579f';
// the branches this test creates, and the pull requests from them
const TEST_BRANCH_PREFIX = 'test-';
const githubToken = getDevGithubToken();

vi.setConfig({ testTimeout: 20_000, hookTimeout: 60_000 });

// Github applies auto-merge changes asynchronously, so reading them back right away may return the previous state
const POLL_OPTIONS = { timeout: 10_000, interval: 1000 };

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// Github computes whether a pull request can be merged in the background, after it is created. Until then the merge state is UNKNOWN.
// Reading the merge state also starts the computation.
async function waitForMergeState(octokit: Octokit, pr: number) {
  for (let attempt = 0; attempt < 20; attempt++) {
    const { repository } = await octokit.graphql<{
      repository: { pullRequest: { mergeStateStatus: string } };
    }>(
      `query MergeStateStatus($owner: String!, $repo: String!, $pr: Int!) {
        repository(owner: $owner, name: $repo) {
          pullRequest(number: $pr) {
            mergeStateStatus
          }
        }
      }`,
      { owner: TEST_REPO_OWNER, repo: TEST_REPO_NAME, pr },
    );

    const { mergeStateStatus } = repository.pullRequest;
    if (mergeStateStatus !== 'UNKNOWN') {
      return mergeStateStatus;
    }
    await sleep(500);
  }

  throw new Error(`Github did not compute the merge state of #${pr}`);
}

async function getEnableAutoMergeError(
  options: ValidConfigOptions,
  pr: number,
) {
  try {
    await enablePullRequestAutoMerge(
      { ...options, autoMergeMethod: 'merge' },
      pr,
    );
  } catch (error) {
    const err = error as BackportError;
    return { code: err.errorContext.code, message: err.message };
  }
}

function resetReference(octokit: Octokit) {
  return octokit.rest.git.updateRef({
    owner: TEST_REPO_OWNER,
    repo: TEST_REPO_NAME,
    ref: 'heads/main',
    sha: INITIAL_SHA,
    force: true,
  });
}

async function closePr({ octokit, pr }: { octokit: Octokit; pr: number }) {
  await octokit.pulls.update({
    owner: TEST_REPO_OWNER,
    repo: TEST_REPO_NAME,
    pull_number: pr,
    state: 'closed',
  });
}

async function createPr({
  options,
  headBranch,
  baseBranch,
}: {
  options: ValidConfigOptions;
  headBranch: string;
  baseBranch: string;
}) {
  const prPayload: PullRequestPayload = {
    base: baseBranch,
    head: headBranch,
    body: 'testing...',
    owner: TEST_REPO_OWNER,
    repo: TEST_REPO_NAME,
    title: 'my pr title',
    draft: false,
  };

  const { number } = await createPullRequest({ options, prPayload });
  return number;
}

// Removes the pull requests and branches of earlier runs that failed before cleaning up
async function removeLeftovers(octokit: Octokit) {
  const repo = { owner: TEST_REPO_OWNER, repo: TEST_REPO_NAME };
  await closeOpenPullRequests(octokit, {
    ...repo,
    isLeftover: (pull) => pull.head.ref.startsWith(TEST_BRANCH_PREFIX),
  });

  const branches = await listBranchNames(octokit, repo);
  for (const branch of branches.filter((name) =>
    name.startsWith(TEST_BRANCH_PREFIX),
  )) {
    await deleteBranchIfExists(octokit, { ...repo, branch });
  }
}

async function createBranch({
  octokit,
  branchName,
  sha,
}: {
  octokit: Octokit;
  branchName: string;
  sha: string;
}) {
  await octokit.git.createRef({
    owner: TEST_REPO_OWNER,
    repo: TEST_REPO_NAME,
    ref: `refs/heads/${branchName}`,
    sha,
  });
}

async function addCommit(octokit: Octokit) {
  const randomString = Math.random().toString(36).slice(2);
  const res = await octokit.rest.repos.createOrUpdateFileContents({
    owner: TEST_REPO_OWNER,
    repo: TEST_REPO_NAME,
    path: `file-to-change-${randomString}`,
    message: 'Automatically changed',
    content: Buffer.from(`My new hash ${randomString}`).toString('base64'),
    branch: 'main',
  });

  const sha = res.data.commit.sha;

  if (!sha) {
    throw new Error('Missing sha');
  }

  return sha;
}

/**
 * Creates a branch with a new commit and a pull request from it to `baseBranch` before the tests of the enclosing describe block,
 * and closes the pull request and deletes the branch after them. What is left behind when that fails is removed by the next run's `removeLeftovers`.
 * Returns a getter for the pull request number.
 */
function setUpTestPullRequest({
  octokit,
  options,
  baseBranch,
}: {
  octokit: Octokit;
  options: ValidConfigOptions;
  baseBranch: string;
}) {
  let pr: number | undefined;
  let branchName: string | undefined;

  beforeAll(async () => {
    await resetReference(octokit);
    branchName = `${TEST_BRANCH_PREFIX}${crypto.randomBytes(4).toString('hex')}`;
    const sha = await addCommit(octokit);
    await createBranch({ octokit, branchName, sha });
    pr = await createPr({ options, headBranch: branchName, baseBranch });
  });

  afterAll(async () => {
    if (pr !== undefined) {
      await closePr({ octokit, pr });
    }
    if (branchName !== undefined) {
      await deleteBranchIfExists(octokit, {
        owner: TEST_REPO_OWNER,
        repo: TEST_REPO_NAME,
        branch: branchName,
      });
    }
    await resetReference(octokit);
  });

  return function getPr() {
    if (pr === undefined) {
      throw new Error('The test pull request was not created');
    }
    return pr;
  };
}

describe('enablePullRequestAutoMerge', () => {
  const octokit = new Octokit({ auth: githubToken });
  const options: ValidConfigOptions = createOptions({
    githubToken,
    interactive: false,
    repoOwner: TEST_REPO_OWNER,
    repoName: TEST_REPO_NAME,
  });

  beforeAll(async () => {
    await removeLeftovers(octokit);
  });

  describe('create a PR and enable auto-merge against "approvals-required-branch"', () => {
    const getPr = setUpTestPullRequest({
      octokit,
      options,
      baseBranch: 'approvals-required-branch',
    });

    // reset auto-merge state between runs
    afterEach(async () => {
      await disablePullRequestAutoMerge(options, getPr());
    });

    it('should initially have auto-merge disabled', async () => {
      const autoMergeMethod = await fetchPullRequestAutoMergeMethod(
        options,
        getPr(),
      );
      expect(autoMergeMethod).toBe(undefined);
    });

    it('should enable auto-merge via merge', async () => {
      await enablePullRequestAutoMerge(
        { ...options, autoMergeMethod: 'merge' },
        getPr(),
      );

      await expect
        .poll(
          () => fetchPullRequestAutoMergeMethod(options, getPr()),
          POLL_OPTIONS,
        )
        .toBe('MERGE');
    });

    it('should fail when enabling auto-merge via rebase because it is disallowed', async () => {
      let error: BackportError | undefined;
      try {
        await enablePullRequestAutoMerge(
          { ...options, autoMergeMethod: 'rebase' },
          getPr(),
        );
      } catch (error_) {
        error = error_ as BackportError;
      }

      expect(error?.errorContext.code).not.toBe(
        'auto-merge-not-available-exception',
      );
      expect(error?.message).toMatchInlineSnapshot(
        `"[GraphQL] Merge method rebase merging is not allowed on this repository"`,
      );

      // the previous test's auto-merge is disabled after it, which Github may not reflect yet
      await expect
        .poll(
          () => fetchPullRequestAutoMergeMethod(options, getPr()),
          POLL_OPTIONS,
        )
        .toBe(undefined);
    });

    it('should enable auto-merge via squash', async () => {
      await enablePullRequestAutoMerge(
        { ...options, autoMergeMethod: 'squash' },
        getPr(),
      );

      await expect
        .poll(
          () => fetchPullRequestAutoMergeMethod(options, getPr()),
          POLL_OPTIONS,
        )
        .toBe('SQUASH');
    });
  });

  describe('when creating a PR against "no-checks-required-branch"', () => {
    const getPr = setUpTestPullRequest({
      octokit,
      options,
      baseBranch: 'no-checks-required-branch',
    });

    // Runs first, before anything reads the pull request: backport enables auto-merge right after it creates the pull request.
    // Until Github has computed the merge state it answers that the branch has no protection rules, after that that the pull request can be merged.
    it('should not be possible to enable auto-merge right after the pull request is created', async () => {
      const error = await getEnableAutoMergeError(options, getPr());

      expect(error?.message).toMatch(
        /^\[GraphQL\] Pull request (Protected branch rules not configured for this branch|Pull request is in clean status)$/,
      );
      expect(error?.code).toBe('auto-merge-not-available-exception');
    });

    it('should not be possible to enable auto-merge when the pull request can be merged', async () => {
      expect(await waitForMergeState(octokit, getPr())).toBe('CLEAN');

      const error = await getEnableAutoMergeError(options, getPr());

      expect(error?.message).toMatchInlineSnapshot(
        `"[GraphQL] Pull request Pull request is in clean status"`,
      );
      expect(error?.code).toBe('auto-merge-not-available-exception');
    });
  });

  describe('when creating a PR against "status-checks-required-branch"', () => {
    const getPr = setUpTestPullRequest({
      octokit,
      options,
      baseBranch: 'status-checks-required-branch',
    });

    // The branch requires status checks, but none are configured, so the pull request can be merged right away.
    // Right after the pull request is created Github still accepts auto-merge, and then merges the pull request into the branch.
    // So the test waits until Github has computed the merge state.
    it('should not be possible to enable auto-merge when the pull request can be merged', async () => {
      expect(await waitForMergeState(octokit, getPr())).toBe('CLEAN');

      const error = await getEnableAutoMergeError(options, getPr());

      expect(error?.message).toMatchInlineSnapshot(
        `"[GraphQL] Pull request Pull request is in clean status"`,
      );
      expect(error?.code).toBe('auto-merge-not-available-exception');

      const autoMergeMethod = await fetchPullRequestAutoMergeMethod(
        options,
        getPr(),
      );
      expect(autoMergeMethod).toBe(undefined);
    });
  });
});
