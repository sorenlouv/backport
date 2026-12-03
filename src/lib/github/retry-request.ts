import pRetry from 'p-retry';
import { logger } from '../logger.js';

/**
 * Retries a GitHub API request up to two times, with exponential backoff.
 * Only errors that `isRetryable` accepts are retried: transient server errors (5xx),
 * rate limiting (429) and network failures. Everything else rejects immediately.
 */
export function retryRequest<T>(
  fn: () => Promise<T>,
  {
    name,
    isRetryable,
  }: {
    /** Used in log messages, e.g. "GraphQL" */
    name: string;
    isRetryable: (error: unknown) => boolean;
  },
): Promise<T> {
  return pRetry(fn, {
    retries: 2,
    minTimeout: 1000,
    shouldRetry: ({ error }) => isRetryable(error),
    onFailedAttempt: ({ error, attemptNumber, retriesLeft }) => {
      if (!isRetryable(error)) {
        return;
      }

      logger.info(
        `${name} request failed (attempt ${attemptNumber}/${attemptNumber + retriesLeft}): ${error.message}`,
      );
    },
  });
}

export function isRetryableStatusCode(statusCode: number) {
  return statusCode >= 500 || statusCode === 429;
}
