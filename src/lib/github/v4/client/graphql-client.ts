/** Low-level GraphQL client with retry logic (p-retry) for GitHub v4 API. */
import type { TypedDocumentNode } from '@graphql-typed-document-node/core';
import { GraphQLError, print, Kind } from 'graphql';
import { logger } from '../../../logger.js';
import { isRetryableStatusCode, retryRequest } from '../../retry-request.js';

export interface GitHubGraphQLError extends GraphQLError {
  type?: 'FORBIDDEN';
  extensions: { saml_failure?: boolean; type?: string; [key: string]: unknown };
  originalError:
    | ({
        type?: 'NOT_FOUND';
      } & GraphQLError['originalError'])
    | undefined;
}

export interface OperationResultWithMeta<Data = any> {
  data: Data | undefined;
  error: { message: string; graphQLErrors: GitHubGraphQLError[] } | undefined;
  responseHeaders: Headers | undefined;
  statusCode: number | undefined;
}

class TransientResponseError extends Error {
  response: Response;
  constructor(response: Response) {
    super(
      `GitHub GraphQL API returned ${response.status} ${response.statusText}`,
    );
    this.name = 'TransientResponseError';
    this.response = response;
  }
}

// Retries transient server errors (5xx), rate limiting (429) and network failures.
// If the server keeps failing, the last response is returned so the caller can report its status code.
async function fetchWithRetry(doFetch: () => Promise<Response>) {
  try {
    return await retryRequest(
      async () => {
        const res = await doFetch();
        if (isRetryableStatusCode(res.status)) {
          throw new TransientResponseError(res);
        }

        return res;
      },
      {
        name: 'GraphQL',
        // `fetch` rejects with a `TypeError` when the request fails at the network level
        isRetryable: (error) =>
          error instanceof TransientResponseError || error instanceof TypeError,
      },
    );
  } catch (error) {
    if (error instanceof TransientResponseError) {
      return error.response;
    }
    throw error;
  }
}

export async function graphqlRequest<TData, TVars>(
  {
    githubApiBaseUrlV4 = 'https://api.github.com/graphql',
    githubToken,
  }: {
    githubApiBaseUrlV4?: string;
    githubToken: string;
  },
  document: TypedDocumentNode<TData, TVars>,
  variables: TVars,
): Promise<OperationResultWithMeta<TData>> {
  const query = print(document);
  const opDef = document.definitions.find(
    (d) => d.kind === Kind.OPERATION_DEFINITION,
  );
  const operationName =
    opDef?.kind === Kind.OPERATION_DEFINITION ? opDef.name?.value : undefined;

  logger.verbose('Query:', query);
  logger.verbose('Variables:', variables);

  const response = await fetchWithRetry(() =>
    fetch(githubApiBaseUrlV4, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `bearer ${githubToken}`,
      },
      body: JSON.stringify({ query, variables, operationName }),
    }),
  );

  const responseHeaders = response.headers;
  const statusCode = response.status;

  let json: { data?: TData; errors?: any[] };
  try {
    json = (await response.json()) as typeof json;
  } catch {
    // Non-JSON response (e.g. 502 Bad Gateway HTML page)
    const error = {
      message: `[Network] ${response.statusText}`,
      graphQLErrors: [] as GitHubGraphQLError[],
    };
    logger.error('GraphQL Error:', error.message);
    return { data: undefined, error, responseHeaders, statusCode };
  }

  if (!response.ok && !json.errors) {
    const error = {
      message: `[Network] ${response.statusText}`,
      graphQLErrors: [] as GitHubGraphQLError[],
    };
    logger.error('GraphQL Error:', error.message);
    return { data: json.data, error, responseHeaders, statusCode };
  }

  if (json.errors?.length) {
    const graphQLErrors: GitHubGraphQLError[] = json.errors.map((e) => {
      const originalError = Object.assign(new Error(e.message), {
        type: e.type as 'NOT_FOUND' | undefined,
      });
      return new GraphQLError(e.message, {
        path: e.path,
        extensions: e.extensions,
        originalError,
      }) as GitHubGraphQLError;
    });
    const error = {
      message: `[GraphQL] ${json.errors.at(0).message}`,
      graphQLErrors,
    };
    logger.error('GraphQL Error:', error.message);
    return { data: json.data, error, responseHeaders, statusCode };
  }

  logger.verbose('Data:', json.data);
  return { data: json.data, error: undefined, responseHeaders, statusCode };
}
