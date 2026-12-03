import type { ValidConfigOptions } from '../../../../options/options.js';
import {
  cleanupFetchMock,
  mockFetchResponse,
  mockGraphqlRequest,
  setupFetchMock,
} from '../../../../test/helpers/mock-fetch.js';
import type { PullRequestPayload } from './create-pull-request.js';
import { createPullRequest } from './create-pull-request.js';

const options = {
  githubToken: 'my-token',
  githubApiBaseUrlV3: 'http://localhost/rest',
  githubApiBaseUrlV4: 'http://localhost/graphql',
  interactive: false,
  draft: false,
} as ValidConfigOptions;

const prPayload: PullRequestPayload = {
  owner: 'elastic',
  repo: 'kibana',
  title: '[7.x] My commit message',
  body: 'My PR body',
  head: 'sorenlouv:backport/7.x/pr-1',
  base: '7.x',
  draft: false,
};

function mockCreatePullRequest(
  statusCode: number,
  responseBody: Record<string, unknown>,
) {
  return mockFetchResponse({
    url: 'http://localhost/rest/repos/elastic/kibana/pulls',
    method: 'POST',
    statusCode,
    responseBody,
  });
}

function mockExistingPullRequest(
  node: { number: number; url: string } | undefined,
) {
  return mockGraphqlRequest({
    operationName: 'ExistingPullRequest',
    body: {
      data: {
        repository: {
          name: 'kibana',
          ref: {
            name: 'backport/7.x/pr-1',
            associatedPullRequests: { edges: node ? [{ node }] : [] },
          },
        },
      },
    },
  });
}

describe('createPullRequest', () => {
  beforeEach(() => {
    setupFetchMock();
  });

  afterEach(() => {
    cleanupFetchMock();
  });

  it('creates the pull request', async () => {
    const calls = mockCreatePullRequest(201, {
      number: 1337,
      html_url: 'https://github.com/elastic/kibana/pull/1337',
    });

    const res = await createPullRequest({ options, prPayload });

    expect(res).toEqual({
      number: 1337,
      url: 'https://github.com/elastic/kibana/pull/1337',
    });
    expect(calls).toEqual([
      {
        title: '[7.x] My commit message',
        body: 'My PR body',
        head: 'sorenlouv:backport/7.x/pr-1',
        base: '7.x',
        draft: false,
      },
    ]);
  });

  it('does not call Github during a dry run', async () => {
    const res = await createPullRequest({
      options: { ...options, dryRun: true },
      prPayload,
    });

    expect(res).toEqual({ number: 1337, url: 'this-is-a-dry-run' });
  });

  describe('when Github responds with a validation error', () => {
    const validationError = {
      message: 'Validation Failed',
      errors: [
        {
          resource: 'PullRequest',
          code: 'custom',
          message:
            'A pull request already exists for sorenlouv:backport/7.x/pr-1.',
        },
      ],
    };

    it('returns the existing pull request', async () => {
      mockCreatePullRequest(422, validationError);
      const existingPullRequestCalls = mockExistingPullRequest({
        number: 55,
        url: 'https://github.com/elastic/kibana/pull/55',
      });

      const res = await createPullRequest({ options, prPayload });

      expect(res).toEqual({
        number: 55,
        url: 'https://github.com/elastic/kibana/pull/55',
      });
      expect(existingPullRequestCalls.map((call) => call.variables)).toEqual([
        {
          repoOwner: 'sorenlouv',
          repoName: 'kibana',
          base: '7.x',
          head: 'backport/7.x/pr-1',
        },
      ]);
    });

    it('throws if there is no existing pull request', async () => {
      mockCreatePullRequest(422, validationError);
      mockExistingPullRequest(undefined);

      await expect(createPullRequest({ options, prPayload })).rejects.toThrow(
        'Could not create pull request: A pull request already exists for sorenlouv:backport/7.x/pr-1. (Github v3)',
      );
    });
  });

  it('throws for other errors without looking for an existing pull request', async () => {
    // `cleanupFetchMock` fails the test if the unmocked "ExistingPullRequest" query is requested
    mockCreatePullRequest(403, {
      message: 'Resource not accessible by integration',
    });

    await expect(
      createPullRequest({ options, prPayload }),
    ).rejects.toMatchObject({
      errorContext: { code: 'pr-creation-exception' },
      message: expect.stringContaining(
        'Could not create pull request: Resource not accessible by integration',
      ),
    });
  });
});
