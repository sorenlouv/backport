/*
 * Global setup for the tiers that call Github (private, mutation and `test:all`).
 * Checks the token and the GraphQL rate limit once, before any test file runs, so that an invalid token or an
 * exhausted rate limit fails the run with one message instead of failing every test.
 */

import type { TestProject } from 'vitest/node';
import { getDevGithubToken } from '../helpers/get-dev-github-token.js';

// A run of the private tier used up to ~400 points (measured in December 2026). Below this, a run would fail part way through.
const MIN_GRAPHQL_POINTS = 500;

// Github counts a user's requests in more than one rate limit bucket, and answers each request from one of them:
// consecutive requests alternate between buckets with different reset times. One bucket can be used up while
// another has points left, so the check samples a few requests and goes by the lowest.
const SAMPLES = 3;

interface PreflightResponse {
  data?: { viewer: { login: string } };
  errors?: Array<{ type?: string; message: string }>;
}

interface RateLimitSample {
  login: string;
  remaining: number;
  limit: number;
  resetAt: string;
}

export default async function setup(project: TestProject) {
  const githubToken = getDevGithubToken();

  let lowest = await sampleRateLimit(githubToken);
  for (let i = 1; i < SAMPLES; i++) {
    const sample = await sampleRateLimit(githubToken);
    if (sample.remaining < lowest.remaining) {
      lowest = sample;
    }
  }

  if (lowest.remaining < MIN_GRAPHQL_POINTS) {
    throw new Error(
      `Only ${lowest.remaining} of ${lowest.limit} GraphQL rate limit points are left for "${lowest.login}", ` +
        `which is not enough for a run. The limit resets at ${lowest.resetAt}. ` +
        'All tokens and apps of an account share its rate limit.',
    );
  }

  console.log(
    `Github preflight: token belongs to "${lowest.login}", ${lowest.remaining}/${lowest.limit} GraphQL points left (resets at ${lowest.resetAt})`,
  );

  project.provide('githubViewerLogin', lowest.login);
}

async function sampleRateLimit(githubToken: string): Promise<RateLimitSample> {
  const res = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: {
      Authorization: `bearer ${githubToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ query: 'query { viewer { login } }' }),
  });

  if (res.status === 401) {
    throw new Error(
      'GITHUB_TOKEN was rejected by Github (401 Unauthorized): it is invalid, expired or revoked. ' +
        'On CI, update the repository secret. Dependabot PRs read their own copy of it, from the Dependabot secrets.',
    );
  }

  // The headers describe the bucket that answered this request. The `rateLimit` GraphQL field does not:
  // it can report a different bucket than the one that is used up.
  const remainingHeader = res.headers.get('x-ratelimit-remaining');
  const remaining =
    remainingHeader === null ? Infinity : Number(remainingHeader);
  const limit = Number(res.headers.get('x-ratelimit-limit'));
  const reset = Number(res.headers.get('x-ratelimit-reset'));
  const resetAt = reset
    ? new Date(reset * 1000).toISOString()
    : 'an unknown time';

  const body = (await res.json().catch(() => ({}))) as PreflightResponse;
  if (
    remaining === 0 ||
    body.errors?.some((e) => e.type?.startsWith('RATE_LIMIT'))
  ) {
    throw new Error(
      `The GraphQL rate limit of the GITHUB_TOKEN's account is used up. It resets at ${resetAt}. ` +
        'All tokens and apps of an account share its rate limit.',
    );
  }

  if (!body.data) {
    const message =
      body.errors?.map((e) => e.message).join('; ') ?? res.statusText;
    throw new Error(
      `Could not check the GITHUB_TOKEN (status ${res.status}): ${message}`,
    );
  }

  return { login: body.data.viewer.login, remaining, limit, resetAt };
}
