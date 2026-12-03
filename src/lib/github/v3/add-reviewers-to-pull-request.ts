import { ora } from '../../../lib/ora.js';
import type { BackportWarning } from '../../backport-warning.js';
import { toWarning } from '../../backport-warning.js';
import { logger } from '../../logger.js';
import { createOctokitClient, retryOctokitRequest } from './octokit-client.js';

export async function addReviewersToPullRequest({
  githubApiBaseUrlV3,
  repoName,
  repoOwner,
  githubToken,
  interactive,
  dryRun,

  pullNumber,
  reviewers,
}: {
  // options
  githubApiBaseUrlV3?: string;
  repoName: string;
  repoOwner: string;
  githubToken: string;
  interactive: boolean;
  dryRun?: boolean;

  // additional args
  pullNumber: number;
  reviewers: string[];
}): Promise<BackportWarning | undefined> {
  const text = `Adding reviewers: ${reviewers}`;
  logger.info(text);
  const spinner = ora(interactive, text).start();

  if (dryRun) {
    spinner.succeed();
    return;
  }

  try {
    const octokit = createOctokitClient({ githubToken, githubApiBaseUrlV3 });

    await retryOctokitRequest(() =>
      octokit.pulls.requestReviewers({
        owner: repoOwner,
        repo: repoName,
        pull_number: pullNumber,
        reviewers,
      }),
    );

    spinner.succeed();
  } catch (error) {
    const message = error instanceof Error ? error.message : '';

    spinner.fail(`Adding reviewers. ${message}`);
    logger.error(`Could not add reviewers to PR ${pullNumber}`, error);
    return toWarning(
      'add-reviewers-failed',
      `Could not request reviews from ${reviewers.join(', ')} on #${pullNumber}`,
      error,
    );
  }
}
