import type { ValidConfigOptions } from '../../options/options.js';
import { filterNil } from '../../utils/filter-empty.js';
import type { BackportWarning } from '../backport-warning.js';
import { toWarning } from '../backport-warning.js';
import { addReviewersToPullRequest } from '../github/v3/add-reviewers-to-pull-request.js';
import { getReviewersFromPullRequests } from '../github/v3/get-reviewers-from-pull-requests.js';
import type { Commit } from '../sourceCommit/parse-source-commit.js';

export async function copySourcePullRequestReviewersToTargetPullRequest(
  options: ValidConfigOptions,
  commits: Commit[],
  pr: number,
): Promise<BackportWarning | undefined> {
  const pullNumbers = commits
    .map((commit) => commit.sourcePullRequest?.number)
    .filter(filterNil);

  let reviewers: string[];
  try {
    reviewers = await getReviewersFromPullRequests({ options, pullNumbers });
  } catch (error) {
    return toWarning(
      'add-reviewers-failed',
      `Could not retrieve the reviewers of ${pullNumbers.map((n) => `#${n}`).join(', ')}`,
      error,
    );
  }

  if (reviewers.length > 0) {
    return addReviewersToPullRequest({ ...options, pullNumber: pr, reviewers });
  }
}
