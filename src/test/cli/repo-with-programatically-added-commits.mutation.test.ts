import { Octokit } from '@octokit/rest';
import { getDevGithubToken } from '../helpers/get-dev-github-token.js';
import { getSandboxPath, resetSandbox } from '../helpers/sandbox.js';
import { runBackportViaCli } from './run-backport-via-cli.js';

// two CLI runs of up to 10 seconds each, and the Github API calls between them
vi.setConfig({ testTimeout: 40_000 });
const githubToken = getDevGithubToken();
const octokit = new Octokit({ auth: githubToken });

describe('Programatically add new commits', () => {
  it('should backport commits added after the first run', async () => {
    const sandboxPath = getSandboxPath({ filename: import.meta.filename });
    await resetSandbox(sandboxPath);

    // first run: backport should clone the repo
    const firstRun = await runBackportViaCli(
      [
        '--repo=backport-org/repo-with-programatically-added-commits',
        '--pr=1',
        '--branch=7.x',
        `--github-token=${githubToken}`,
        `--dir=${sandboxPath}`,
        '--dry-run',
      ],
      { showOra: true },
    );
    expect(firstRun.output).toContain('View pull request: this-is-a-dry-run');

    const formattedDate = new Date().toLocaleString('da-DK');
    const commitMessage = `Automatically added at ${formattedDate}`;
    const sha = await createAndCommitFile({
      commitMessage,
      files: [
        {
          path: `files/${formattedDate}.md`,
          sha: await createBlob(
            `# Hello\nSome content added @ ${formattedDate}`,
          ),
        },
      ],
    });

    // second run: backport should find and backport the new commit
    const { output } = await runBackportViaCli(
      [
        '--repo=backport-org/repo-with-programatically-added-commits',
        `--sha=${sha}`,
        '--branch=7.x',
        `--github-token=${githubToken}`,
        `--dir=${sandboxPath}`,
        '--dry-run',
      ],
      { showOra: true },
    );

    expect(output).toContain(commitMessage);
    expect(output).toContain('View pull request: this-is-a-dry-run');
  });
});

type BlobFile = { path: string; sha: string };

async function createAndCommitFile({
  commitMessage,
  files,
}: {
  commitMessage: string;
  files: BlobFile[];
}) {
  const latestCommitSha = await getLatestCommitSha();
  const treeSha = await createTree(files);
  const commitSha = await createCommit({
    latestCommitSha,
    commitMessage,
    treeSha,
  });
  await updateRef(commitSha);
  return commitSha;
}

async function updateRef(sha: string) {
  const res = await octokit.rest.git.updateRef({
    owner: 'backport-org',
    repo: 'repo-with-programatically-added-commits',
    ref: 'heads/main',
    sha,
  });
  return res.data;
}

async function createCommit({
  latestCommitSha,
  commitMessage,
  treeSha,
}: {
  latestCommitSha: string;
  commitMessage: string;
  treeSha: string;
}) {
  const res = await octokit.rest.git.createCommit({
    owner: 'backport-org',
    repo: 'repo-with-programatically-added-commits',
    message: commitMessage,
    parents: [latestCommitSha],
    tree: treeSha,
  });

  return res.data.sha;
}

async function createTree(files: BlobFile[]) {
  const res = await octokit.git.createTree({
    owner: 'backport-org',
    repo: 'repo-with-programatically-added-commits',
    tree: files.map((f) => {
      return {
        path: f.path,
        sha: f.sha,
        mode: '100644',
        type: 'blob',
      };
    }),
  });

  return res.data.sha;
}

async function createBlob(content: string) {
  const res = await octokit.rest.git.createBlob({
    owner: 'backport-org',
    repo: 'repo-with-programatically-added-commits',
    content: content,
    encoding: 'utf8',
  });

  return res.data.sha;
}

async function getLatestCommitSha() {
  const res = await octokit.repos.getBranch({
    owner: 'backport-org',
    repo: 'repo-with-programatically-added-commits',
    branch: 'main',
  });

  return res.data.commit.sha;
}
