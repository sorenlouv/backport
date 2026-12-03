import path from 'node:path';
import { defineConfig } from 'vitest/config';
import { githubTestConfig } from './vitest.config.base.js';

export default defineConfig({
  test: {
    ...githubTestConfig,
    // "private" tests require a GITHUB_TOKEN, so they only run on CI for non-fork branches
    include: ['src/**/*.private.test.ts'],
    exclude: [],
    testTimeout: 15_000,
    hookTimeout: 15_000,
    isolate: false,
    env: {
      // The private tier is read-only: a `pre-push` hook rejects every `git push`, including those of backport
      // subprocesses. Config passed this way takes precedence over the repository's and the user's.
      GIT_CONFIG_COUNT: '1',
      GIT_CONFIG_KEY_0: 'core.hooksPath',
      GIT_CONFIG_VALUE_0: path.resolve(
        'src/test/setupFiles/read-only-git-hooks',
      ),
    },
  },
});
