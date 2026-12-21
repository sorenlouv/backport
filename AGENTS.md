# Agents

## Landing changes

`main` is protected: every change lands as a squash-merged PR, and merging it publishes a release to npm. This replaces the landing step of the global worktree workflow. Do not fast-forward the primary checkout (`~/dev/backport`) to your branch. The squash merge gives your work a new commit on `origin/main`, so a local fast-forward leaves the primary's `main` diverged from it, and only a hard reset recovers.

Once the checks pass in your worktree, push the branch and open a PR (pushing needs the user's go-ahead). Give it exactly one `release:*` label and a Conventional Commits title: see "Release labels" and "Pull request titles" in `CONTRIBUTING.md`. Keep the worktree until the PR is merged, then remove it and its branch.

## Manual validation

Use the `backport-org/backport-demo` repo for end-to-end CLI validation. You can commit and push to it, create PRs (via `gh` CLI), then run:

```
node bin/backport --repo backport-org/backport-demo --no-fork --github-token $(gh auth token)
```

Test scenarios to cover:

- **Clean backport**: `--pr <number> --target-branch production --non-interactive`
- **Dry run**: add `--dry-run` to verify no side effects
- **Conflict with auto-resolve**: `--conflict-resolution theirs --non-interactive`
- **Conflict with commit**: `--conflict-resolution commit --non-interactive`
- **List mode**: `--ls` to verify commit listing
- **Multiple branches**: `--target-branch production --target-branch staging`

## Tests

- `npm test` — runs **unit tests only**. No credentials needed. Use this for routine verification.
- `npm run test:all` — runs **all** test tiers (unit + private + mutation + integration). Requires a `GITHUB_TOKEN` env var (GitHub PAT) and makes live GitHub API calls.
- `npm test -- somefile.unit.test.ts` — run a single unit test file. For other tiers, use the tier script, e.g. `npm run test:private -- somefile.private.test.ts`.

Test tiers:

- `*.unit.test.ts` — offline unit tests (mocked HTTP), run via `npm run test:unit` (same as `npm test`)
- `*.private.test.ts` — live read-only GitHub API calls, require `GITHUB_TOKEN`, run via `npm run test:private`
- `*.mutation.test.ts` — live GitHub API calls with **write** access, sequential execution (mutate shared state), run via `npm run test:mutation`
- `*.integration.test.ts` — run real subprocesses without network access or credentials: git commands against local sandbox repos, and packing + installing the npm tarball to verify the published artifact. Run via `npm run test:integration`

Test conventions:

- `cleanupFetchMock()` fails the test if a request was made that no mock matched, even when the code under test swallows the error. Mock every request a test triggers.
- Unit tests must not load the real logger (it writes to `~/.backport`). It is mocked globally in `src/test/setupFiles/automatic-mocks.ts`.
- Test-only fixtures and mocks live in `src/test/`, which is excluded from the published build.
- `src/test/e2e/backport-run.integration.test.ts` runs `backportRun` end to end with real git against local bare repositories and a mocked Github API. Prefer adding a scenario there over mocking `spawnPromise` when a change touches the clone, cherry-pick or push flow. A scenario that needs a push belongs there, not in the private tier.

Live tiers (private and mutation):

- The private tier is read-only. Backport runs in it use `--dry-run` (`dryRun: true`), and a `pre-push` hook (`src/test/setupFiles/read-only-git-hooks`, installed by `vitest.config.private.ts`) rejects any `git push`. Tests that write to Github are mutation tests.
- Tests must not depend on whose token runs them: CI may use a token from a different account than the one that authored the fixtures. Use `FIXTURE_AUTHOR` for the author of the fixture commits and `getAuthenticatedUser()` for the token's user (`src/test/helpers/github-user.ts`). `runBackportViaCli` passes `--author=<FIXTURE_AUTHOR>` unless the args set `--author` or `--all`.
- `src/test/setupFiles/github-preflight.ts` checks the token and the GraphQL rate limit once before a run, and fails the run with one message when either is a problem.
- The live tiers do not retry failed tests: most suites fetch in `beforeAll`, which a retry does not run again, and retries spend rate limit. The API clients already retry transient Github errors.
- Mutation tests clean up what earlier runs left behind at the start (see `src/test/helpers/github-fixture-repos.ts`), so a failed cleanup does not break the next run. Assert on the branches and pull requests a test creates, not on the full list in a repo.

## Lint and format

- `npm run lint` — `tsc --noEmit` (TypeScript 7), `oxlint` (with type-aware rules via `oxlint-tsgolint`) and `oxfmt --check`. `npm run lint:fix` applies fixes and formats.
- Config: `.oxlintrc.json` and `.oxfmtrc.json`. There is no ESLint or Prettier; oxfmt's `sortImports` replaces `import/order`.
- Unicorn rules are oxlint's native implementation, a subset of eslint-plugin-unicorn. A rule missing from `oxlint --rules` is not available; don't add eslint-plugin-unicorn back through `jsPlugins` (decided against: it more than doubles lint time).

## GraphQL

GraphQL codegen config is in `scripts/codegen-config.ts`. Queries live inline as `graphql()` tagged templates in `src/lib/github/v4/`. The client preset emits Node ESM imports with `importExtension: '.js'`.

Codegen emits documents as strings (`documentMode: 'string'`), which `scripts/codegen-print-documents.js` reprints with `print()`. The client sends them as they are and reads the operation name and type from the document's `__meta__`, so the `graphql` package is not needed at runtime. Keep it that way: don't import from `graphql` in `src/` other than `import type`. Bundlers targeting Node (ncc, esbuild) resolve its CommonJS entry, which is not tree-shakeable, so even `GraphQLError` alone puts the whole package (about 280 kB minified) in the bundles that consume backport, such as backport-github-action's.

Useful commands:

- `npm run graphql:validate` — validate all queries against `schema.graphql`
- `npm run graphql:execute -- --list` — list all operations
- `npm run graphql:execute -- --operation AuthorId --variables '{"author":"sorenlouv"}'` — execute a query (requires `GITHUB_TOKEN` in `.env`)

If you see **"Cannot find module graphql/generated"** (or `generated/package-version`), run `npm run build` to regenerate them. `npm run codegen` generates the GraphQL types in `src/graphql/generated/` and the package version in `src/generated/package-version.ts`; both are gitignored.

## Logging

- The log file is read by consumers: kibana-github-actions turns every `error` entry into an error annotation and every `warn` entry into a warning annotation. Log expected, handled failures at `info` or below.
- Put values in the message: ``logger.error(`Could not add labels: ${message}`)``. A string passed as the second argument is dropped from the log entry; only objects and errors are kept, as metadata.
