import { createCommit, createOptions } from '../../test/factories.js';
import { getBackportBranchName } from './get-backport-branch-name.js';

describe('getBackportBranchName', () => {
  describe('when options.backportBranchName is not set', () => {
    it('returns the default name with PR number', () => {
      const commits = [createCommit({ sourcePullRequest: { number: 1234 } })];
      const name = getBackportBranchName({
        options: createOptions({ backportBranchName: undefined }),
        targetBranch: '7.x',
        commits,
      });
      expect(name).toBe('backport/7.x/pr-1234');
    });

    it('returns the default name with commit sha', () => {
      const commits = [createCommit({ sourceCommit: { sha: 'abcde' } })];
      const name = getBackportBranchName({
        options: createOptions({ backportBranchName: undefined }),
        targetBranch: '7.x',
        commits,
      });
      expect(name).toBe('backport/7.x/commit-abcde');
    });
  });

  describe('template variables are supported when using options.backportBranchName', () => {
    it('{{targetBranch}}', () => {
      const commits = [createCommit({ sourcePullRequest: { number: 1234 } })];
      const name = getBackportBranchName({
        options: createOptions({
          backportBranchName: 'bp/target-{{targetBranch}}',
        }),
        targetBranch: '7.x',
        commits,
      });
      expect(name).toBe('bp/target-7.x');
    });

    it('{{refValues}}', () => {
      const commits = [createCommit({ sourcePullRequest: { number: 1234 } })];
      const name = getBackportBranchName({
        options: createOptions({
          backportBranchName: 'bp/ref-{{refValues}}',
        }),
        targetBranch: '7.x',
        commits,
      });
      expect(name).toBe('bp/ref-pr-1234');
    });

    it('{{sourcePullRequest.number}}', () => {
      const commits = [createCommit({ sourcePullRequest: { number: 1234 } })];
      const name = getBackportBranchName({
        options: createOptions({
          backportBranchName: 'bp/pr-{{sourcePullRequest.number}}',
        }),
        targetBranch: '7.x',
        commits,
      });
      expect(name).toBe('bp/pr-1234');
    });

    it('{{sourcePullRequest.title}}', () => {
      const commits = [
        createCommit({
          sourcePullRequest: { title: 'My PR title', number: 1234 },
        }),
      ];
      const name = getBackportBranchName({
        options: createOptions({
          backportBranchName: 'bp/pr-{{sourcePullRequest.title}}',
        }),
        targetBranch: '7.x',
        commits,
      });
      expect(name).toBe('bp/pr-My PR title');
    });
  });
});
