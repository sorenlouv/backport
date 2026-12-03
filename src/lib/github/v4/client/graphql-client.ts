/** Low-level GraphQL client with retry logic (p-retry) for GitHub v4 API. */
import type { TypedDocumentNode } from '@graphql-typed-document-node/core';
import { GraphQLError, print, Kind, OperationTypeNode } from 'graphql';
import { logger } from '../../../logger.js';
import { isRetryableStatusCode, retryRequest } from '../../retry-request.js';

export interface GitHubGraphQLError extends GraphQLError {
  type?: 'FORBIDDEN';
  extensions: { saml_failure?: boolean; type?: string; [key: string]: unknown };
  originalError:
    | ({
        // the error type Github sends, e.g. "NOT_FOUND" or "UNPROCESSABLE"
        type?: string;
      } & GraphQLError['originalError'])
    | undefined;
}

export interface OperationResultWithMeta<Data = any> {
  data: Data | undefined;
  error: { message: string; graphQLErrors: GitHubGraphQLError[] } | undefined;
  responseHeaders: Headers | undefined;
  statusCode: number | undefined;
}

type ResponseBody<TData> = { data?: TData; errors?: any[] };
type ParsedResponse<TData> = {
  response: Response;
  // `undefined` if the body is not JSON (e.g. the HTML page of a "502 Bad Gateway")
  json: ResponseBody<TData> | undefined;
};

class TransientResponseError<TData> extends Error {
  parsedResponse: ParsedResponse<TData>;
  constructor(parsedResponse: ParsedResponse<TData>) {
    const { response, json } = parsedResponse;
    super(
      response.ok
        ? `GitHub GraphQL API returned: ${json?.errors?.at(0)?.message}`
        : `GitHub GraphQL API returned ${response.status} ${response.statusText}`,
    );
    this.name = 'TransientResponseError';
    this.parsedResponse = parsedResponse;
  }
}

// Github occasionally fails to execute a query and responds with "200 OK" and this error:
// "Something went wrong while executing your query on <date>. Please include `<request id>` when reporting this issue."
function hasTransientGraphqlError(json: ResponseBody<unknown> | undefined) {
  return (
    json?.errors?.some(
      (error) =>
        typeof error?.message === 'string' &&
        error.message.startsWith(
          'Something went wrong while executing your query',
        ),
    ) ?? false
  );
}

// Retries transient server errors (5xx), rate limiting (429) and network failures.
// Queries are also retried when Github fails to execute them. Mutations are not, since they may have been applied.
// If the server keeps failing, the last response is returned so the caller can report it.
async function fetchWithRetry<TData>(
  doFetch: () => Promise<Response>,
  { isQuery }: { isQuery: boolean },
): Promise<ParsedResponse<TData>> {
  try {
    return await retryRequest(
      async () => {
        const response = await doFetch();

        let json: ResponseBody<TData> | undefined;
        try {
          json = (await response.json()) as ResponseBody<TData>;
        } catch {
          // not JSON
        }

        if (
          isRetryableStatusCode(response.status) ||
          (isQuery && hasTransientGraphqlError(json))
        ) {
          throw new TransientResponseError({ response, json });
        }

        return { response, json };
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
      return (error as TransientResponseError<TData>).parsedResponse;
    }
    throw error;
  }
}

function getHttpErrorMessage(response: Response) {
  // The request was retried and the server kept failing.
  // The status code is included because `statusText` is empty for HTTP/2 responses.
  if (isRetryableStatusCode(response.status)) {
    return `GitHub GraphQL API returned ${response.status} ${response.statusText}`.trim();
  }

  return `[Network] ${response.statusText}`;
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
  {
    isExpectedError,
  }: {
    // Errors that the caller handles. They are logged at info level instead of error level.
    isExpectedError?: (error: GitHubGraphQLError) => boolean;
  } = {},
): Promise<OperationResultWithMeta<TData>> {
  const query = print(document);
  const opDef = document.definitions.find(
    (d) => d.kind === Kind.OPERATION_DEFINITION,
  );
  const operationName =
    opDef?.kind === Kind.OPERATION_DEFINITION ? opDef.name?.value : undefined;
  const isQuery =
    opDef?.kind === Kind.OPERATION_DEFINITION &&
    opDef.operation === OperationTypeNode.QUERY;

  // the message has to contain the values: a string given as the second argument is not included in the log entry
  logger.verbose(`Query: ${query}`);
  logger.verbose('Variables:', variables);

  const { response, json } = await fetchWithRetry<TData>(
    () =>
      fetch(githubApiBaseUrlV4, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `bearer ${githubToken}`,
        },
        body: JSON.stringify({ query, variables, operationName }),
      }),
    { isQuery },
  );

  const responseHeaders = response.headers;
  const statusCode = response.status;

  if (!json) {
    // Non-JSON response (e.g. 502 Bad Gateway HTML page)
    const error = {
      message: getHttpErrorMessage(response),
      graphQLErrors: [] as GitHubGraphQLError[],
    };
    logger.error(`GraphQL Error: ${error.message}`);
    return { data: undefined, error, responseHeaders, statusCode };
  }

  if (!response.ok && !json.errors) {
    const error = {
      message: getHttpErrorMessage(response),
      graphQLErrors: [] as GitHubGraphQLError[],
    };
    logger.error(`GraphQL Error: ${error.message}`);
    return { data: json.data, error, responseHeaders, statusCode };
  }

  if (json.errors?.length) {
    const graphQLErrors: GitHubGraphQLError[] = json.errors.map((e) => {
      const originalError = Object.assign(new Error(e.message), {
        type: e.type as string | undefined,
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
    if (isExpectedError && graphQLErrors.every(isExpectedError)) {
      logger.info(`GraphQL Error: ${error.message}`);
    } else {
      logger.error(`GraphQL Error: ${error.message}`);
    }
    return { data: json.data, error, responseHeaders, statusCode };
  }

  logger.verbose('Data:', json.data);
  return { data: json.data, error: undefined, responseHeaders, statusCode };
}
