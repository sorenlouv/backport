import { defineConfig } from 'vitest/config';
import { sequentialTestConfig } from './vitest.config.base.js';

export default defineConfig({
  test: {
    ...sequentialTestConfig,
    // all tiers: unit, integration, private and mutation
    include: ['src/**/*.test.ts'],
    exclude: [],
  },
});
