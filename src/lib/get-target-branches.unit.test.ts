import type { TargetBranchChoice } from '../options/option-schema.js';
import { createCommit, createOptions } from '../test/factories.js';
import type { SpyHelper } from '../types/spy-helper.js';
import {
  getTargetBranches,
  getTargetBranchChoices,
} from './get-target-branches.js';
import * as prompts from './prompts.js';
import type { Commit } from './sourceCommit/parse-source-commit.js';

describe('getTargetBranches', () => {
  let promptSpy: SpyHelper<typeof prompts.promptForTargetBranches>;

  beforeEach(() => {
    vi.clearAllMocks();

    promptSpy = vi
      .spyOn(prompts, 'promptForTargetBranches')
      .mockResolvedValueOnce(['branchA']);
  });

  describe('when `options.targetBranches` is empty', () => {
    let branches: string[];

    beforeEach(async () => {
      const options = createOptions({
        targetBranches: [] as string[],
        targetBranchChoices: [
          { name: 'branchA', value: 'branchA' },
          { name: 'branchB', value: 'branchB' },
        ],
        multipleBranches: false,
        interactive: true,
      });

      const commits: Commit[] = [
        {
          author: { email: 'soren.louv@elastic.co', name: 'Søren Louv-Jansen' },
          sourceCommit: {
            branchLabelMapping: {},
            committedDate: 'aaa',
            message: 'hey',
            sha: 'abcd',
          },
          sourcePullRequest: {
            labels: [],
            url: 'foo',
            title: 'hey',
            number: 1337,
            mergeCommit: {
              message: 'hey',
              sha: 'abcd',
            },
          },
          sourceBranch: '7.x',
          suggestedTargetBranches: [],
          targetPullRequestStates: [],
        },
      ];

      branches = await getTargetBranches(options, commits);
    });

    it('should return branches from prompt', () => {
      expect(branches).toEqual(['branchA']);
    });

    it('should call prompt with correct args', () => {
      expect(promptSpy).toHaveBeenLastCalledWith({
        targetBranchChoices: [
          { name: 'branchA', value: 'branchA' },
          { name: 'branchB', value: 'branchB' },
        ],
        isMultipleChoice: false,
      });
    });
  });

  describe('when `options.targetBranches` is not empty', () => {
    let branches: string[];

    beforeEach(async () => {
      branches = await getTargetBranches(
        createOptions({
          targetBranches: ['branchA', 'branchB'],
          targetBranchChoices: [],
          multipleBranches: false,
        }),
        [],
      );
    });

    it('should return branches from `options.branches`', () => {
      expect(branches).toEqual(['branchA', 'branchB']);
    });

    it('should not call prompt', () => {
      expect(promptSpy).not.toHaveBeenCalled();
    });
  });

  describe('when interactive=false', () => {
    it('should throw when there are no missing backports', async () => {
      const commits: Commit[] = [];

      await expect(() => {
        return getTargetBranches(
          createOptions({
            interactive: false,
          }),
          commits,
        );
      }).rejects.toThrow('There are no branches to backport to. Aborting.');
    });

    it('should return missing backports', async () => {
      const commits = [
        createCommit({
          suggestedTargetBranches: ['7.x'],
          targetPullRequestStates: [
            {
              branch: '7.2',
              state: 'MERGED',
              number: 72,
              url: 'https://github.com/backport-org/backport-e2e/pull/72',
            },
            {
              branch: '7.1',
              state: 'OPEN',
              number: 71,
              url: 'https://github.com/backport-org/backport-e2e/pull/71',
            },
            {
              branch: '7.x',
              state: 'NOT_CREATED',
              label: 'v7.x',
              branchLabelMappingKey: '^v7.x$',
              isSourceBranch: false,
            },
          ],
        }),
      ];

      const targetBranches = await getTargetBranches(
        createOptions({ interactive: false }),
        commits,
      );
      expect(targetBranches).toEqual(['7.x']);
    });
  });

  describe('when `targetPullRequestStates` is missing a backport to 7.x', () => {
    let targetBranchChoices: TargetBranchChoice[];
    beforeEach(async () => {
      const options = createOptions({
        interactive: true,
        targetBranches: [] as string[],
        multipleBranches: true,
        targetBranchChoices: [
          { name: 'master' },
          { name: '7.x' },
          { name: '7.7' },
          { name: '7.6' },
          { name: '7.5' },
        ] as TargetBranchChoice[],
        branchLabelMapping: {},
        sourceBranch: 'master',
      });

      const commits: Commit[] = [
        {
          author: { email: 'soren.louv@elastic.co', name: 'Søren Louv-Jansen' },
          sourceCommit: {
            branchLabelMapping: {},
            committedDate: 'bbb',
            message: '[backport] Bump to 5.1.3 (#62286)',
            sha: 'my-sha',
          },
          sourcePullRequest: {
            labels: [],
            url: 'foo',
            title: '[backport] Bump to 5.1.3',
            number: 62_286,
            mergeCommit: {
              message: '[backport] Bump to 5.1.3 (#62286)',
              sha: 'my-sha',
            },
          },
          sourceBranch: 'master',
          suggestedTargetBranches: ['7.x'],
          targetPullRequestStates: [],
        },
      ];

      await getTargetBranches(options, commits);
      targetBranchChoices = promptSpy.mock.calls[0][0].targetBranchChoices;
    });

    it('should list the correct branches', () => {
      expect(targetBranchChoices).toEqual([
        { checked: true, name: '7.x', value: '7.x' },
        { checked: false, name: '7.7', value: '7.7' },
        { checked: false, name: '7.6', value: '7.6' },
        { checked: false, name: '7.5', value: '7.5' },
      ]);
    });

    it('should not list the sourceBranch (master)', () => {
      expect(targetBranchChoices).not.toContainEqual(
        expect.objectContaining({ name: 'master' }),
      );
    });

    it('should select 7.x', () => {
      expect(targetBranchChoices).toContainEqual({
        name: '7.x',
        value: '7.x',
        checked: true,
      });
    });
  });

  describe('when `commit.suggestedTargetBranches` is not empty and non-interactive mode', () => {
    let branches: string[];

    beforeEach(async () => {
      const options = createOptions({
        interactive: false,
      });

      const commits: Commit[] = [
        {
          author: { email: 'soren.louv@elastic.co', name: 'Søren Louv-Jansen' },
          sourceCommit: {
            branchLabelMapping: {},
            committedDate: 'aaa',
            message: 'hey',
            sha: 'abcd',
          },
          sourceBranch: '7.x',
          suggestedTargetBranches: ['release/targetBranch'],
          targetPullRequestStates: [],
        },
        {
          author: { email: 'soren.louv@elastic.co', name: 'Søren Louv-Jansen' },
          sourceCommit: {
            branchLabelMapping: {},
            committedDate: 'aaa',
            message: 'hey',
            sha: 'abcd',
          },
          sourceBranch: '7.x',
          suggestedTargetBranches: ['release/targetBranch'],
          targetPullRequestStates: [],
        },
      ];

      branches = await getTargetBranches(options, commits);
    });

    it('should return branches from commit', () => {
      expect(branches).toEqual(['release/targetBranch']);
    });
  });
});

