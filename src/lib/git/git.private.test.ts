import fs from 'node:fs/promises';
import path from 'node:path';
import { createCommit, createOptions } from '../../test/factories.js';
import { exec } from '../../test/helpers/child-process-helper.js';
import { getDevGithubToken } from '../../test/helpers/get-dev-github-token.js';
import {
  getCurrentBranchName,
  getMostRecentCommitMessage,
  gitClone,
} from '../../test/helpers/git-helpers.js';
import { getSandboxPath, resetSandbox } from '../../test/helpers/sandbox.js';
import * as childProcess from '../child-process-promisified.js';
import {
  cloneRepo,
  commitChanges,
  createBackportBranch,
  getIsMergeCommit,
  getShasInMergeCommit,
  isLocalConfigFileModified,
  pushBackportBranch,
} from './index.js';

const commitAuthor = { name: 'Soren L', email: 'soren@mail.dk' };
const githubToken = getDevGithubToken();

// Runs git commands against repositories on Github. See `git.integration.test.ts` for the tests that only need local repositories.
describe('git.private', () => {
  describe('createBackportBranch', () => {
    const cwd = getSandboxPath({
      filename: import.meta.filename,
      specname: 'createBackportBranch',
    });

    beforeEach(async () => {
      await resetSandbox(cwd);
      await gitClone(
        'https://github.com/backport-org/repo-with-conflicts.git',
        cwd,
      );
    });

    it('creates the backport branch when `targetBranch` exists', async () => {
      await createBackportBranch({
        options: createOptions({
          interactive: false,
          repoOwner: 'origin',
          workdir: cwd,
        }),
        sourceBranch: 'main',
        targetBranch: '7.x',
        backportBranch: 'my-backport-branch',
      });

      expect(await getCurrentBranchName(cwd)).toEqual('my-backport-branch');
    });

    it('throws a handled error when `targetBranch` does not exist', async () => {
      await expect(async () => {
        await createBackportBranch({
          options: createOptions({
            interactive: false,
            repoOwner: 'origin',
            workdir: cwd,
          }),
          sourceBranch: 'main',
          targetBranch: 'foo',
          backportBranch: 'my-backport-branch',
        });
      }).rejects.toThrow('The branch "foo" is invalid or doesn\'t exist');
    });
  });

  describe('pushBackportBranch', () => {
    const cwd = getSandboxPath({
      filename: import.meta.filename,
      specname: 'pushBackportBranch',
    });

    beforeEach(async () => {
      await resetSandbox(cwd);
      await gitClone(
        'https://github.com/backport-org/repo-with-conflicts.git',
        cwd,
      );
      await createBackportBranch({
        options: createOptions({
          interactive: false,
          repoOwner: 'origin',
          workdir: cwd,
        }),
        sourceBranch: 'main',
        targetBranch: '7.x',
        backportBranch: 'my-backport-branch',
      });
      await exec(
        `git remote add sorenlouv https://x-access-token:${githubToken}@github.com/sorenlouv/repo-with-conflicts.git`,
        { cwd },
      );
    });

    it('throws error when repo does not exist', async () => {
      await expect(async () => {
        await pushBackportBranch({
          options: createOptions({
            fork: false,
            interactive: false,
            repoOwner: 'sorenlouv',
            repoName: 'repo-with-conflicts',
            workdir: cwd,
          }),
          backportBranch: 'my-backport-branch',
        });
      }).rejects.toThrowErrorMatchingInlineSnapshot(`
        [BackportError: Error pushing to https://github.com/sorenlouv/repo-with-conflicts. Repository does not exist. Either fork the repository (https://github.com/sorenlouv/repo-with-conflicts) or disable fork mode via "--no-fork".
        Read more about fork mode in the docs: https://github.com/sorenlouv/backport/blob/main/docs/configuration.md#fork]
      `);
    });
  });

  describe('commitChanges', () => {
    const cwd = getSandboxPath({
      filename: import.meta.filename,
      specname: 'commitChanges',
    });

    beforeEach(async () => {
      await resetSandbox(cwd);
    });

    it('should commit cherypicked changes after conflicts have been resolved', async () => {
      const options = createOptions({ noVerify: false, workdir: cwd });
      const commit = createCommit({
        sourceCommit: { message: 'my fallback commit message' },
      });

      await gitClone(
        'https://github.com/backport-org/repo-with-conflicts.git',
        cwd,
      );

      await exec('git checkout 7.x', { cwd });

      // cherry-pick file
      try {
        await childProcess.spawnPromise(
          'git',
          ['cherry-pick', '3a0934d1f646e4a50571cb4b137ad2b08d2e7b18'],
          cwd,
        );
      } catch {
        // swallow
      }

      // disregard conflicts and stage all files
      await exec('git add -A', { cwd });

      await commitChanges({ commit, commitAuthor, options });

      const message = await getMostRecentCommitMessage(cwd);
      expect(message).toMatchInlineSnapshot(`
        "Add 🇩🇰 (#12)

        # Conflicts:
        #	la-liga.md"
      `);
    });
  });

  describe('cloneRepo', () => {
    const sandboxPath = getSandboxPath({
      filename: import.meta.filename,
      specname: 'cloneRepo',
    });

    const backportRepo = `${sandboxPath}/backport-repo`;

    beforeEach(async () => {
      await resetSandbox(sandboxPath);
    });

    it('clones a remote repo and continously updates the progress', async () => {
      const onProgressSpy = vi.fn();
      await cloneRepo(
        {
          sourcePath: 'https://github.com/backport-org/backport-e2e.git',
          targetPath: backportRepo,
          remoteName: 'origin',
        },
        onProgressSpy,
      );

      expect(onProgressSpy).toHaveBeenCalledWith(expect.any(Number));
    });
  });

  describe('isLocalConfigFileModified', () => {
    let cwd: string;

    beforeEach(async () => {
      cwd = getSandboxPath({
        filename: import.meta.filename,
        specname: 'isLocalConfigFileModified',
      });
      await resetSandbox(cwd);
      await gitClone(
        'https://github.com/backport-org/repo-with-project-config.git',
        cwd,
      );
    });

    it('returns false when file is unchanged', async () => {
      const isModified = await isLocalConfigFileModified({ cwd });
      expect(isModified).toBe(false);
    });

    it('returns true when file is changed', async () => {
      await fs.writeFile(path.join(cwd, '.backportrc.json'), 'foo');
      const isModified = await isLocalConfigFileModified({ cwd });
      expect(isModified).toBe(true);
    });
  });

  describe('when cloning "backport-org/different-merge-strategies"', () => {
    const MERGE_COMMIT_HASH_1 = 'bdc5a17f81e5f32129e27b05c742e055c650bc54';
    const MERGE_COMMIT_HASH_2 = '0db7f1ac1233461563d8708511d1c14adbab46da';
    const SQUASH_COMMIT_HASH = '74a76fa64b34e3ffe8f2a3f73840e1b42fd07299';
    const REBASE_COMMIT_HASH = '9059ae0ca31caa2eebc035f2542842d6c2fde83b';

    let cwd: string;
    beforeAll(async () => {
      cwd = getSandboxPath({
        filename: import.meta.filename,
        specname: 'different-merge-strategies',
      });
      await resetSandbox(cwd);

      await gitClone(
        'https://github.com/backport-org/different-merge-strategies.git',
        cwd,
      );
    });

    describe('getIsMergeCommit', () => {
      it('returns true for first merge commit', async () => {
        const res = await getIsMergeCommit(
          createOptions({ workdir: cwd }),
          MERGE_COMMIT_HASH_1,
        );

        expect(res).toBe(true);
      });

      it('returns true for second merge commit', async () => {
        const res = await getIsMergeCommit(
          createOptions({ workdir: cwd }),
          MERGE_COMMIT_HASH_2,
        );

        expect(res).toBe(true);
      });

      it('returns false for rebased commits', async () => {
        const res = await getIsMergeCommit(
          createOptions({ workdir: cwd }),
          REBASE_COMMIT_HASH,
        );

        expect(res).toBe(false);
      });

      it('returns false for squashed commits', async () => {
        const res = await getIsMergeCommit(
          createOptions({ workdir: cwd }),
          SQUASH_COMMIT_HASH,
        );

        expect(res).toBe(false);
      });
    });

    describe('getShasInMergeCommit', () => {
      it('returns a list of commit hashes - excluding the merge hash itself', async () => {
        const shas = await getShasInMergeCommit(
          createOptions({ workdir: cwd }),
          MERGE_COMMIT_HASH_1,
        );

        expect(shas).not.toContain(MERGE_COMMIT_HASH_1);

        expect(shas).toEqual([
          'f9a760e0d9eb3ebcc64f8cb75ce885714b836496',
          '7b92e29e88266004485ce0fae0260605b01df887',
          'a1facf8c006fb815d6a6ecd1b2907e6e64f29576',
          'b8d4bcfb0fd875be4ab0230f6db40ddf72f45378',
          '6f224054db5f7772b04f23f17659070216bae84c',
          '7fed54cbd1ba9cb973462670ff82ac80bf8a79f8',
          '78c24d0058859e7d511d10ce91ebf279c7b58ac2',
          '709ccf707d443dd8c001b3c3ae40fdf037bb43f5',
        ]);
      });

      it('returns empty for squash commits', async () => {
        const shas = await getShasInMergeCommit(
          createOptions({ workdir: cwd }),
          SQUASH_COMMIT_HASH,
        );

        expect(shas).toEqual([]);
      });
    });
  });
});
