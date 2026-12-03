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
