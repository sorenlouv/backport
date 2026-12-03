import {
  githubTokenReplacer,
  redactGithubToken,
  setGithubToken,
} from './redact-github-token.js';

describe('redactGithubToken', () => {
  afterEach(() => {
    setGithubToken(undefined);
  });

  it('returns the string unchanged when no token is set', () => {
    expect(redactGithubToken('token is ghp_abcdefg')).toBe(
      'token is ghp_abcdefg',
    );
  });

  it('redacts every occurrence of the token', () => {
    setGithubToken('ghp_abcdefg');
    expect(
      redactGithubToken(
        'https://x-access-token:ghp_abcdefg@github.com (ghp_abcdefg)',
      ),
    ).toBe('https://x-access-token:<REDACTED>@github.com (<REDACTED>)');
  });

  it('redacts string values when used as a JSON replacer', () => {
    setGithubToken('ghp_abcdefg');
    expect(
      JSON.stringify(
        { message: 'failed with ghp_abcdefg', meta: { count: 1 } },
        githubTokenReplacer,
      ),
    ).toBe('{"message":"failed with <REDACTED>","meta":{"count":1}}');
  });
});
