import path from 'node:path';
import { uniq } from 'lodash-es';
import type { ValidConfigOptions } from '../../options/options.js';
import { filterNil } from '../../utils/filter-empty.js';
import { SpawnError, spawnPromise } from '../child-process-promisified.js';
import { getRepoPath } from '../env.js';
import { logger } from '../logger.js';

export function getRemoteUrl(
  { repoName, githubToken, gitHostname = 'github.com' }: ValidConfigOptions,
  repoOwner: string,
) {
  return `https://x-access-token:${githubToken}@${gitHostname}/${repoOwner}/${repoName}.git`;
}

export async function deleteRemote(
  options: ValidConfigOptions,
  remoteName: string,
) {
  try {
    const cwd = getRepoPath(options);
    await spawnPromise('git', ['remote', 'rm', remoteName], cwd);
  } catch (error) {
    const isSpawnError = error instanceof SpawnError;

    // Swallow the "remote does not exist" failure.
    // Since git 2.30.0, this failure is indicated by the specific exit code 2.
    // In earlier versions, the exit code is 128 and only the error message can
    // tell the problems apart.
    if (
      isSpawnError &&
      (error.context.code == 2 ||
        (error.context.code == 128 &&
          error.context.stderr.includes('No such remote')))
    ) {
      return;
    }

    // re-throw
    throw error;
  }
}

export async function addRemote(
  options: ValidConfigOptions,
  remoteName: string,
) {
  try {
    const cwd = getRepoPath(options);
    await spawnPromise(
      'git',
      ['remote', 'add', remoteName, getRemoteUrl(options, remoteName)],
      cwd,
    );
  } catch (error) {
    logger.debug(`Could not add remote "${remoteName}": ${error}`);
    return;
  }
}

// Point the remote to the current url (incl. latest githubToken), or add it if it does not exist.
// Updating the remote in place (instead of deleting and re-adding it) keeps the rest of its config,
// e.g. the `promisor` settings that a partial clone (`cloneFilter`) needs to fetch missing objects
export async function setRemote(
  options: ValidConfigOptions,
  remoteName: string,
) {
  try {
    const cwd = getRepoPath(options);
    await spawnPromise(
      'git',
      ['remote', 'set-url', remoteName, getRemoteUrl(options, remoteName)],
      cwd,
    );
  } catch {
    await addRemote(options, remoteName);
  }
}

export async function getRepoInfoFromGitRemotes({ cwd }: { cwd: string }) {
  try {
    const { stdout } = await spawnPromise('git', ['remote', '--verbose'], cwd);
    const remotes = stdout
      .split('\n')
      .map((line) => {
        const match = line.match(
          /github.com[/|:](.+?)(.git)? \((fetch|push)\)/,
        );
        return match?.at(1);
      })
      .filter(filterNil);

    return uniq(remotes).map((remote) => {
      const [repoOwner, repoName] = remote.split('/', 2);
      return { repoOwner, repoName };
    });
  } catch (error) {
    logger.debug(`An error occurred while retrieving git remotes: ${error}`);
    return [];
  }
}

/*
 * Returns the repo owner of the forked repo or the source repo
 */
export function getRepoForkOwner(options: ValidConfigOptions) {
  return options.fork ? options.repoForkOwner : options.repoOwner;
}

export async function getGitProjectRootPath(workdir: string) {
  try {
    const cwd = workdir;
    const { stdout } = await spawnPromise(
      'git',
      ['rev-parse', '--show-toplevel'],
      cwd,
    );
    return path.normalize(stdout.trim());
  } catch (error) {
    // expected when the directory does not exist (yet) or is not a git repository
    logger.debug(
      `An error occurred while retrieving git project root: ${error}`,
    );
    return;
  }
}

// retrieve path to local repo (cwd) if it matches `repoName` / `repoOwner`
export async function getLocalSourceRepoPath(options: ValidConfigOptions) {
  const remotes = await getRepoInfoFromGitRemotes({ cwd: options.cwd });
  const hasMatchingGitRemote = remotes.some(
    (remote) =>
      remote.repoName === options.repoName &&
      remote.repoOwner === options.repoOwner,
  );

  return hasMatchingGitRemote ? getGitProjectRootPath(options.cwd) : undefined;
}
