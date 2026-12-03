import type { Commit } from '../../entrypoint.api.js';
import { getDevGithubToken } from '../helpers/get-dev-github-token.js';
import { runBackportViaCli } from './run-backport-via-cli.js';

const githubToken = getDevGithubToken();
vi.setConfig({ testTimeout: 15_000 });

describe('backport-org/repo-with-changing-branchLabelMapping', () => {
  describe('for commit merged before branchLabelMapping was changed', () => {
    describe('CLI', () => {
      let commit: Commit;
      beforeAll(async () => {
        const { output } = await runBackportViaCli([
          '--repo=backport-org/repo-with-changing-branchLabelMapping',
          '--no-fork',
          `--github-token=${githubToken}`,
          '--json',
          '--ls',
        ]);

        commit = getListedCommits(output)[2];
      });

      it('suggests 3 target branches', () => {
        expect(commit.suggestedTargetBranches).toEqual([
          '8.3',
          '8.2',
          'production',
        ]);
      });

      it('should shows 2 target branches as NOT_CREATED', () => {
        expect(
          commit.targetPullRequestStates.map(({ branch, label, state }) => ({
            branch,
            label,
            state,
          })),
        ).toEqual([
          { branch: '8.3', label: 'v8.3.0', state: 'NOT_CREATED' },
          { branch: '8.2', label: 'v8.2.0', state: 'NOT_CREATED' },
        ]);
      });
    });

    describe('JSON', () => {
      it('displays commit correctly', async () => {
        const { output } = await runBackportViaCli(
          [
            '--repo=backport-org/repo-with-changing-branchLabelMapping',
            '--no-fork',
            `--github-token=${githubToken}`,
          ],
          { waitForString: 'Select commit' },
        );

        expect(output).toContain('Create denmark.txt 8.3, 8.2');
      });

      it('displays pre-selects branches correctly', async () => {
        const { output } = await runBackportViaCli(
          [
            '--repo=backport-org/repo-with-changing-branchLabelMapping',
            '--no-fork',
            '--pr=6',
            `--github-token=${githubToken}`,
          ],
          { waitForString: 'Select branch' },
        );

        expect(output).toMatchInlineSnapshot(`
          "repo: backport-org/repo-with-changing-branchLabelMapping | sourceBranch: main | pr: 6 | author: sorenlouv

          ? Select branch
          ❯◯ 8.4
           ◉ 8.3
           ◉ 8.2
           ◉ production

          ↑↓ navigate • space select • a all • i invert • ⏎ submit"
        `);
      });
    });
  });

  describe('for commit merged after branchLabelMapping was changed', () => {
    describe('CLI', () => {
      let commit: Commit;
      beforeAll(async () => {
        const { output } = await runBackportViaCli([
          '--repo=backport-org/repo-with-changing-branchLabelMapping',
          '--no-fork',
          `--github-token=${githubToken}`,
          '--json',
          '--ls',
        ]);

        commit = getListedCommits(output)[0];
      });

      it('suggests "production" as target branch', () => {
        expect(commit.suggestedTargetBranches).toContain('production');
      });

      it('shows "production" as NOT_CREATED', () => {
        expect(
          commit.targetPullRequestStates.map(({ branch, label, state }) => ({
            branch,
            label,
            state,
          })),
        ).toContainEqual({
          branch: 'production',
          label: 'backport-to-production',
          state: 'NOT_CREATED',
        });
      });
    });
  });
});

// `--ls --json` output. Throws with the output when it does not contain commits, e.g. because of a Github error.
function getListedCommits(output: string): Commit[] {
  const commits = (JSON.parse(output) as { commits?: Commit[] }).commits;
  if (!commits?.length) {
    throw new Error(`Expected a list of commits, got: ${output}`);
  }
  return commits;
}
