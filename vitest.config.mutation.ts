import { defineConfig } from 'vitest/config';
import { githubTestConfig } from './vitest.config.base.js';

export default defineConfig({
  test: {
    ...githubTestConfig,
    // only include "mutation" tests that cannot run in parallel because they mutate shared state
    include: ['src/**/*.mutation.test.ts'],
    exclude: [],
    isolate: false,
  },
});
