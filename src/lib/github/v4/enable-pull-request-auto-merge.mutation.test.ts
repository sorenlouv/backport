import crypto from 'node:crypto';
import { Octokit } from '@octokit/rest';
import type { ValidConfigOptions } from '../../../options/options.js';
import { createOptions } from '../../../test/factories.js';
import { getDevGithubToken } from '../../../test/helpers/get-dev-github-token.js';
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
const githubToken = getDevGithubToken();

vi.setConfig({ testTimeout: 20_000 });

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

async function deleteBranch({
  octokit,
  branchName,
}: {
  octokit: Octokit;
  branchName: string;
}) {
  await octokit.git.deleteRef({
    owner: TEST_REPO_OWNER,
    repo: TEST_REPO_NAME,
    ref: `heads/${branchName}`,
  });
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

describe('enablePullRequestAutoMerge', () => {
  describe('create a PR and enable auto-merge against "approvals-required-branch"', () => {
    let pr: number;
    let branchName: string;
    let octokit: Octokit;
    let options: ValidConfigOptions;

    beforeAll(async () => {
      const randomString = crypto.randomBytes(4).toString('hex');
      branchName = `test-${randomString}`;

      options = createOptions({
        githubToken,
        interactive: false,
        repoOwner: TEST_REPO_OWNER,
        repoName: TEST_REPO_NAME,
      });

      octokit = new Octokit({ auth: githubToken });
      await resetReference(octokit);

      const sha = await addCommit(octokit);
      await createBranch({ octokit, branchName, sha });
      pr = await createPr({
        options,
        headBranch: branchName,
        baseBranch: 'approvals-required-branch',
      });
    });

    // cleanup
    afterAll(async () => {
      await closePr({ octokit, pr });
      await deleteBranch({ octokit, branchName });
      await resetReference(octokit);
    });

    // reset auto-merge state between runs
    afterEach(async () => {
      await disablePullRequestAutoMerge(options, pr);
    });

    it('should initially have auto-merge disabled', async () => {
      const autoMergeMethod = await fetchPullRequestAutoMergeMethod(
        options,
        pr,
      );
      expect(autoMergeMethod).toBe(undefined);
    });

    it('should enable auto-merge via merge', async () => {
      await enablePullRequestAutoMerge(
        { ...options, autoMergeMethod: 'merge' },
        pr,
      );

      // ensure Github API reflects the change before querying
      await sleep(100);

      const autoMergeMethod = await fetchPullRequestAutoMergeMethod(
        options,
        pr,
      );
      expect(autoMergeMethod).toBe('MERGE');
    });

    it('should fail when enabling auto-merge via rebase because it is disallowed', async () => {
      let errorMessage;
      let isMissingStatusChecks;

      try {
        await enablePullRequestAutoMerge(
          { ...options, autoMergeMethod: 'rebase' },
          pr,
        );
      } catch (error) {
        const err = error as BackportError;
        isMissingStatusChecks =
          err.errorContext.code === 'auto-merge-not-available-exception';
        errorMessage = err.message;
      }

      expect(isMissingStatusChecks).toBe(false);
      expect(errorMessage).toMatchInlineSnapshot(
        `"[GraphQL] Merge method rebase merging is not allowed on this repository"`,
      );

      // ensure Github API reflects the change before querying
      await sleep(100);

      const autoMergeMethod = await fetchPullRequestAutoMergeMethod(
        options,
        pr,
      );
      expect(autoMergeMethod).toBe(undefined);
    });

    it('should enable auto-merge via squash', async () => {
      await enablePullRequestAutoMerge(
        { ...options, autoMergeMethod: 'squash' },
        pr,
      );

      // ensure Github API reflects the change before querying
      await sleep(100);

      const autoMergeMethod = await fetchPullRequestAutoMergeMethod(
        options,
        pr,
      );
      expect(autoMergeMethod).toBe('SQUASH');
    });
  });

  describe('when creating a PR against "no-checks-required-branch"', () => {
    let pr: number;
    let branchName: string;
    let octokit: Octokit;
    let options: ValidConfigOptions;

    beforeAll(async () => {
      const randomString = crypto.randomBytes(4).toString('hex');
      branchName = `test-${randomString}`;

      options = createOptions({
        githubToken,
        interactive: false,
        repoOwner: TEST_REPO_OWNER,
        repoName: TEST_REPO_NAME,
      });

      octokit = new Octokit({ auth: githubToken });
      await resetReference(octokit);

      const sha = await addCommit(octokit);
      await createBranch({ octokit, branchName, sha });
      pr = await createPr({
        options,
        headBranch: branchName,
        baseBranch: 'no-checks-required-branch',
      });
    });

    // cleanup
    afterAll(async () => {
      await closePr({ octokit, pr });
      await deleteBranch({ octokit, branchName });
      await resetReference(octokit);
    });

    // Runs first, before anything reads the pull request: backport enables auto-merge right after it creates the pull request.
    // Until Github has computed the merge state it answers that the branch has no protection rules, after that that the pull request can be merged.
    it('should not be possible to enable auto-merge right after the pull request is created', async () => {
      const error = await getEnableAutoMergeError(options, pr);

      expect(error?.message).toMatch(
        /^\[GraphQL\] Pull request (Protected branch rules not configured for this branch|Pull request is in clean status)$/,
      );
      expect(error?.code).toBe('auto-merge-not-available-exception');
    });

    it('should not be possible to enable auto-merge when the pull request can be merged', async () => {
      expect(await waitForMergeState(octokit, pr)).toBe('CLEAN');

      const error = await getEnableAutoMergeError(options, pr);

      expect(error?.message).toMatchInlineSnapshot(
        `"[GraphQL] Pull request Pull request is in clean status"`,
      );
      expect(error?.code).toBe('auto-merge-not-available-exception');
    });
  });

  describe('when creating a PR against "status-checks-required-branch"', () => {
    let pr: number;
    let branchName: string;
    let octokit: Octokit;
    let options: ValidConfigOptions;

    beforeAll(async () => {
      const randomString = crypto.randomBytes(4).toString('hex');
      branchName = `test-${randomString}`;

      options = createOptions({
        githubToken,
        interactive: false,
        repoOwner: TEST_REPO_OWNER,
        repoName: TEST_REPO_NAME,
      });

      octokit = new Octokit({ auth: githubToken });
      await resetReference(octokit);

      const sha = await addCommit(octokit);
      await createBranch({ octokit, branchName, sha });
      pr = await createPr({
        options,
        headBranch: branchName,
        baseBranch: 'status-checks-required-branch',
      });
    });

    // cleanup
    afterAll(async () => {
      await closePr({ octokit, pr });
      await deleteBranch({ octokit, branchName });
      await resetReference(octokit);
    });

    // The branch requires status checks, but none are configured, so the pull request can be merged right away.
    // Right after the pull request is created Github still accepts auto-merge, and then merges the pull request into the branch.
    // So the test waits until Github has computed the merge state.
    it('should not be possible to enable auto-merge when the pull request can be merged', async () => {
      expect(await waitForMergeState(octokit, pr)).toBe('CLEAN');

      const error = await getEnableAutoMergeError(options, pr);

      expect(error?.message).toMatchInlineSnapshot(
        `"[GraphQL] Pull request Pull request is in clean status"`,
      );
      expect(error?.code).toBe('auto-merge-not-available-exception');

      const autoMergeMethod = await fetchPullRequestAutoMergeMethod(
        options,
        pr,
      );
      expect(autoMergeMethod).toBe(undefined);
    });
  });
});
