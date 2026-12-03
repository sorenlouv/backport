/**
 * Factories for the fully typed objects that tests pass to the code under test.
 * They fill in every required field, so a fixture only sets the fields its test is about, without casting.
 */
import type { Commit } from '../lib/sourceCommit/parse-source-commit.js';
import type { ValidConfigOptions } from '../options/options.js';
import { defaultConfigOptions } from '../options/options.js';

/**
 * Options as `getOptions()` resolves them: the schema defaults plus the fields resolved at startup.
 *
 * The defaults are those of a real run, so some of them are truthy:
 * `interactive`, `fork`, `cherryPickRef`, `noVerify`, `multipleBranches` and `publishStatusCommentOnSuccess` are `true`.
 * Set them explicitly when the test depends on them.
 */
export function createOptions(
  overrides: Partial<ValidConfigOptions> = {},
): ValidConfigOptions {
  return {
    // cloned, so a test that mutates an array option doesn't leak into other tests
    ...structuredClone(defaultConfigOptions),
    githubToken: 'my-github-token',
    author: null,
    repoOwner: 'backport-org',
    repoName: 'backport-e2e',
    repoForkOwner: 'sorenlouv',
    authenticatedUsername: 'sorenlouv',
    sourceBranch: 'main',
    ...overrides,
  };
}

type SourcePullRequest = NonNullable<Commit['sourcePullRequest']>;

export type CommitOverrides = Partial<
  Omit<Commit, 'sourceCommit' | 'sourcePullRequest'>
> & {
  sourceCommit?: Partial<Commit['sourceCommit']>;
  // without it the commit has no source pull request (it was pushed directly to the source branch)
  sourcePullRequest?: Partial<SourcePullRequest>;
};

/**
 * A source commit as `parseSourceCommit()` returns it.
 * `sourceCommit` and `sourcePullRequest` are merged with their defaults, so a fixture can set a single nested field.
 */
export function createCommit({
  sourceCommit,
  sourcePullRequest,
  ...overrides
}: CommitOverrides = {}): Commit {
  return {
    author: { name: 'Test User', email: 'test@example.com' },
    sourceCommit: {
      committedDate: '2021-01-01T00:00:00Z',
      message: 'My commit message',
      sha: 'abcdef1234567890abcdef1234567890abcdef12',
      branchLabelMapping: undefined,
      ...sourceCommit,
    },
    sourcePullRequest:
      sourcePullRequest && createSourcePullRequest(sourcePullRequest),
    sourceBranch: 'main',
    suggestedTargetBranches: [],
    targetPullRequestStates: [],
    ...overrides,
  };
}

function createSourcePullRequest(
  overrides: Partial<SourcePullRequest>,
): SourcePullRequest {
  const number = overrides.number ?? 1;
  return {
    number,
    title: 'My pull request',
    url: `https://github.com/backport-org/backport-e2e/pull/${number}`,
    labels: [],
    ...overrides,
  };
}