describe('getTargetBranchChoices', () => {
  const options = createOptions({
    interactive: true,
    targetBranchChoices: [
      { name: 'master', value: 'master', checked: true },
      { name: '7.x', value: '7.x', checked: true },
      { name: '7.8', value: '7.8', checked: false },
      { name: '7.7', value: '7.7', checked: false },
    ],
    branchLabelMapping: {},
  });

  const sourceBranch = 'master';

  it('should not check any branches if no labels match', () => {
    const targetBranchesFromLabels = [] as string[];
    const branches = getTargetBranchChoices(
      options,
      targetBranchesFromLabels,
      sourceBranch,
    );

    expect(branches).toEqual([
      { checked: false, name: '7.x', value: '7.x' },
      { checked: false, name: '7.8', value: '7.8' },
      { checked: false, name: '7.7', value: '7.7' },
    ]);
  });

  it('should pre-select branches based on labels', () => {
    const targetBranchesFromLabels = ['7.7'];

    const branches = getTargetBranchChoices(
      options,
      targetBranchesFromLabels,
      sourceBranch,
    );

    expect(branches).toEqual([
      { checked: false, name: '7.x', value: '7.x' },
      { checked: false, name: '7.8', value: '7.8' },
      { checked: true, name: '7.7', value: '7.7' },
    ]);
  });
});
