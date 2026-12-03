import { defineConfig } from 'vitest/config';
import { baseTestConfig } from './vitest.config.base.js';

export default defineConfig({
  test: {
    ...baseTestConfig,
    // "unit" tests are offline: HTTP requests and subprocesses are mocked
    include: ['src/**/*.unit.test.ts'],
  },
});
