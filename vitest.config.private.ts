import { defineConfig } from 'vitest/config';
import { sequentialTestConfig } from './vitest.config.base.js';

export default defineConfig({
  test: {
    ...sequentialTestConfig,
    // "private" tests require a GITHUB_TOKEN, so they only run on CI for non-fork branches
    include: ['src/**/*.private.test.ts'],
    exclude: [],
    retry: process.env.CI ? 2 : 1,
    testTimeout: 15_000,
    hookTimeout: 15_000,
    isolate: false,
  },
});
