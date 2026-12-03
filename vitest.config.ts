import { defineConfig } from 'vitest/config';
import { githubTestConfig } from './vitest.config.base.js';

export default defineConfig({
  test: {
    ...githubTestConfig,
    // all tiers: unit, integration, private and mutation
    include: ['src/**/*.test.ts'],
    exclude: [],
  },
});
