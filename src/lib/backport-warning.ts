import { RequestError } from '@octokit/request-error';
import { getGithubV3ErrorMessage } from './github/v3/get-github-v3-error-message.js';

// Something that failed after the target pull request was created. The pull request exists, so the backport is still a success.
export type BackportWarning = {
  code: 'add-assignees-failed' | 'add-labels-failed' | 'add-reviewers-failed';
  message: string;
};

export function toWarning(
  code: BackportWarning['code'],
  description: string,
  error: unknown,
): BackportWarning {
  const reason =
    error instanceof RequestError
      ? getGithubV3ErrorMessage(error)
      : error instanceof Error
        ? error.message
        : String(error);

  return { code, message: `${description}: ${reason}` };
}
