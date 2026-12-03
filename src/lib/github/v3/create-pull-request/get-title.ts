import Handlebars from 'handlebars';
import type { ValidConfigOptions } from '../../../../options/options.js';
import { getSourceBranchFromCommits } from '../../../get-source-branch-from-commits.js';
import { logger } from '../../../logger.js';
import type { Commit } from '../../../sourceCommit/parse-source-commit.js';
import { getFirstLine } from '../../commit-formatters.js';

// Github rejects a pull request if its title is longer than this
export const MAX_PULL_REQUEST_TITLE_LENGTH = 256;

export function getTitle({
  options,
  commits,
  targetBranch,
}: {
  options: ValidConfigOptions;
  commits: Commit[];
  targetBranch: string;
}) {
  const sourceBranch = getSourceBranchFromCommits(commits);
  const commitMessages = commits
    .map((c) => getFirstLine(c.sourceCommit.message))
    .join(' | ');

  const defaultPrTitle = '[{{targetBranch}}] {{commitMessages}}';

  // Replacer functions insert the values verbatim, so `$` sequences in them
  // (e.g. `$&` or `$$` in a commit message) aren't treated as replacement patterns
  const prTitle = (options.prTitle ?? defaultPrTitle)
    .replaceAll(
      '{{commitMessages}}',
      () => `{{{{raw}}}}${commitMessages}{{{{/raw}}}}`,
    )
    .replaceAll('{{targetBranch}}', () => targetBranch)
    .replaceAll('{{sourceBranch}}', () => sourceBranch);

  return truncateTitle(renderTitle(prTitle, commits));
}

function renderTitle(prTitle: string, commits: Commit[]) {
  try {
    const template = Handlebars.compile(prTitle, { noEscape: true });
    return template({
      sourcePullRequest: commits.at(0)?.sourcePullRequest, // assume that all commits are from the same PR
      commits,
    });
  } catch (error) {
    logger.error('Error while compiling PR title template', error);
    return prTitle.replaceAll('{{{{raw}}}}', '').replaceAll('{{{{/raw}}}}', '');
  }
}

function truncateTitle(title: string) {
  if (title.length <= MAX_PULL_REQUEST_TITLE_LENGTH) {
    return title;
  }

  return (
    title
      .slice(0, MAX_PULL_REQUEST_TITLE_LENGTH - 1)
      // don't end in the middle of a surrogate pair (e.g. an emoji)
      .replace(/[\uD800-\uDBFF]$/, '')
      .trimEnd() + '…'
  );
}
