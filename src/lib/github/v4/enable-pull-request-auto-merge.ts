import type { PullRequestMergeMethod } from '../../../graphql/generated/graphql.js';
import { graphql } from '../../../graphql/generated/index.js';
import type { ValidConfigOptions } from '../../../options/options.js';
import { BackportError } from '../../backport-error.js';
import type { GitHubGraphQLError } from './client/graphql-client.js';
import { graphqlRequest } from './client/graphql-client.js';
import { fetchPullRequestId } from './fetch-pull-request-id.js';

export async function enablePullRequestAutoMerge(
  options: ValidConfigOptions,
  targetPullRequestNumber: number,
) {
  const {
    githubToken,
    githubApiBaseUrlV4,
    autoMergeMethod = 'merge',
  } = options;

  const pullRequestId = await fetchPullRequestId(
    options,
    targetPullRequestNumber,
  );

  const query = graphql(`
    mutation EnablePullRequestAutoMerge(
      $pullRequestId: ID!
      $mergeMethod: PullRequestMergeMethod!
    ) {
      enablePullRequestAutoMerge(
        input: { pullRequestId: $pullRequestId, mergeMethod: $mergeMethod }
      ) {
        pullRequest {
          number
        }
      }
    }
  `);

  const mergeMethodMap: Record<string, PullRequestMergeMethod> = {
    merge: 'MERGE',
    squash: 'SQUASH',
    rebase: 'REBASE',
  };

  const variables = {
    pullRequestId,
    mergeMethod: mergeMethodMap[autoMergeMethod] ?? 'MERGE',
  };

  const result = await graphqlRequest(
    { githubToken, githubApiBaseUrlV4 },
    query,
    variables,
    { isExpectedError: isAutoMergeNotAvailableError },
  );

  if (result.error) {
    if (result.error.graphQLErrors.some(isAutoMergeNotAvailableError)) {
      throw new BackportError({
        code: 'auto-merge-not-available-exception',
        message: result.error.message,
      });
    }
    throw new BackportError({
      code: 'github-api-exception',
      message: result.error.message,
    });
  }

  return result.data?.enablePullRequestAutoMerge?.pullRequest?.number;
}

// Auto-merge cannot be enabled when there is nothing to wait for: the branch has no required status checks, or the pull request can already be merged.
// The pull request is then merged right away (see `autoMergeNowOrLater`).
function isAutoMergeNotAvailableError(error: GitHubGraphQLError) {
  return (
    // Github sends the type next to the message, not in `extensions`
    error.originalError?.type === 'UNPROCESSABLE' &&
    (error.message.includes(
      'Branch does not have required protected branch rules',
    ) ||
      error.message.includes('Pull request is in clean status'))
  );
}
