# Programmatic API

The `backport` package can be imported as a Node module for use in automation scripts. See the [Backport GitHub Action](https://github.com/sorenlouv/backport-github-action) for a real-world example.

### `backportRun(options, processArgs, exitCodeOnFailure)`

Backport one or more commits programmatically. Commits can be selected via `pullNumber` or `sha`.

**Arguments:**

- `options` _object_ — accepts all [configuration options](configuration.md#options-reference)
- `processArgs` _string[]_ — forward CLI arguments from the calling process (e.g. `process.argv.slice(2)`)
- `exitCodeOnFailure` _boolean_ — if `true`, sets `process.exitCode` to `1` when the run fails, or when the backport to any of the target branches fails (the results then contain an error). Not when there are no target branches (`no-branches-exception`). Default: `true`

**Example:**

```ts
import { backportRun } from 'backport';

const result = await backportRun({
  options: {
    githubToken: 'ghp_very_secret',
    repoName: 'kibana',
    repoOwner: 'elastic',
    pullNumber: 121633,
    interactive: false,
  },
});
```

A successful result (`status: 'success'`) has `warnings` when something failed after the backport pull request was created, e.g. adding labels, assignees or reviewers. Each warning has a `code` (`add-labels-failed`, `add-assignees-failed` or `add-reviewers-failed`) and a `message`. Without failures there is no `warnings` field.

### `getCommits(options)`

Retrieve information about commits and whether they have been backported. Useful for building dashboards or CI status checks.

**Arguments:**

- `githubToken` _string_ **(Required)** — GitHub access token
- `repoName` _string_ **(Required)** — Name of repository
- `repoOwner` _string_ **(Required)** — Owner of repository (organisation or username)
- `author` _string_ — Filter commits by GitHub username
- `pullNumber` _number_ — Filter commits by pull request number
- `sha` _string_ — Filter commits by commit sha
- `sourceBranch` _string_ — Branch to list commits from. Defaults to the repository's default branch

**Example:**

```ts
import { getCommits } from 'backport';

const commits = await getCommits({
  githubToken: 'ghp_very_secret',
  repoName: 'kibana',
  repoOwner: 'elastic',
  pullNumber: 121633,
});

/*
[{
  sourceCommit: {
    committedDate: '2021-12-20T14:20:16Z',
    sha: 'd421ddcf6157150596581c7885afa3690cec6339',
    message: '[APM] Add note about synthtrace to APM docs (#121633)',
  },
  sourcePullRequest: {
    number: 121633,
    url: 'https://github.com/elastic/kibana/pull/121633',
    mergeCommit: {
      sha: 'd421ddcf6157150596581c7885afa3690cec6339',
      message: '[APM] Add note about synthtrace to APM docs (#121633)',
    }
  },
  sourceBranch: 'main',
  targetPullRequestStates: [
    {
      url: 'https://github.com/elastic/kibana/pull/121643',
      number: 121643,
      branch: '8.0',
      state: 'MERGED'
    }
  ]
}]
*/
```

### `parseStatusComment(commentBody)`

Read the results from a status comment that backport posted on the source pull request (see [`publishStatusCommentOnSuccess`](configuration.md#publishstatuscommentonabort--publishstatuscommentonfailure--publishstatuscommentonsuccess)). The comment contains them as JSON in an HTML comment, which is not rendered. Returns `undefined` for a comment without that data, such as one posted by a version of backport that did not add it.

Anyone who can comment on the pull request can post a comment that contains the same data, so check who posted the comment before relying on it.

**Example:**

```ts
import { parseStatusComment } from 'backport';

const data = parseStatusComment(comment.body);

/*
{
  version: 1,
  backportVersion: '12.2.0',
  sourcePullRequestNumber: 121633,
  results: [
    {
      status: 'success',
      targetBranch: '8.x',
      pullRequestNumber: 121643,
      pullRequestUrl: 'https://github.com/elastic/kibana/pull/121643'
    },
    {
      status: 'error',
      targetBranch: '8.19',
      errorCode: 'merge-conflict-exception',
      errorMessage: 'Commit could not be cherrypicked due to conflicts in: src/index.ts'
    }
  ]
}
*/
```

`errorMessage` is omitted for an unhandled exception, as it is in the rendered comment. `targetBranch` is omitted for an error that happened before a target branch was processed.
