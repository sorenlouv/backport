import { Octokit } from '@octokit/rest';
import type { BackportResponse } from '../../entrypoint.api.js';
import { getDevGithubToken } from '../helpers/get-dev-github-token.js';
import {
  closeOpenPullRequests,
  getSuccessResult,
} from '../helpers/github-fixture-repos.js';
import { runBackportViaCli } from './run-backport-via-cli.js';

const githubToken = getDevGithubToken();
const octokit = new Octokit({ auth: githubToken });

vi.setConfig({ testTimeout: 25_000, hookTimeout: 60_000 });

describe('backport-org/repo-with-reviewed-pull-requests', () => {
  let pullRequest: Awaited<ReturnType<typeof getPullRequest>>;
  beforeAll(async () => {
    // a backport pull request that is already open would be reused
    await closeOpenPullRequests(octokit, {
      owner: 'backport-org',
      repo: 'repo-with-reviewed-pull-requests',
    });

    // not a dry run: it clones, pushes and creates the pull request
    const { output } = await runBackportViaCli(
      [
        '--repo=backport-org/repo-with-reviewed-pull-requests',
        '--copy-source-pr-reviewers',
        '--copy-source-pr-labels',
        '--pr=2',
        '--branch=production',
        '--no-fork',
        `--github-token=${githubToken}`,
        '--json',
      ],
      { timeoutSeconds: 45 },
    );

    const { results } = JSON.parse(output) as BackportResponse;
    const { pullRequestNumber } = getSuccessResult(results[0]);
    pullRequest = await getPullRequest(pullRequestNumber);
  });

  it('copies labels over', () => {
    const labels = pullRequest.data.labels.map((l) => l.name);
    expect(labels).toEqual([
      'documentation',
      'enhancement',
      'good first issue',
    ]);
  });

  it('copies reviewers over', () => {
    const reviewers = pullRequest.data.requested_reviewers?.map((r) => r.login);
    expect(reviewers).toEqual(['backport-demo-user']);
  });
});

function getPullRequest(pr: number) {
  return octokit.pulls.get({
    owner: 'backport-org',
    repo: 'repo-with-reviewed-pull-requests',
    pull_number: pr,
  });
}
