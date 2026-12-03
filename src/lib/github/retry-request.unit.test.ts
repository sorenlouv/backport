import { RequestError } from '@octokit/request-error';
import type { ValidConfigOptions } from '../../options/options.js';
import {
  cleanupFetchMock,
  mockGraphqlRequest,
  setupFetchMock,
} from '../../test/helpers/mock-fetch.js';
import { retryRequest } from './retry-request.js';
import { retryOctokitRequest } from './v3/octokit-client.js';
import { disablePullRequestAutoMerge } from './v4/disable-pull-request-auto-merge.js';
import { fetchAuthorId } from './v4/fetch-author-id.js';

function requestError(status: number) {
  return new RequestError(`Request failed with ${status}`, status, {
    request: { method: 'GET', url: 'http://localhost', headers: {} },
  });
}

// resolves the promise while skipping the backoff delays
async function settle<T>(promise: Promise<T>) {
  const [result] = await Promise.allSettled([promise, vi.runAllTimersAsync()]);

  return result.status === 'fulfilled'
    ? { value: result.value }
    : { error: result.reason as unknown };
}

describe('retrying GitHub requests', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe('retryRequest', () => {
    it('retries twice when the error is retryable', async () => {
      const fn = vi.fn().mockRejectedValue(new Error('transient'));
      const res = await settle(
        retryRequest(fn, { name: 'Test', isRetryable: () => true }),
      );

      expect(fn).toHaveBeenCalledTimes(3);
      expect(res).toEqual({ error: new Error('transient') });
    });

    it('does not retry when the error is not retryable', async () => {
      const fn = vi.fn().mockRejectedValue(new Error('permanent'));
      const res = await settle(
        retryRequest(fn, { name: 'Test', isRetryable: () => false }),
      );

      expect(fn).toHaveBeenCalledTimes(1);
      expect(res).toEqual({ error: new Error('permanent') });
    });

    it('returns the value once an attempt succeeds', async () => {
      const fn = vi
        .fn()
        .mockRejectedValueOnce(new Error('transient'))
        .mockResolvedValue('ok');

      const res = await settle(
        retryRequest(fn, { name: 'Test', isRetryable: () => true }),
      );

      expect(fn).toHaveBeenCalledTimes(2);
      expect(res).toEqual({ value: 'ok' });
    });
  });

  describe('retryOctokitRequest', () => {
    it.each([500, 502, 429])('retries status %i', async (status) => {
      const fn = vi.fn().mockRejectedValue(requestError(status));
      await settle(retryOctokitRequest(fn));
      expect(fn).toHaveBeenCalledTimes(3);
    });

    it.each([401, 404, 422])('does not retry status %i', async (status) => {
      const fn = vi.fn().mockRejectedValue(requestError(status));
      await settle(retryOctokitRequest(fn));
      expect(fn).toHaveBeenCalledTimes(1);
    });

    it('does not retry errors that are not request errors', async () => {
      const fn = vi.fn().mockRejectedValue(new Error('bug'));
      await settle(retryOctokitRequest(fn));
      expect(fn).toHaveBeenCalledTimes(1);
    });
  });

  describe('graphqlRequest', () => {
    const options = {
      githubToken: 'my-token',
      githubApiBaseUrlV4: 'http://localhost/graphql',
      author: 'sorenlouv',
    };

    beforeEach(() => {
      setupFetchMock();
    });

    afterEach(() => {
      cleanupFetchMock();
    });

    it('retries a server error and returns the successful response', async () => {
      const failedCalls = mockGraphqlRequest({
        operationName: 'AuthorId',
        statusCode: 502,
      });
      const successfulCalls = mockGraphqlRequest({
        operationName: 'AuthorId',
        body: { data: { user: { id: 'my-author-id' } } },
      });

      const res = await settle(fetchAuthorId(options));

      expect(failedCalls).toHaveLength(1);
      expect(successfulCalls).toHaveLength(1);
      expect(res).toEqual({ value: 'my-author-id' });
    });

    it('reports the status code when the server keeps failing', async () => {
      const calls = [1, 2, 3].map(() =>
        mockGraphqlRequest({ operationName: 'AuthorId', statusCode: 502 }),
      );

      const res = await settle(fetchAuthorId(options));

      expect(calls.map((c) => c.length)).toEqual([1, 1, 1]);
      expect(res).toMatchObject({
        error: {
          message: 'GitHub GraphQL API returned 502',
          errorContext: { code: 'github-api-exception' },
        },
      });
    });

    it('reports the status text when the server sends one', async () => {
      vi.mocked(fetch).mockImplementation(
        async () =>
          new Response('<html>Bad Gateway</html>', {
            status: 502,
            statusText: 'Bad Gateway',
          }),
      );

      const res = await settle(fetchAuthorId(options));

      expect(fetch).toHaveBeenCalledTimes(3);
      expect(res).toMatchObject({
        error: { message: 'GitHub GraphQL API returned 502 Bad Gateway' },
      });
    });

    describe('when Github fails to execute the request and responds with "200 OK"', () => {
      const transientError = {
        errors: [
          {
            message:
              'Something went wrong while executing your query on 2026-12-03T00:30:39Z. Please include `406E:73F1E` when reporting this issue.',
          },
        ],
      };

      it('retries a query', async () => {
        const failedCalls = mockGraphqlRequest({
          operationName: 'AuthorId',
          body: transientError,
        });
        const successfulCalls = mockGraphqlRequest({
          operationName: 'AuthorId',
          body: { data: { user: { id: 'my-author-id' } } },
        });

        const res = await settle(fetchAuthorId(options));

        expect(failedCalls).toHaveLength(1);
        expect(successfulCalls).toHaveLength(1);
        expect(res).toEqual({ value: 'my-author-id' });
      });

      it('reports the error when the query keeps failing', async () => {
        const calls = [1, 2, 3].map(() =>
          mockGraphqlRequest({
            operationName: 'AuthorId',
            body: transientError,
          }),
        );

        const res = await settle(fetchAuthorId(options));

        expect(calls.map((c) => c.length)).toEqual([1, 1, 1]);
        expect(res).toMatchObject({
          error: {
            message: expect.stringContaining(
              '[GraphQL] Something went wrong while executing your query',
            ),
          },
        });
      });

      it('does not retry a mutation, because it may have been applied', async () => {
        mockGraphqlRequest({
          operationName: 'PullRequestId',
          body: { data: { repository: { pullRequest: { id: 'my-pr-id' } } } },
        });
        const calls = mockGraphqlRequest({
          operationName: 'DisablePullRequestAutoMerge',
          body: transientError,
        });

        const res = await settle(
          disablePullRequestAutoMerge(
            {
              ...options,
              repoOwner: 'elastic',
              repoName: 'kibana',
            } as ValidConfigOptions,
            1337,
          ),
        );

        expect(calls).toHaveLength(1);
        expect(res).toMatchObject({
          error: {
            message: expect.stringContaining(
              '[GraphQL] Something went wrong while executing your query',
            ),
          },
        });
      });
    });

    it('does not retry a client error', async () => {
      const calls = mockGraphqlRequest({
        operationName: 'AuthorId',
        statusCode: 401,
        body: { errors: [{ message: 'Bad credentials' }] },
      });

      const res = await settle(fetchAuthorId(options));

      expect(calls).toHaveLength(1);
      expect(res).toMatchObject({
        error: { message: '[GraphQL] Bad credentials' },
      });
    });
  });
});
