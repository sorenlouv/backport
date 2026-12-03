/** Iterates target branches, calling cherrypickAndCreateTargetPullRequest for each, collecting Result[]. */
import type { ValidConfigOptions } from '../options/options.js';
import type { BackportErrorCode, ErrorContext } from './backport-error.js';
import { BackportError } from './backport-error.js';
import type { BackportWarning } from './backport-warning.js';
import { cherrypickAndCreateTargetPullRequest } from './cherrypickAndCreateTargetPullRequest/cherrypick-and-create-target-pull-request.js';
import { getLogfilePath } from './env.js';
import { logger, consoleLog } from './logger.js';
import { sequentially } from './sequential-helper.js';
import type { Commit } from './sourceCommit/parse-source-commit.js';

export type SuccessResult = {
  status: 'success';
  targetBranch: string;
  pullRequestUrl: string;
  pullRequestNumber: number;
  // What failed after the pull request was created, e.g. adding labels. Absent when nothing failed
  warnings?: BackportWarning[];
};

export type ErrorResult<TCode extends BackportErrorCode = BackportErrorCode> = {
  status: 'error';
  targetBranch?: string;
  errorMessage: string;
  errorCode: TCode | 'unhandled-exception';
  errorContext?: Extract<ErrorContext, { code: TCode }>;
};

export type Result = SuccessResult | ErrorResult;

export type BackportResponse = {
  commits: Commit[];
  results: Result[];
};

export function toErrorResult(
  error: unknown,
  targetBranch?: string,
): ErrorResult {
  const isBackportError = error instanceof BackportError;
  return {
    status: 'error',
    // omitted when the run failed before a target branch was being processed
    ...(targetBranch !== undefined && { targetBranch }),
    errorMessage: error instanceof Error ? error.message : String(error),
    errorCode: isBackportError
      ? error.errorContext.code
      : 'unhandled-exception',
    errorContext: isBackportError ? error.errorContext : undefined,
  };
}

export async function runSequentially({
  options,
  commits,
  targetBranches,
}: {
  options: ValidConfigOptions;
  commits: Commit[];
  targetBranches: string[];
}): Promise<Result[]> {
  logger.verbose('Backport options', options);

  const results = [] as Result[];

  await sequentially(targetBranches, async (targetBranch) => {
    logger.info(`Backporting ${JSON.stringify(commits)} to ${targetBranch}`);
    try {
      const { number, url, warnings } =
        await cherrypickAndCreateTargetPullRequest({
          options,
          commits,
          targetBranch,
        });

      results.push({
        targetBranch,
        status: 'success',
        pullRequestUrl: url,
        pullRequestNumber: number,
        // left out when empty, so the result of a backport without warnings is unchanged
        ...(warnings.length > 0 && { warnings }),
      });
    } catch (error) {
      const errorResult = toErrorResult(error, targetBranch);
      const { errorCode, errorMessage } = errorResult;
      results.push(errorResult);

      logger.error('runSequentially failed', error);

      if (error instanceof BackportError) {
        if (errorCode !== 'invalid-branch-exception') {
          consoleLog(errorMessage);
        }
        return;
      }

      consoleLog(
        `An unhandled error occurred while backporting commit. Re-run with --verbose for details or see the logfile: ${getLogfilePath(
          { logFilePath: options.logFilePath, logLevel: 'info' },
        )}`,
      );
    }
  });

  return results;
}
