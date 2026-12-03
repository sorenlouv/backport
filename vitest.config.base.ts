import type { ViteUserConfig } from 'vitest/config';

// ensure timezone is always in UTC
process.env.TZ = 'UTC';
process.env.NODE_ENV = 'test';

type TestConfig = NonNullable<ViteUserConfig['test']>;

// Shared by all test tiers. Each `vitest.config.<tier>.ts` adds the files to include and how to run them.
export const baseTestConfig: TestConfig = {
  globals: true,
  environment: 'node',
  setupFiles: ['./src/test/setupFiles/automatic-mocks.ts'],
  clearMocks: true,
  snapshotSerializers: ['./src/test/setupFiles/snapshot-serializer-ansi.ts'],
};

// Tiers that run real subprocesses or call Github run their test files one at a time
export const sequentialTestConfig: TestConfig = {
  ...baseTestConfig,
  retry: 1,
  pool: 'forks',
  maxWorkers: 1,
};

// Tiers that call Github: check the token and the rate limit once before the run
export const githubTestConfig: TestConfig = {
  ...sequentialTestConfig,
  globalSetup: ['./src/test/setupFiles/github-preflight.ts'],

  // No retries. Most suites fetch their data in `beforeAll`, which a retry does not run again, so a retry only
  // repeats the failure. Retrying a rate limited run also spends more of the rate limit.
  // Transient Github errors (5xx, 429) are already retried by the API clients.
  retry: 0,
};
