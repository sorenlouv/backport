import { exec } from '../helpers/child-process-helper.js';
import { getDevGithubToken } from '../helpers/get-dev-github-token.js';
import { getAuthenticatedUser } from '../helpers/github-user.js';
import { getSandboxPath, resetSandbox } from '../helpers/sandbox.js';
import { runBackportViaCli } from './run-backport-via-cli.js';

const githubToken = getDevGithubToken();

const COMMIT_BY_JOHN_DOE_SHA = 'c3f837226bea3c7a50f2ba16d807fbe846ed3453';

describe('commit author', () => {
  let sourceRepo: string;
  let backportRepo: string;
  beforeEach(async () => {
    const sandboxPath = getSandboxPath({ filename: import.meta.filename });
    await resetSandbox(sandboxPath);
    sourceRepo = `${sandboxPath}/sourceRepo`;
    backportRepo = `${sandboxPath}/backportRepo`;

    await exec(
      `git clone https://github.com/backport-org/repo-with-different-commits-authors.git ${sourceRepo}`,
      { cwd: sandboxPath },
    );

    // set dummy git author. This should not have any effect and should never be used
    await exec(`git config user.name "Peter Kanin"`, { cwd: sourceRepo });
    await exec(`git config user.email "kanin@zoo.dk"`, { cwd: sourceRepo });
  });

  describe('when nothing is specified (default)', () => {
    it('uses commit author from source commit', async () => {
      const { output } = await runBackportViaCli(
        [
          `--github-token=${githubToken}`,
          `--dir=${backportRepo}`,
          '--branch=production',
          `--sha=${COMMIT_BY_JOHN_DOE_SHA}`,
          '--dry-run',
        ],
        { cwd: sourceRepo, showOra: true },
      );
      expect(output).toContain('View pull request: this-is-a-dry-run');

      const { authorEmail, authorName } = await getCommitAuthor({
        cwd: backportRepo,
      });

      expect(authorName).toEqual('John Doe');
      expect(authorEmail).toEqual('john.doe@backport-testing.dk');
    });
  });

  describe('when setting author via `--gitAuthor*` cli options', () => {
    it('respects the settings', async () => {
      const { output } = await runBackportViaCli(
        [
          `--github-token=${githubToken}`,
          `--dir=${backportRepo}`,
          '--branch=production',
          `--sha=${COMMIT_BY_JOHN_DOE_SHA}`,
          '--dry-run',
          '--gitAuthorName="Donald Duck"',
          '--gitAuthorEmail=duck@disney.com',
        ],
        { cwd: sourceRepo, showOra: true },
      );
      expect(output).toContain('View pull request: this-is-a-dry-run');

      const { authorEmail, authorName } = await getCommitAuthor({
        cwd: backportRepo,
      });

      expect(authorName).toEqual('Donald Duck');
      expect(authorEmail).toEqual('duck@disney.com');
    });
  });

  describe('when using `--resetAuthor` option', () => {
    it('sets the current user as author of commit', async () => {
      const { output } = await runBackportViaCli(
        [
          `--github-token=${githubToken}`,
          `--dir=${backportRepo}`,
          '--branch=production',
          `--sha=${COMMIT_BY_JOHN_DOE_SHA}`,
          '--dry-run',
          '--reset-author',
        ],
        { cwd: sourceRepo, showOra: true },
      );
      expect(output).toContain('View pull request: this-is-a-dry-run');

      const { authorEmail, authorName } = await getCommitAuthor({
        cwd: backportRepo,
      });

      const username = getAuthenticatedUser();
      expect(authorName).toEqual(username);
      expect(authorEmail).toEqual(`${username}@users.noreply.github.com`);
    });
  });
});

async function getCommitAuthor({ cwd }: { cwd: string }) {
  const { stdout: authorName } = await exec(
    'git --no-pager log -1 --format=format:"%cn"',
    { cwd },
  );

  const { stdout: authorEmail } = await exec(
    'git --no-pager log -1 --format=format:"%ce"',
    { cwd },
  );

  return { authorName, authorEmail };
}
