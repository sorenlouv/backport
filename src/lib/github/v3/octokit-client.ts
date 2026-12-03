import { RequestError } from '@octokit/request-error';
import { Octokit } from '@octokit/rest';
import { logger } from '../../logger.js';
import { isRetryableStatusCode, retryRequest } from '../retry-request.js';

export function createOctokitClient({
  githubToken,
  githubApiBaseUrlV3,
}: {
  githubToken: string;
  githubApiBaseUrlV3?: string;
}): InstanceType<typeof Octokit> {
  return new Octokit({
    auth: githubToken,
    baseUrl: githubApiBaseUrlV3,
    log: logger,
  });
}

/**
 * Retry-wrapped Octokit request. Retries on transient server errors (5xx)
 * and rate limiting (429). Does not retry client errors (4xx).
 * Octokit reports network failures as a `RequestError` with status 500, so those are retried too.
 */
export function retryOctokitRequest<T>(fn: () => Promise<T>): Promise<T> {
  return retryRequest(fn, {
    name: 'Octokit',
    isRetryable: (error) =>
      error instanceof RequestError && isRetryableStatusCode(error.status),
  });
}
