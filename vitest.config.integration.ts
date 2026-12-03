import { defineConfig } from 'vitest/config';
import { sequentialTestConfig } from './vitest.config.base.js';

export default defineConfig({
  test: {
    ...sequentialTestConfig,
    // "integration" tests run real subprocesses (git, npm) but need neither network access nor credentials
    include: ['src/**/*.integration.test.ts'],
  },
});
