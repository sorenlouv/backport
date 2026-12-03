import fs from 'node:fs/promises';
import path from 'node:path';
import { spawnPromise } from '../../lib/child-process-promisified.js';
import { exec } from './child-process-helper.js';

// Helpers for tests that run real git commands in a sandbox directory

export async function createAndCommitFile({
  filename,
  content,
  cwd,
}: {
  filename: string;
  content: string;
  cwd: string;
}) {
  await createAndStageFile({ filename, content, cwd });
  await spawnPromise('git', ['commit', `--message=Update ${filename}`], cwd);

  return getCurrentSha(cwd);
}

export async function createAndStageFile({
  filename,
  content,
  cwd,
}: {
  filename: string;
  content: string;
  cwd: string;
}) {
  try {
    await fs.writeFile(path.join(cwd, filename), content);
    await spawnPromise('git', ['add', filename], cwd);
  } catch (error) {
    console.log('"createAndStageFile" threw an error', {
      filename,
      content,
      cwd,
    });
    throw error;
  }
}

export async function getCurrentSha(cwd: string) {
  const { stdout } = await spawnPromise('git', ['rev-parse', 'HEAD'], cwd);
  return stdout.trim();
}

export async function getCurrentBranchName(cwd: string) {
  const { stdout } = await exec('git rev-parse --abbrev-ref HEAD', { cwd });
  return stdout.toString().trim();
}

export async function getMostRecentCommitMessage(cwd: string) {
  try {
    const { stdout } = await spawnPromise(
      'git',
      ['--no-pager', 'log', '-1', '--pretty=%B'],
      cwd,
    );
    return stdout.trim();
  } catch (error) {
    console.log('"getMostRecentCommitMessage" threw an error', cwd);
    throw error;
  }
}

export async function gitClone(repoUrl: string, cwd: string) {
  try {
    return await spawnPromise('git', ['clone', repoUrl, './'], cwd);
  } catch (error) {
    console.log('Git clone failed');
    throw error;
  }
}

export async function gitInit(cwd: string) {
  try {
    await spawnPromise('git', ['init'], cwd);
  } catch (error) {
    console.log('Git init failed');
    throw error;
  }
}
