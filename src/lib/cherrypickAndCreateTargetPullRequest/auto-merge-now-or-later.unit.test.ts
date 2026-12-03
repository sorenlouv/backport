import type { Mock } from 'vitest';
import { defaultConfigOptions } from '../../options/option-schema.js';
import type { ValidConfigOptions } from '../../options/options.js';
import {
  cleanupFetchMock,
  mockFetchResponse,
  mockGraphqlRequest,
  setupFetchMock,
} from '../../test/helpers/mock-fetch.js';
import { logger } from '../logger.js';
import { autoMergeNowOrLater } from './auto-merge-now-or-later.js';

const options: ValidConfigOptions = {
  ...defaultConfigOptions,
  author: null,
  authenticatedUsername: 'sorenlouv',
  autoMerge: true,
  autoMergeMethod: 'squash',
  githubApiBaseUrlV3: 'http://localhost/rest',
  githubApiBaseUrlV4: 'http://localhost/graphql',
  githubToken: 'my-token',
  interactive: false,
  repoForkOwner: 'sorenlouv',
  repoName: 'backport-demo',
  repoOwner: 'backport-org',
  sourceBranch: 'master',
};

// the logger is mocked for all tests
function getLogMessages() {
  const { spy } = logger as unknown as { spy: Mock<(msg: string) => void> };
  return spy.mock.calls
    .map(([message]) => message)
    .filter((message) => !message.startsWith('[VERBOSE]'));
}

describe('autoMergeNowOrLater', () => {
  beforeEach(() => {
    setupFetchMock();
    mockGraphqlRequest({
      operationName: 'PullRequestId',
      body: { data: { repository: { pullRequest: { id: 'PR_kwDOAbCd' } } } },
    });
  });

  afterEach(() => {
    cleanupFetchMock();
  });

  it('enables auto-merge', async () => {
    const calls = mockGraphqlRequest({
      operationName: 'EnablePullRequestAutoMerge',
      body: {
        data: { enablePullRequestAutoMerge: { pullRequest: { number: 42 } } },
      },
    });

    await autoMergeNowOrLater(options, 42);

    expect(calls[0].variables).toEqual({
      pullRequestId: 'PR_kwDOAbCd',
      mergeMethod: 'SQUASH',
    });
  });

  // The errors as Github sends them: the type is next to the message, and there are no `extensions`
  describe.each([
    'Pull request Pull request is in clean status',
    'Pull request Protected branch rules not configured for this branch',
    'Branch does not have required protected branch rules',
  ])('when auto-merge is not available: "%s"', (message) => {
    let mergeCalls: unknown[];

    beforeEach(async () => {
      mockGraphqlRequest({
        operationName: 'EnablePullRequestAutoMerge',
        body: {
          data: { enablePullRequestAutoMerge: null },
          errors: [
            {
              type: 'UNPROCESSABLE',
              path: ['enablePullRequestAutoMerge'],
              locations: [{ line: 1, column: 19 }],
              message,
            },
          ],
        } as any,
      });
      mergeCalls = mockFetchResponse({
        url: '/repos/backport-org/backport-demo/pulls/42/merge',
        method: 'PUT',
        responseBody: { merged: true },
      });

      await autoMergeNowOrLater(options, 42);
    });

    it('merges the pull request right away with the configured method', () => {
      expect(mergeCalls).toEqual([{ merge_method: 'squash' }]);
    });

    it('logs the error from Github below error level', () => {
      const messages = getLogMessages();
      expect(messages).toContain(`[INFO] GraphQL Error: [GraphQL] ${message}`);
      expect(messages.filter((m) => /^\[(ERROR|WARN)\]/.test(m))).toEqual([]);
    });
  });

  it('logs other errors', async () => {
    mockGraphqlRequest({
      operationName: 'EnablePullRequestAutoMerge',
      body: {
        errors: [
          {
            type: 'FORBIDDEN',
            message: 'Resource not accessible by integration',
          },
        ],
      },
    });

    await autoMergeNowOrLater(options, 42);

    expect(getLogMessages().filter((m) => /^\[(ERROR|WARN)\]/.test(m))).toEqual(
      [
        '[ERROR] GraphQL Error: [GraphQL] Resource not accessible by integration',
        '[WARN] Auto merge: An error occurred BackportError: [GraphQL] Resource not accessible by integration',
      ],
    );
  });
});
