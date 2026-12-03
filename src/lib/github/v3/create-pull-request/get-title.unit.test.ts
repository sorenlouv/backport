import Handlebars from 'handlebars';
import { createCommit, createOptions } from '../../../../test/factories.js';
import { getTitle, MAX_PULL_REQUEST_TITLE_LENGTH } from './get-title.js';

describe('getTitle', () => {
  const commits = [
    createCommit({
      sourceBranch: 'main',
      sourcePullRequest: {
        title: 'My PR Title',
        number: 55,
        url: 'https://github.com/backport-org/different-merge-strategies/pull/55',
      },
      sourceCommit: {
        sha: 'abcdefghi',
        message: 'My commit message (#55)',
      },
    }),
    createCommit({
      sourcePullRequest: {
        number: 56,
        title: 'My PR Title',
        url: 'https://github.com/backport-org/different-merge-strategies/pull/56',
      },
      sourceCommit: {
        sha: 'jklmnopqr',
        message: 'Another commit message (#56)',
      },
      sourceBranch: 'main',
    }),
  ];

  it('has the default title', () => {
    const options = createOptions();
    expect(getTitle({ options, commits, targetBranch: '7.x' })).toEqual(
      '[7.x] My commit message (#55) | Another commit message (#56)',
    );
  });

  it('renders title with the original PR title', () => {
    const options = createOptions({
      prTitle: '[{{targetBranch}}] {{sourcePullRequest.title}}',
    });
    expect(getTitle({ options, commits, targetBranch: '7.x' })).toEqual(
      '[7.x] My PR Title',
    );
  });

  it('renders title using a specific commit', () => {
    const options = createOptions({
      prTitle: '[{{targetBranch}}] {{commits.0.sourcePullRequest.title}}',
    });
    expect(getTitle({ options, commits, targetBranch: '7.x' })).toEqual(
      '[7.x] My PR Title',
    );
  });

  it('renders title using {{commitMessages}}', () => {
    const options = createOptions({
      prTitle: 'Branch: "{{targetBranch}}". Messages: {{commitMessages}}',
    });

    expect(getTitle({ options, commits, targetBranch: '7.x' })).toEqual(
      'Branch: "7.x". Messages: My commit message (#55) | Another commit message (#56)',
    );
  });

  it('support backticks', () => {
    const options = createOptions({
      prTitle: '[{{targetBranch}}] {{commitMessages}}',
    });

    const commits = [
      createCommit({
        sourceBranch: 'main',
        sourcePullRequest: {
          title: 'My PR Title',
          number: 55,
          url: 'https://github.com/backport-org/different-merge-strategies/pull/55',
        },
        sourceCommit: {
          sha: 'abcdefghi',
          message: 'My commit message with `backticks` (#55)',
        },
      }),
    ];

    expect(getTitle({ options, commits, targetBranch: '7.x' })).toEqual(
      '[7.x] My commit message with `backticks` (#55)',
    );
  });

  it('does not break on curly brackets', () => {
    const options = createOptions({
      prTitle: '[{{targetBranch}}] {{commitMessages}}',
    });

    const commits = [
      createCommit({
        sourceBranch: 'main',
        sourcePullRequest: {
          title: 'My PR Title',
          number: 55,
          url: 'https://github.com/backport-org/different-merge-strategies/pull/55',
        },
        sourceCommit: {
          sha: 'abcdefghi',
          message: "```metadata={{ extraActionsColor: 'text',\r\n }}\r\n```",
        },
      }),
    ];

    expect(() =>
      getTitle({ options, commits, targetBranch: '7.x' }),
    ).not.toThrow();
  });

  it('inserts commit messages containing `$` verbatim', () => {
    const options = createOptions();
    const commits = [
      createCommit({
        sourceBranch: 'main',
        sourceCommit: {
          sha: 'abcdefghi',
          message: "Use $$ for PID, $& and $' in regex (#55)",
        },
      }),
    ];

    expect(getTitle({ options, commits, targetBranch: '7.x' })).toEqual(
      "[7.x] Use $$ for PID, $& and $' in regex (#55)",
    );
  });

  it('should return default description if handlebars compilation fails', () => {
    const compileError = new Error('Simulated compile error');

    // Stub Handlebars.compile to throw an error.
    const compileSpy = vi
      .spyOn(Handlebars, 'compile')
      .mockImplementation(() => {
        throw compileError;
      });

    const options = createOptions();

    expect(
      getTitle({ options, commits, targetBranch: '7.x' }),
    ).toMatchInlineSnapshot(
      `"[7.x] My commit message (#55) | Another commit message (#56)"`,
    );

    // Restore the stubs.
    compileSpy.mockRestore();
  });

  describe('when the title exceeds the maximum length', () => {
    function getCommit(message: string) {
      return createCommit({ sourceBranch: 'main', sourceCommit: { message } });
    }

    it('is not changed when it is exactly the maximum length', () => {
      const message = 'a'.repeat(
        MAX_PULL_REQUEST_TITLE_LENGTH - '[7.x] '.length,
      );
      const title = getTitle({
        options: createOptions(),
        commits: [getCommit(message)],
        targetBranch: '7.x',
      });

      expect(title).toBe(`[7.x] ${message}`);
      expect(title).toHaveLength(MAX_PULL_REQUEST_TITLE_LENGTH);
    });

    it('is truncated with an ellipsis', () => {
      const title = getTitle({
        options: createOptions(),
        commits: [
          getCommit(`First ${'a'.repeat(150)}`),
          getCommit(`Second ${'b'.repeat(150)}`),
        ],
        targetBranch: '7.x',
      });

      expect(title).toHaveLength(MAX_PULL_REQUEST_TITLE_LENGTH);
      expect(
        title.startsWith(`[7.x] First ${'a'.repeat(150)} | Second bbb`),
      ).toBe(true);
      expect(title.endsWith('bbb…')).toBe(true);
    });
  });
});
