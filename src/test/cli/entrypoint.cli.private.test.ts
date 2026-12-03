import { exec } from '../helpers/child-process-helper.js';
import { getDevGithubToken } from '../helpers/get-dev-github-token.js';
import { getSandboxPath, resetSandbox } from '../helpers/sandbox.js';
import { runBackportViaCli } from './run-backport-via-cli.js';

vi.setConfig({ testTimeout: 15_000 });
const githubToken = getDevGithubToken();

describe('entrypoint cli', () => {
  it('lists commits based on .git/config when `repoOwner`/`repoName` is missing', async () => {
    const sandboxPath = getSandboxPath({ filename: import.meta.filename });
    await resetSandbox(sandboxPath);
    await exec(`git init`, { cwd: sandboxPath });
    await exec(
      `git remote add origin git@github.com:backport-org/backport-e2e.git`,
      { cwd: sandboxPath },
    );

    const { output } = await runBackportViaCli(
      [`--github-token=${githubToken}`],
      {
        cwd: sandboxPath,
        waitForString: 'Select commit',
      },
    );

    expect(output).toMatchInlineSnapshot(`
      "repo: backport-org/backport-e2e | sourceBranch: master | author: sorenlouv

      ? Select commit
      ❯ 1. Add sheep emoji (#9) 7.8
        2. Change Ulysses to Gretha (conflict) (#8) 7.x
        3. Add 🍏 emoji (#5) 7.8, 7.x
        4. Add family emoji (#2) 7.x
        5. Add \`backport\` dep
        6. Merge pull request #1 from backport-org/add-heart-emoji
        7. Add ❤️ emoji
        8. Update .backportrc.json
        9. Bump to 8.0.0
        10.Add package.json

      ↑↓ navigate • ⏎ select"
    `);
  });

  it(`lists commits from master`, async () => {
    const { output } = await runBackportViaCli(
      [
        '--branch=7.x',
        '--repo=backport-org/backport-e2e',
        '--author=sorenlouv',
        `--github-token=${githubToken}`,
        '--max-count=20',
      ],
      { waitForString: 'Select commit' },
    );

    expect(output).toMatchInlineSnapshot(`
      "repo: backport-org/backport-e2e | sourceBranch: master | author: sorenlouv | maxCount: 20

      ? Select commit
      ❯ 1. Add sheep emoji (#9) 7.8
        2. Change Ulysses to Gretha (conflict) (#8) 7.x
        3. Add 🍏 emoji (#5) 7.8, 7.x
        4. Add family emoji (#2) 7.x
        5. Add \`backport\` dep
        6. Merge pull request #1 from backport-org/add-heart-emoji
        7. Add ❤️ emoji
        8. Update .backportrc.json
        9. Bump to 8.0.0
        10.Add package.json
        11.Update .backportrc.json
        12.Create .backportrc.json
        13.Add Odyssey by Homer
        14.Add "Romeo and Julie" by Shakespeare

      ↑↓ navigate • ⏎ select"
    `);
  });

  it(`lists commits from 7.x`, async () => {
    const { output } = await runBackportViaCli(
      [
        '--branch=7.x',
        '--repo=backport-org/backport-e2e',
        '--author=sorenlouv',
        `--github-token=${githubToken}`,
        '--max-count=6',
        '--source-branch=7.x',
      ],
      { waitForString: 'Select commit' },
    );

    expect(output).toMatchInlineSnapshot(`
      "repo: backport-org/backport-e2e | sourceBranch: 7.x | author: sorenlouv | maxCount: 6

      ? Select commit
      ❯ 1. Add 🍏 emoji (#5) (#6)
        2. Change Ulysses to Carol
        3. Add family emoji (#2) (#4)
        4. Update .backportrc.json
        5. Branch off: 7.9.0 (7.x)
        6. Bump to 8.0.0

      ↑↓ navigate • ⏎ select"
    `);
  });
});
