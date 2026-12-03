import { inject } from 'vitest';

declare module 'vitest' {
  export interface ProvidedContext {
    githubViewerLogin: string;
  }
}

/**
 * The user that authored the commits and pull requests in the fixture repos under `backport-org`.
 * Backport filters commits by the authenticated user by default, so tests that list commits pass this as `--author`.
 */
export const FIXTURE_AUTHOR = 'sorenlouv';

/**
 * The user the GITHUB_TOKEN belongs to, resolved once by `setupFiles/github-preflight.ts`.
 * Tests must not assume it is `FIXTURE_AUTHOR`: CI may run with a token from a different account.
 */
export function getAuthenticatedUser(): string {
  return inject('githubViewerLogin');
}
