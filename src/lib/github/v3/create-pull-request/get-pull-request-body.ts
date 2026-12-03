import Handlebars from 'handlebars';
import type { ValidConfigOptions } from '../../../../options/options.js';
import { getPackageVersion } from '../../../../utils/package-version.js';
import { getSourceBranchFromCommits } from '../../../get-source-branch-from-commits.js';
import { logger } from '../../../logger.js';
import type { Commit } from '../../../sourceCommit/parse-source-commit.js';
import { getFirstLine, getShortSha } from '../../commit-formatters.js';

// Github rejects a pull request if its description is longer than this
export const MAX_PULL_REQUEST_BODY_LENGTH = 65_536;

const TRUNCATION_NOTE =
  '\n\n---\n**Note:** This description was truncated because it exceeded the maximum length of a pull request description.';

export function getPullRequestBody({
  options,
  commits,
  targetBranch,
  hasAnyCommitWithConflicts = false,
  unresolvedFiles = [],
}: {
  options: ValidConfigOptions;
  commits: Commit[];
  targetBranch: string;
  hasAnyCommitWithConflicts?: boolean;
  unresolvedFiles?: string[];
}) {
  const conflictNote = hasAnyCommitWithConflicts
    ? getConflictResolutionNote(options.conflictResolution, unresolvedFiles)
    : '';

  // the conflict note is appended last, and is never truncated
  const maxLength = MAX_PULL_REQUEST_BODY_LENGTH - conflictNote.length;

  const description = renderDescription({ options, commits, targetBranch });
  if (description.length <= maxLength) {
    return description + conflictNote;
  }

  // The description is usually too long because the template includes the commits as JSON (`{{commitsStringified}}`).
  // The message of a squashed commit contains the entire description of the source pull request, and it is included twice.
  // Keeping only the first line of each message shortens the description while the JSON stays valid.
  logger.warn(
    `The pull request description is too long (${description.length} characters). Retrying with only the first line of each commit message`,
  );
  const shortDescription = renderDescription({
    options,
    commits: commits.map(withShortCommitMessages),
    targetBranch,
  });
  if (shortDescription.length <= maxLength) {
    return shortDescription + conflictNote;
  }

  logger.warn(
    `The pull request description is still too long (${shortDescription.length} characters) and will be truncated`,
  );
  return (
    truncate(shortDescription, maxLength - TRUNCATION_NOTE.length) +
    TRUNCATION_NOTE +
    conflictNote
  );
}

function withShortCommitMessages(commit: Commit): Commit {
  const { sourceCommit, sourcePullRequest, targetPullRequestStates } = commit;
  return {
    ...commit,
    sourceCommit: {
      ...sourceCommit,
      message: getFirstLine(sourceCommit.message),
    },
    sourcePullRequest: sourcePullRequest?.mergeCommit
      ? {
          ...sourcePullRequest,
          mergeCommit: {
            ...sourcePullRequest.mergeCommit,
            message: getFirstLine(sourcePullRequest.mergeCommit.message),
          },
        }
      : sourcePullRequest,
    // The source branch is listed here with the message of the source commit,
    // and merged backports with the message of their merge commit, which is as long as the source commit message.
    targetPullRequestStates: targetPullRequestStates.map((state) =>
      state.mergeCommit
        ? {
            ...state,
            mergeCommit: {
              ...state.mergeCommit,
              message: getFirstLine(state.mergeCommit.message),
            },
          }
        : state,
    ),
  };
}

function truncate(text: string, maxLength: number) {
  let truncated = text.slice(0, maxLength);

  // Don't end inside an HTML comment: it would hide everything that follows.
  // This also drops a partial `<!--BACKPORT [...] BACKPORT-->` marker, so it is either complete or absent.
  const commentStart = truncated.lastIndexOf('<!--');
  if (commentStart > truncated.lastIndexOf('-->')) {
    truncated = truncated.slice(0, commentStart);
  }

  // don't end in the middle of a surrogate pair (e.g. an emoji)
  return truncated.replace(/[\uD800-\uDBFF]$/, '').trimEnd();
}

