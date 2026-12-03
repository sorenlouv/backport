import type { Octokit } from '@octokit/rest';
import type { Result, SuccessResult } from '../../lib/run-sequentially.js';

// Helpers for the mutation tests, which change the fixture repos under `backport-org`

/**
 * Returns the result when the backport succeeded, and otherwise throws with its error message,
 * so a failed backport does not surface as an unrelated error further down the test
 */
export function getSuccessResult(result: Result | undefined): SuccessResult {
  if (result?.status !== 'success') {
    throw new Error(
      `Expected the backport to succeed, got: ${JSON.stringify(result, null, 2)}`,
    );
  }
  return result;
}

export async function listBranchNames(
  octokit: Octokit,
  { owner, repo }: { owner: string; repo: string },
) {
  const branches = await octokit.paginate(octokit.repos.listBranches, {
    owner,
    repo,
    per_page: 100,
  });
  return branches.map((branch) => branch.name);
}

/** Deletes the branch. A branch that no longer exists (e.g. deleted by a concurrent cleanup) is not an error */
export async function deleteBranchIfExists(
  octokit: Octokit,
  { owner, repo, branch }: { owner: string; repo: string; branch: string },
) {
  try {
    await octokit.git.deleteRef({ owner, repo, ref: `heads/${branch}` });
  } catch (error) {
    // Github responds 422 "Reference does not exist" (or 404) for a branch that is already gone
    const status = (error as { status?: number }).status;
    if (status !== 404 && status !== 422) {
      throw error;
    }
  }
}

/** Closes the open pull requests that `isLeftover` matches, e.g. those a previous run failed to clean up */
export async function closeOpenPullRequests(
  octokit: Octokit,
  {
    owner,
    repo,
    isLeftover = () => true,
  }: {
    owner: string;
    repo: string;
    isLeftover?: (pull: { head: { ref: string } }) => boolean;
  },
) {
  const openPulls = await octokit.paginate(octokit.pulls.list, {
    owner,
    repo,
    state: 'open',
    per_page: 100,
  });

  for (const pull of openPulls.filter(isLeftover)) {
    await octokit.pulls.update({
      owner,
      repo,
      pull_number: pull.number,
      state: 'closed',
    });
  }
}
