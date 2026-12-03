/* eslint-disable unicorn/no-top-level-assignment-in-function -- the token is module-level state, set once the options are resolved */
// The access token must never end up in log files, console output or comments posted to Github.
// It is kept in module state because it is only known after the options have been resolved,
// while redaction is needed everywhere (including the logger, which is created before that).
let _githubToken: string | undefined;

export function setGithubToken(githubToken: string | undefined) {
  _githubToken = githubToken;
}

export function redactGithubToken(str: string) {
  // `redactGithubToken` might be called before github token is set
  if (_githubToken) {
    return str.replaceAll(_githubToken, '<REDACTED>');
  }

  return str;
}

// replacer for `JSON.stringify`
export function githubTokenReplacer(key: string, value: unknown) {
  return typeof value === 'string' ? redactGithubToken(value) : value;
}
