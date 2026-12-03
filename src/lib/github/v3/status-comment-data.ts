/** Machine-readable data in the status comment that backport posts on the source pull request. */
import { z } from 'zod';
import type { Result } from '../../run-sequentially.js';

const statusCommentDataSchema = z.object({
  // incremented when the data changes in a way that is not backwards compatible
  version: z.literal(1),
  backportVersion: z.string(),
  sourcePullRequestNumber: z.number(),
  results: z.array(
    z.discriminatedUnion('status', [
      z.object({
        status: z.literal('success'),
        targetBranch: z.string(),
        pullRequestNumber: z.number(),
        pullRequestUrl: z.string(),
      }),
      z.object({
        status: z.literal('error'),
        // absent when the run failed before a target branch was being processed
        targetBranch: z.string().optional(),
        // a `BackportErrorCode` or "unhandled-exception". A string, so codes added later can still be parsed
        errorCode: z.string(),
        // absent for unhandled exceptions, whose message is not shown in the comment either
        errorMessage: z.string().optional(),
      }),
    ]),
  ),
});

export type StatusCommentData = z.infer<typeof statusCommentDataSchema>;

// `BACKPORT_STATUS` and not `BACKPORT`: `<!--BACKPORT [...] BACKPORT-->` holds the commits in the description of a backport pull request
const MARKER_PATTERN = /<!--BACKPORT_STATUS (.*?) BACKPORT_STATUS-->/s;

export function getStatusCommentMarker({
  backportVersion,
  sourcePullRequestNumber,
  results,
}: {
  backportVersion: string;
  sourcePullRequestNumber: number;
  results: Result[];
}): string {
  const data: StatusCommentData = {
    version: 1,
    backportVersion,
    sourcePullRequestNumber,
    results: results.map((result) =>
      result.status === 'success'
        ? {
            status: 'success',
            targetBranch: result.targetBranch,
            pullRequestNumber: result.pullRequestNumber,
            pullRequestUrl: result.pullRequestUrl,
          }
        : {
            status: 'error',
            targetBranch: result.targetBranch,
            errorCode: result.errorCode,
            errorMessage:
              result.errorCode === 'unhandled-exception'
                ? undefined
                : result.errorMessage,
          },
    ),
  };

  // `<` and `>` are escaped (still valid JSON), so a value cannot end the HTML comment early
  const json = JSON.stringify(data)
    .replaceAll('<', String.raw`\u003c`)
    .replaceAll('>', String.raw`\u003e`);

  return `<!--BACKPORT_STATUS ${json} BACKPORT_STATUS-->`;
}

/**
 * Reads the data that backport adds to its status comment on the source pull request: the result for each target branch.
 * Returns `undefined` if the comment has no valid data, e.g. because it was posted by an older version of backport.
 *
 * Anyone who can comment on the pull request can post a comment with this data: check who posted the comment before trusting it.
 */
export function parseStatusComment(
  commentBody: string,
): StatusCommentData | undefined {
  const json = MARKER_PATTERN.exec(commentBody)?.[1];
  if (json === undefined) {
    return;
  }

  try {
    const result = statusCommentDataSchema.safeParse(JSON.parse(json));
    return result.success ? result.data : undefined;
  } catch {
    // not JSON
    return;
  }
}