function renderDescription({
  options,
  commits,
  targetBranch,
}: {
  options: ValidConfigOptions;
  commits: Commit[];
  targetBranch: string;
}) {
  const commitMessagesAsString = commits
    .map((c) => {
      const message = c.sourcePullRequest
        ? `[${getFirstLine(c.sourceCommit.message)}](${c.sourcePullRequest.url})`
        : `${getFirstLine(c.sourceCommit.message)} (${getShortSha(
            c.sourceCommit.sha,
          )})`;

      return ` - ${message}`;
    })
    .join('\n');

  const sourceBranch = getSourceBranchFromCommits(commits);

  const defaultPrDescription =
    '# Backport\n\n' +
    'This will backport the following commits from `{{sourceBranch}}` to `{{targetBranch}}`:\n' +
    '{{commitMessages}}\n\n' +
    '<!--- Backport version: {{PACKAGE_VERSION}} -->\n\n' +
    '### Questions ?\n' +
    'Please refer to the [Backport tool documentation](https://github.com/sorenlouv/backport)';

  const commitsStringified = stripMarkdownComments(
    `{{{{raw}}}}${JSON.stringify(commits)}{{{{/raw}}}}`,
  );

  const prDescription = (options.prDescription ?? defaultPrDescription)

    // Dynamic values are passed via replacer functions so `$` sequences in them
    // (e.g. `$&` or `$$` in a commit message) are inserted verbatim instead of
    // being interpreted as replacement patterns.

    // replace defaultPrDescription
    .replaceAll('{{defaultPrDescription}}', () => defaultPrDescription)
    .replaceAll('{defaultPrDescription}', () => defaultPrDescription) // for backwards compatibility
    // replace commitMessages
    .replaceAll(
      '{{commitMessages}}',
      () => `{{{{raw}}}}${commitMessagesAsString}{{{{/raw}}}}`,
    )

    // replace commits
    .replaceAll('{{commits}}', '{{commitsAsJson}}')
    .replaceAll('{commits}', () => commitsStringified) // for backwards compatibility
    .replaceAll('{{commitsStringified}}', () => commitsStringified)
    .replaceAll('{{commitsAsJson}}', '{{commits}}')

    // replace sourceBranch and targetBranch
    .replaceAll('{{sourceBranch}}', () => sourceBranch)
    .replaceAll('{{targetBranch}}', () => targetBranch)

    // replace package version
    .replaceAll('{{PACKAGE_VERSION}}', () => getPackageVersion());

  let body: string;
  try {
    const template = Handlebars.compile(prDescription, { noEscape: true });
    body = template({
      sourcePullRequest: commits.at(0)?.sourcePullRequest, // assume that all commits are from the same PR
      commits,
    });
  } catch (error) {
    logger.error('Could not compile PR description', error);
    body = prDescription
      .replaceAll('{{{{raw}}}}', '')
      .replaceAll('{{{{/raw}}}}', '');
  }

  return body;
}

function getConflictResolutionNote(
  conflictResolution: ValidConfigOptions['conflictResolution'],
  unresolvedFiles: string[],
): string {
  const header = '\n\n---\n';

  // `commit` mode commits files with raw conflict markers checked in;
  // `theirs` retries the cherry-pick with --strategy-option=theirs. Both end
  // up with files the reviewer must look at — same trailer shape, different
  // base text and file-list label.
  const { base, fileListLabel } =
    conflictResolution === 'commit'
      ? {
          base:
            '**Note:** This PR was created with conflict markers committed verbatim ' +
            "to the affected files (`conflictResolution: 'commit'`). " +
            'The conflicting hunks must be resolved manually before this PR can be merged.',
          fileListLabel:
            'The following files contain committed conflict markers:',
        }
      : {
          base:
            '**Note:** This PR was created with conflicts auto-resolved in favor of the source commit ' +
            '(`--strategy-option=theirs`). Please review the changes carefully.',
          fileListLabel:
            'The following files still had unresolved conflicts after the retry:',
        };

  const note = header + base;
  if (unresolvedFiles.length === 0) {
    return note;
  }

  const fileList = unresolvedFiles.map((f) => `\n - \`${f}\``).join('');
  return note + `\n\n${fileListLabel}${fileList}`;
}

function stripMarkdownComments(str: string): string {
  return str.replaceAll(/<!--[\s\S]*?-->/g, '');
}
