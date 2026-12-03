import { defaultConfigOptions } from '../../options/option-schema.js';
import type { ValidConfigOptions } from '../../options/options.js';
import {
  cleanupFetchMock,
  mockFetchResponse,
  setupFetchMock,
} from '../../test/helpers/mock-fetch.js';
import type { Commit } from '../sourceCommit/parse-source-commit.js';
import { copySourcePullRequestReviewersToTargetPullRequest } from './copy-source-pull-request-reviewers-to-target-pull-request.js';

const options: ValidConfigOptions = {
  ...defaultConfigOptions,
  author: null,
  authenticatedUsername: 'backport-bot',
  githubApiBaseUrlV3: 'http://localhost/rest',
  githubToken: 'my-token',
  interactive: false,
  repoForkOwner: 'backport-bot',
  repoName: 'my-repo',
  repoOwner: 'my-org',
  sourceBranch: 'main',
};

const commits: Commit[] = [
  {
    author: { name: 'Source Author', email: 'author@example.com' },
    sourceBranch: 'main',
    sourceCommit: {
      committedDate: '2024-01-15T00:00:00Z',
      message: 'Add cherry (#42)',
      sha: 'abc',
      branchLabelMapping: undefined,
    },
    sourcePullRequest: {
      number: 42,
      title: 'Add cherry',
      url: 'https://github.com/my-org/my-repo/pull/42',
      labels: [],
    },
    suggestedTargetBranches: [],
    targetPullRequestStates: [],
  },
];

describe('copySourcePullRequestReviewersToTargetPullRequest', () => {
  beforeEach(() => {
    setupFetchMock();
  });

  afterEach(() => {
    cleanupFetchMock();
  });

  it('requests reviews from the reviewers of the source pull request', async () => {
    mockFetchResponse({
      url: 'http://localhost/rest/repos/my-org/my-repo/pulls/42/reviews',
      method: 'GET',
      responseBody: [{ user: { login: 'reviewer' } }],
    });
    const calls = mockFetchResponse({
      url: 'http://localhost/rest/repos/my-org/my-repo/pulls/100/requested_reviewers',
      method: 'POST',
      responseBody: {},
    });

    const warning = await copySourcePullRequestReviewersToTargetPullRequest(
      options,
      commits,
      100,
    );

    expect(warning).toBeUndefined();
    expect(calls).toEqual([{ reviewers: ['reviewer'] }]);
  });

  it('does not request reviews when the source pull request has no reviewers', async () => {
    mockFetchResponse({
      url: 'http://localhost/rest/repos/my-org/my-repo/pulls/42/reviews',
      method: 'GET',
      responseBody: [],
    });

    const warning = await copySourcePullRequestReviewersToTargetPullRequest(
      options,
      commits,
      100,
    );

    expect(warning).toBeUndefined();
  });

  it('returns a warning when the reviewers of the source pull request cannot be retrieved', async () => {
    mockFetchResponse({
      url: 'http://localhost/rest/repos/my-org/my-repo/pulls/42/reviews',
      method: 'GET',
      statusCode: 404,
      responseBody: { message: 'Not Found' },
    });

    const warning = await copySourcePullRequestReviewersToTargetPullRequest(
      options,
      commits,
      100,
    );

    expect(warning).toEqual({
      code: 'add-reviewers-failed',
      message: 'Could not retrieve the reviewers of #42: Not Found',
    });
  });
});
