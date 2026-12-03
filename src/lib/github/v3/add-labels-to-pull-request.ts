import { ora } from '../../../lib/ora.js';
import type { BackportWarning } from '../../backport-warning.js';
import { toWarning } from '../../backport-warning.js';
import { logger } from '../../logger.js';
import { createOctokitClient, retryOctokitRequest } from './octokit-client.js';

export async function addLabelsToPullRequest({
  githubApiBaseUrlV3,
  repoName,
  repoOwner,
  githubToken,
  interactive,
  dryRun,

  pullNumber,
  labels,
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
  labels: string[];
}): Promise<BackportWarning | undefined> {
  const text = `Adding labels: ${labels.join(', ')}`;
  logger.info(text);
  const spinner = ora(interactive, text).start();

  if (dryRun) {
    spinner.succeed();
    return;
  }

  try {
    const octokit = createOctokitClient({ githubToken, githubApiBaseUrlV3 });

    await retryOctokitRequest(() =>
      octokit.issues.addLabels({
        owner: repoOwner,
        repo: repoName,
        issue_number: pullNumber,
        labels,
      }),
    );

    spinner.succeed();
  } catch (error) {
    spinner.fail();
    logger.error(`Could not add labels to PR ${pullNumber}`, error);
    return toWarning(
      'add-labels-failed',
      `Could not add the labels ${labels.join(', ')} to #${pullNumber}`,
      error,
    );
  }
}
