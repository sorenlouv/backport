import fs, { access } from 'node:fs/promises';
import path from 'node:path';
import type { Commit } from '../../entrypoint.api.js';
import type { ValidConfigOptions } from '../../options/options.js';
import {
  createAndCommitFile,
  createAndStageFile,
  getMostRecentCommitMessage,
  gitInit,
} from '../../test/helpers/git-helpers.js';
import { getSandboxPath, resetSandbox } from '../../test/helpers/sandbox.js';
import * as childProcess from '../child-process-promisified.js';
import { getShortSha } from '../github/commit-formatters.js';
import {
  cherrypick,
  cloneRepo,
  commitChanges,
  deleteRemote,
  getGitProjectRootPath,
  getIsCommitInBranch,
  getLocalConfigFileCommitDate,
  getLocalSourceRepoPath,
  isLocalConfigFileUntracked,
} from './index.js';

const commitAuthor = { name: 'Soren L', email: 'soren@mail.dk' };

// Runs real git commands against local repositories. No network access or credentials needed.
describe('git (local repositories)', () => {
  describe('getIsCommitInBranch', () => {
    let firstSha: string;
    let secondSha: string;
    const cwd = getSandboxPath({
      filename: import.meta.filename,
      specname: 'getIsCommitInBranch',
    });

    beforeEach(async () => {
      await resetSandbox(cwd);

      // create and commit first file
      await gitInit(cwd);
      firstSha = await createAndCommitFile({
        filename: 'foo.md',
        content: 'My first file',
        cwd,
      });

      // create 7.x branch (but stay on `main` branch)
      await childProcess.spawnPromise('git', ['branch', '7.x'], cwd);

      // create and commit second file
      secondSha = await createAndCommitFile({
        filename: 'bar.md',
        content: 'My second file',
        cwd,
      });

      // checkout 7.x
      await childProcess.spawnPromise('git', ['checkout', '7.x'], cwd);
    });

    it('should contain the first commit', async () => {
      const isFirstCommitInBranch = await getIsCommitInBranch(
        { workdir: cwd } as ValidConfigOptions,
        firstSha,
      );

      expect(isFirstCommitInBranch).toEqual(true);
    });

    it('should not contain the second commit', async () => {
      const isSecondCommitInBranch = await getIsCommitInBranch(
        { workdir: cwd } as ValidConfigOptions,
        secondSha,
      );

      expect(isSecondCommitInBranch).toEqual(false);
    });

    it('should not contain a random commit', async () => {
      const isSecondCommitInBranch = await getIsCommitInBranch(
        { workdir: cwd } as ValidConfigOptions,
        'abcdefg',
      );

      expect(isSecondCommitInBranch).toEqual(false);
    });
  });

  describe('deleteRemote', () => {
    const cwd = getSandboxPath({
      filename: import.meta.filename,
      specname: 'deleteRemote',
    });

    it('should handle when deleting a remote that does not exist', async () => {
      const options = {
        repoName: 'kibana',
        repoOwner: 'elastic',
        workdir: cwd,
      } as ValidConfigOptions;

      await resetSandbox(cwd);
      await gitInit(cwd);
      const res = await deleteRemote(options, 'my-remote-foo');

      expect(res).toBe(undefined);
    });
  });

  describe('cherrypick', () => {
    let firstSha: string;
    let secondSha: string;
    let fourthSha: string;
    let cwd: string;
    const sandboxPath = getSandboxPath({
      filename: import.meta.filename,
      specname: 'cherrypick',
    });

    beforeEach(async () => {
      await resetSandbox(sandboxPath);
      cwd = sandboxPath;

      // create and commit first file
      await gitInit(cwd);
      firstSha = await createAndCommitFile({
        filename: 'foo.md',
        content: 'Creating first file',
        cwd,
      });

      // create 7.x branch (but stay on `main` branch)
      await childProcess.spawnPromise('git', ['branch', '7.x'], cwd);

      // create and commit second file
      secondSha = await createAndCommitFile({
        filename: 'bar.md',
        content: 'Creating second file\nHello',
        cwd,
      });

      // edit first file
      await createAndCommitFile({
        filename: 'foo.md',
        content: 'Changing first file',
        cwd,
      });

      // edit first file
      fourthSha = await createAndCommitFile({
        filename: 'foo.md',
        content: 'Some more changes to the first file',
        cwd,
      });

      // checkout 7.x
      await childProcess.spawnPromise('git', ['checkout', '7.x'], cwd);
    });

    it('should not cherrypick commit that already exists', async () => {
      const shortSha = getShortSha(firstSha);
      await expect(() =>
        cherrypick({
          options: { workdir: cwd } as ValidConfigOptions,
          sha: firstSha,
          commitAuthor: { name: 'Soren L', email: 'soren@mail.dk' },
        }),
      ).rejects.toThrow(
        `Cherrypick failed because the selected commit (${shortSha}) is empty. Did you already backport this commit?`,
      );
    });

    it('should cherrypick commit cleanly', async () => {
      const res = await cherrypick({
        options: {
          cherryPickRef: false,
          workdir: cwd,
        } as ValidConfigOptions,
        sha: secondSha,
        commitAuthor,
      });
      expect(res).toEqual({
        conflictingFiles: [],
        needsResolving: false,
        unstagedFiles: [],
      });

      const message = await getMostRecentCommitMessage(cwd);
      expect(message).toEqual(`Update bar.md`);
    });

    it('should cherrypick commit cleanly and append "(cherry picked from commit...)"', async () => {
      const res = await cherrypick({
        options: {
          cherryPickRef: true,
          workdir: cwd,
        } as ValidConfigOptions,
        sha: secondSha,
        commitAuthor,
      });
      expect(res).toEqual({
        conflictingFiles: [],
        needsResolving: false,
        unstagedFiles: [],
      });

      const message = await getMostRecentCommitMessage(cwd);

      expect(message).toEqual(
        `Update bar.md\n\n(cherry picked from commit ${secondSha})`,
      );
    });

    it('should cherrypick commit with conflicts', async () => {
      const res = await cherrypick({
        options: { workdir: cwd } as ValidConfigOptions,
        sha: fourthSha,
        commitAuthor,
      });

      expect(res).toEqual({
        needsResolving: true,
        conflictingFiles: [
          { absolute: `${sandboxPath}/foo.md`, relative: 'foo.md' },
        ],
        unstagedFiles: [`${sandboxPath}/foo.md`],
      });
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

    it('should return without error if user already committed manually (and there therefore is nothing to commit)', async () => {
      const options = { workdir: cwd } as ValidConfigOptions;
      const commit = { sourceCommit: { message: 'my message' } } as Commit;
      await gitInit(cwd);
      await createAndCommitFile({
        content: 'foo',
        filename: 'my-file-1.txt',
        cwd,
      });

      await commitChanges({ commit, commitAuthor, options });

      const message = await getMostRecentCommitMessage(cwd);
      expect(message).toBe('Update my-file-1.txt');
    });

    it('should return without error if user aborts the cherrypick process', async () => {
      const options = { workdir: cwd } as ValidConfigOptions;
      const commit = {
        sourceCommit: { message: 'my fallback commit message' },
      } as Commit;

      await gitInit(cwd);
      await createAndStageFile({
        content: 'foo',
        filename: 'my-file-2.txt',
        cwd,
      });

      await commitChanges({ commit, commitAuthor, options });

      const message = await getMostRecentCommitMessage(cwd);
      expect(message).toBe('my fallback commit message');
    });
  });

  describe('cloneRepo', () => {
    const sandboxPath = getSandboxPath({
      filename: import.meta.filename,
      specname: 'cloneRepo',
    });

    const sourceRepo = `${sandboxPath}/source-repo`;
    const backportRepo = `${sandboxPath}/backport-repo`;

    beforeEach(async () => {
      await resetSandbox(sandboxPath);
    });

    it('clones the repo', async () => {
      await fs.mkdir(sourceRepo, { recursive: true });
      await gitInit(sourceRepo);
      await childProcess.spawnPromise(
        'git',
        ['remote', 'add', 'origin', 'git@github.com:elastic/kibana.git'],
        sourceRepo,
      );

      await createAndCommitFile({
        filename: 'my-file.txt',
        content: 'Hello!',
        cwd: sourceRepo,
      });

      // file should not exist before clone
      await expect(() =>
        access(`${backportRepo}/my-file.txt`),
      ).rejects.toThrow();

      await cloneRepo(
        {
          sourcePath: sourceRepo,
          targetPath: backportRepo,
          remoteName: 'origin',
        },
        () => null,
      );

      // file should exist after clone
      await expect(
        access(`${backportRepo}/my-file.txt`),
      ).resolves.toBeUndefined();
    });

    it('fails to clone repo because sourcePath is incorrect', async () => {
      await expect(() =>
        cloneRepo(
          {
            sourcePath: `${sandboxPath}/source-repo-incorrect`,
            targetPath: backportRepo,
            remoteName: 'origin',
          },
          () => null,
        ),
      ).rejects.toThrow('Git clone failed with exit code: 128');
    });
  });

  describe('getLocalConfigFileCommitDate', () => {
    let cwd: string;

    beforeEach(async () => {
      cwd = getSandboxPath({
        filename: import.meta.filename,
        specname: 'getLocalConfigFileCommitDate',
      });
      await resetSandbox(cwd);
      await gitInit(cwd);
    });

    it('get the commit date for project config', async () => {
      const timeBefore = Math.floor(Date.now() / 1000) * 1000; // round to nearest second
      await createAndCommitFile({
        filename: '.backportrc.json',
        content: 'foo',
        cwd,
      });
      const timeAfter = Math.ceil(Date.now() / 1000) * 1000; // round to nearest second
      const commitedDate = await getLocalConfigFileCommitDate({ cwd });

      expect(commitedDate).toBeGreaterThanOrEqual(timeBefore);
      expect(commitedDate).toBeLessThanOrEqual(timeAfter);
    });
  });

  describe('isLocalConfigFileUntracked', () => {
    let cwd: string;

    beforeEach(async () => {
      cwd = getSandboxPath({
        filename: import.meta.filename,
        specname: 'isLocalConfigFileUntracked',
      });
      await resetSandbox(cwd);
      await gitInit(cwd);
    });

    it('is not untracked when committed', async () => {
      await createAndCommitFile({
        filename: '.backportrc.json',
        content: 'foo',
        cwd,
      });
      const isUntracked = await isLocalConfigFileUntracked({ cwd });
      expect(isUntracked).toBe(false);
    });

    it('is not untracked when staged', async () => {
      await createAndStageFile({
        filename: '.backportrc.json',
        content: 'foo',
        cwd,
      });
      const isUntracked = await isLocalConfigFileUntracked({ cwd });
      expect(isUntracked).toBe(false);
    });

    it('is untracked when neither staged nor committed', async () => {
      await fs.writeFile(path.join(cwd, '.backportrc.json'), 'foo');
      const isUntracked = await isLocalConfigFileUntracked({ cwd });
      expect(isUntracked).toBe(true);
    });
  });

  describe('getLocalSourceRepoPath', () => {
    let cwd: string;

    beforeEach(async () => {
      cwd = getSandboxPath({
        filename: import.meta.filename,
        specname: 'getLocalSourceRepoPath',
      });
      await resetSandbox(cwd);
      await gitInit(cwd);
      await childProcess.spawnPromise(
        'git',
        ['remote', 'add', 'sorenlouv', 'git@github.com:sorenlouv/kibana.git'],
        cwd,
      );
      await childProcess.spawnPromise(
        'git',
        ['remote', 'add', 'elastic', 'git@github.com:elastic/kibana.git'],
        cwd,
      );
    });

    it('returns local source repo, when one remote matches', async () => {
      const options = {
        repoName: 'kibana',
        repoOwner: 'elastic',
        cwd,
        githubApiBaseUrlV4: 'http://localhost/graphql', // required to mock the response
      } as ValidConfigOptions;

      expect(await getLocalSourceRepoPath(options)).toBe(cwd);
    });

    it('returns undefined when no remotes match', async () => {
      const options = {
        repoName: 'kibana',
        repoOwner: 'not-a-match',
        cwd,
        githubApiBaseUrlV4: 'http://localhost/graphql', // required to mock the response
      } as ValidConfigOptions;

      expect(await getLocalSourceRepoPath(options)).toBe(undefined);
    });
  });

  describe('getGitProjectRootPath', () => {
    let sandboxPath: string;
    let subdirectory: string;

    beforeEach(async () => {
      sandboxPath = getSandboxPath({
        filename: import.meta.filename,
        specname: 'getGitProjectRootPath',
      });
      subdirectory = `${sandboxPath}/foo-dir`;
      await resetSandbox(sandboxPath);
      await gitInit(sandboxPath);
      await fs.mkdir(subdirectory, { recursive: true });
    });

    it('returns the root dir', async () => {
      const rootPath = await getGitProjectRootPath(subdirectory);
      expect(rootPath).toBe(sandboxPath);
      expect(rootPath).not.toBe(subdirectory);
    });
  });
});
