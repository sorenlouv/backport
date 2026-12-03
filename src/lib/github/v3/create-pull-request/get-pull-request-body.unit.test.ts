import Handlebars from 'handlebars';
import { createCommit, createOptions } from '../../../../test/factories.js';
import {
  getPullRequestBody,
  MAX_PULL_REQUEST_BODY_LENGTH,
} from './get-pull-request-body.js';

const TRUNCATION_NOTE_LENGTH =
  '\n\n---\n**Note:** This description was truncated because it exceeded the maximum length of a pull request description.'
    .length;

const commits = [
  createCommit({
    sourcePullRequest: {
      number: 55,
      url: 'https://github.com/backport-org/different-merge-strategies/pull/55',
    },
    sourceCommit: {
      sha: 'acbcdef',
      message: 'My commit message (#55)',
    },
    sourceBranch: 'main',
  }),
  createCommit({
    sourcePullRequest: {
      number: 56,
      url: 'https://github.com/backport-org/different-merge-strategies/pull/56',
    },
    sourceCommit: {
      sha: 'hijklmn',
      message: 'Another commit message (#56)',
    },
    sourceBranch: 'main',
  }),
];

describe('getPullRequestBody', () => {
  describe('template variables should be replaced', () => {
    describe('{{defaultPrDescription}}', () => {
      it('replaces {{defaultPrDescription}}', () => {
        const options = createOptions({
          prDescription: '{{defaultPrDescription}}\n\ntext to append',
        });

        expect(getPullRequestBody({ options, commits, targetBranch: '7.x' }))
          .toMatchInlineSnapshot(`
            "# Backport

            This will backport the following commits from \`main\` to \`7.x\`:
             - [My commit message (#55)](https://github.com/backport-org/different-merge-strategies/pull/55)
             - [Another commit message (#56)](https://github.com/backport-org/different-merge-strategies/pull/56)

            <!--- Backport version: 1.2.3-mocked -->

            ### Questions ?
            Please refer to the [Backport tool documentation](https://github.com/sorenlouv/backport)

            text to append"
          `);
      });

      it('replaces {defaultPrDescription} for legacy reasons', () => {
        const options = createOptions({
          prDescription: '{defaultPrDescription}\n\ntext to append',
        });

        expect(getPullRequestBody({ options, commits, targetBranch: '7.x' }))
          .toMatchInlineSnapshot(`
            "# Backport

            This will backport the following commits from \`main\` to \`7.x\`:
             - [My commit message (#55)](https://github.com/backport-org/different-merge-strategies/pull/55)
             - [Another commit message (#56)](https://github.com/backport-org/different-merge-strategies/pull/56)

            <!--- Backport version: 1.2.3-mocked -->

            ### Questions ?
            Please refer to the [Backport tool documentation](https://github.com/sorenlouv/backport)

            text to append"
          `);
      });
    });

    describe('{{commitsStringified}}', () => {
      it('replaces {{commitsStringified}} with a stringifid JSON', () => {
        const options = createOptions({
          prDescription: 'Just output the commits: {{commitsStringified}}',
        });

        expect(
          getPullRequestBody({ options, commits, targetBranch: '7.x' }),
        ).toMatchInlineSnapshot(
          `"Just output the commits: [{"author":{"name":"Test User","email":"test@example.com"},"sourceCommit":{"committedDate":"2021-01-01T00:00:00Z","message":"My commit message (#55)","sha":"acbcdef"},"sourcePullRequest":{"number":55,"title":"My pull request","url":"https://github.com/backport-org/different-merge-strategies/pull/55","labels":[]},"sourceBranch":"main","suggestedTargetBranches":[],"targetPullRequestStates":[]},{"author":{"name":"Test User","email":"test@example.com"},"sourceCommit":{"committedDate":"2021-01-01T00:00:00Z","message":"Another commit message (#56)","sha":"hijklmn"},"sourcePullRequest":{"number":56,"title":"My pull request","url":"https://github.com/backport-org/different-merge-strategies/pull/56","labels":[]},"sourceBranch":"main","suggestedTargetBranches":[],"targetPullRequestStates":[]}]"`,
        );
      });

      it('replaces {commits} for legacy reasons', () => {
        const options = createOptions({
          prDescription: 'Just output the commits: {commits}',
        });

        expect(
          getPullRequestBody({ options, commits, targetBranch: '7.x' }),
        ).toMatchInlineSnapshot(
          `"Just output the commits: [{"author":{"name":"Test User","email":"test@example.com"},"sourceCommit":{"committedDate":"2021-01-01T00:00:00Z","message":"My commit message (#55)","sha":"acbcdef"},"sourcePullRequest":{"number":55,"title":"My pull request","url":"https://github.com/backport-org/different-merge-strategies/pull/55","labels":[]},"sourceBranch":"main","suggestedTargetBranches":[],"targetPullRequestStates":[]},{"author":{"name":"Test User","email":"test@example.com"},"sourceCommit":{"committedDate":"2021-01-01T00:00:00Z","message":"Another commit message (#56)","sha":"hijklmn"},"sourcePullRequest":{"number":56,"title":"My pull request","url":"https://github.com/backport-org/different-merge-strategies/pull/56","labels":[]},"sourceBranch":"main","suggestedTargetBranches":[],"targetPullRequestStates":[]}]"`,
        );
      });

      it('strips markdown comments', () => {
        const commits = [
          createCommit({
            sourcePullRequest: {
              url: 'https://github.com/backport-org/different-merge-strategies/pull/55',
            },
            sourceCommit: {
              sha: 'acbcdef',
              message:
                'My commit message (#55) <!-- markdown-comment --> And then some more text',
            },
            sourceBranch: 'main',
          }),
        ];

        const options = createOptions({
          prDescription: 'Just output the commits: {commits}',
        });

        const res = getPullRequestBody({
          options,
          commits,
          targetBranch: '7.x',
        });

        expect(res).not.toContain('markdown-comment');
        expect(res).not.toContain('<!--');
        expect(res).not.toContain('-->');
        expect(res).toContain(
          'My commit message (#55)  And then some more text',
        );
      });

      it('handles curly brackets in commit messages without error', () => {
        const commits = [
          createCommit({
            sourceCommit: {
              message:
                "This is a commit message\nThis is a description with illegal brackets ```\r\nmetadata={{\r\n          extraActionsColor: 'text',\r\n        }}\r\n```",
              sha: 'mySha',
            },
            sourceBranch: 'main',
          }),
        ];

        const options = createOptions({
          prDescription:
            '{defaultPrDescription}\n\n<!--BACKPORT {commits} BACKPORT-->',
        });

        expect(getPullRequestBody({ options, commits, targetBranch: '9.0' }))
          .toMatchInlineSnapshot(`
            "# Backport

            This will backport the following commits from \`main\` to \`9.0\`:
             - This is a commit message (mySha)

            <!--- Backport version: 1.2.3-mocked -->

            ### Questions ?
            Please refer to the [Backport tool documentation](https://github.com/sorenlouv/backport)

            <!--BACKPORT [{"author":{"name":"Test User","email":"test@example.com"},"sourceCommit":{"committedDate":"2021-01-01T00:00:00Z","message":"This is a commit message\\nThis is a description with illegal brackets \`\`\`\\r\\nmetadata={{\\r\\n          extraActionsColor: 'text',\\r\\n        }}\\r\\n\`\`\`","sha":"mySha"},"sourceBranch":"main","suggestedTargetBranches":[],"targetPullRequestStates":[]}] BACKPORT-->"
          `);
      });
    });

    describe('{{commitMessages}}', () => {
      it('replaces {{commitMessages}}', () => {
        const options = createOptions({
          prDescription: '{{commitMessages}}',
        });

        expect(getPullRequestBody({ options, commits, targetBranch: '7.x' }))
          .toMatchInlineSnapshot(`
            " - [My commit message (#55)](https://github.com/backport-org/different-merge-strategies/pull/55)
             - [Another commit message (#56)](https://github.com/backport-org/different-merge-strategies/pull/56)"
          `);
      });

      it('replaces {{commitMessages}} in default PR description', () => {
        const options = createOptions();

        expect(getPullRequestBody({ options, commits, targetBranch: '7.x' }))
          .toMatchInlineSnapshot(`
            "# Backport

            This will backport the following commits from \`main\` to \`7.x\`:
             - [My commit message (#55)](https://github.com/backport-org/different-merge-strategies/pull/55)
             - [Another commit message (#56)](https://github.com/backport-org/different-merge-strategies/pull/56)

            <!--- Backport version: 1.2.3-mocked -->

            ### Questions ?
            Please refer to the [Backport tool documentation](https://github.com/sorenlouv/backport)"
          `);
      });

      it('inserts commit messages containing `$` verbatim', () => {
        const commits = [
          createCommit({
            sourceCommit: {
              message: "Use $$ for PID, $& and $' in regex",
              sha: 'mySha',
            },
            sourceBranch: 'main',
          }),
        ];

        const options = createOptions({
          prDescription: '{{commitMessages}}\n{{commitsStringified}}',
        });

        const body = getPullRequestBody({
          options,
          commits,
          targetBranch: '7.x',
        });

        expect(body).toBe(
          ` - Use $$ for PID, $& and $' in regex (mySha)\n` +
            JSON.stringify(commits),
        );
      });

      it('handles curly brackets in commit message without error', () => {
        const commits = [
          createCommit({
            sourceCommit: {
              message:
                "```metadata={{ extraActionsColor: 'text',\r\n }}\r\n```",
              sha: 'mySha',
            },
            sourceBranch: 'main',
          }),
        ];

        const options = createOptions({
          prDescription:
            '{defaultPrDescription}\n\n<!--BACKPORT {commits} BACKPORT-->',
        });

        expect(getPullRequestBody({ options, commits, targetBranch: '9.0' }))
          .toMatchInlineSnapshot(`
            "# Backport

            This will backport the following commits from \`main\` to \`9.0\`:
             - \`\`\`metadata={{ extraActionsColor: 'text',
             (mySha)

            <!--- Backport version: 1.2.3-mocked -->

            ### Questions ?
            Please refer to the [Backport tool documentation](https://github.com/sorenlouv/backport)

            <!--BACKPORT [{"author":{"name":"Test User","email":"test@example.com"},"sourceCommit":{"committedDate":"2021-01-01T00:00:00Z","message":"\`\`\`metadata={{ extraActionsColor: 'text',\\r\\n }}\\r\\n\`\`\`","sha":"mySha"},"sourceBranch":"main","suggestedTargetBranches":[],"targetPullRequestStates":[]}] BACKPORT-->"
          `);
      });
    });

    describe('{{packageVersion}}', () => {
      it('replaces {{PACKAGE_VERSION}}', () => {
        const body = getPullRequestBody({
          options: createOptions(),
          commits,
          targetBranch: 'release',
        });

        expect(body).toContain('Backport version: 1.2.3-mocked');
      });
    });

    describe('{{commits}}', () => {
      it('should render commits using Handlebars #each helper', () => {
        const options = createOptions({
          prDescription:
            '{{#each commits}} - {{shortSha this.sourceCommit.sha}} {{this.sourceCommit.message}}\n{{/each}}',
        });

        expect(getPullRequestBody({ options, commits, targetBranch: '7.x' }))
          .toMatchInlineSnapshot(`
            " - acbcdef My commit message (#55)
             - hijklmn Another commit message (#56)
            "
          `);
      });

      it('should handle curly brackets in commits message', () => {
        const commits = [
          createCommit({
            sourceCommit: {
              message:
                "This is a commit message\nThis is a description with illegal brackets ```\r\nmetadata={{\r\n          extraActionsColor: 'text',\r\n        }}\r\n```",
              sha: 'mySha',
            },
            sourceBranch: 'main',
          }),
        ];

        const options = createOptions({
          prDescription:
            '{{#each commits}} - {{shortSha this.sourceCommit.sha}} {{this.sourceCommit.message}}\n{{/each}}',
        });

        expect(getPullRequestBody({ options, commits, targetBranch: '7.x' }))
          .toMatchInlineSnapshot(`
            " - mySha This is a commit message
            This is a description with illegal brackets \`\`\`
            metadata={{
                      extraActionsColor: 'text',
                    }}
            \`\`\`
            "
          `);
      });
    });
  });

  describe('custom templates', () => {
    it('should support prodfiler team format', () => {
      const commits = [
        createCommit({
          sourceCommit: {
            sha: '9e42503a7d0e06e60c575ed2c3b7dc3e5df0dd5c',
            message: 'My commit message (#55)',
          },
          sourcePullRequest: {
            number: 123,
            title: 'Original PR title',
          },
        }),
        createCommit({
          sourceCommit: {
            sha: '5ce6c3fb9525426d66a85eba057e1214f5f52995',
            message: 'Another commit message',
          },
        }),
      ];

      const options = createOptions({
        prDescription: `Backport #{{commits.0.sourcePullRequest.number}}: {{commits.0.sourcePullRequest.title}}

{{#each commits}}{{shortSha this.sourceCommit.sha}} {{this.sourceCommit.message}}\n{{/each}}`,
      });

      expect(getPullRequestBody({ options, commits, targetBranch: '7.x' }))
        .toMatchInlineSnapshot(`
          "Backport #123: Original PR title

          9e42503a My commit message (#55)
          5ce6c3fb Another commit message
          "
        `);
    });
  });

  describe('commit message formatting', () => {
    it('when single pull request is backported', () => {
      expect(
        getPullRequestBody({
          options: createOptions(),
          commits: [
            createCommit({
              sourcePullRequest: {
                title: 'My PR Title',
                url: 'https://github.com/backport-org/different-merge-strategies/pull/55',
              },
              sourceCommit: {
                sha: 'abcdefghi',
                message: 'My commit message (#55)',
              },
              sourceBranch: 'master',
            }),
          ],

          targetBranch: '7.x',
        }),
      ).toMatchInlineSnapshot(`
        "# Backport

        This will backport the following commits from \`master\` to \`7.x\`:
         - [My commit message (#55)](https://github.com/backport-org/different-merge-strategies/pull/55)

        <!--- Backport version: 1.2.3-mocked -->

        ### Questions ?
        Please refer to the [Backport tool documentation](https://github.com/sorenlouv/backport)"
      `);
    });

    it('when a single commit (non pull request) is backported', () => {
      expect(
        getPullRequestBody({
          options: createOptions(),
          commits: [
            createCommit({
              sourceCommit: {
                sha: 'abcdefghijklmw',
                message: 'My commit message',
              },
              sourceBranch: 'main',
            }),
          ],

          targetBranch: '7.x',
        }),
      ).toMatchInlineSnapshot(`
        "# Backport

        This will backport the following commits from \`main\` to \`7.x\`:
         - My commit message (abcdefgh)

        <!--- Backport version: 1.2.3-mocked -->

        ### Questions ?
        Please refer to the [Backport tool documentation](https://github.com/sorenlouv/backport)"
      `);
    });

    it('when multiple commits are backported', () => {
      expect(
        getPullRequestBody({
          options: createOptions(),
          commits: [
            createCommit({
              sourcePullRequest: {
                number: 55,
                title: 'My PR Title',
                url: 'https://github.com/backport-org/different-merge-strategies/pull/55',
              },
              sourceCommit: {
                sha: 'abcdefghijklm',
                message: 'My commit message (#55)',
              },
              sourceBranch: 'main',
            }),
            createCommit({
              sourceCommit: {
                sha: 'qwertyuiop',
                message: 'Another commit message',
              },
              sourceBranch: 'main',
            }),
          ],

          targetBranch: '7.x',
        }),
      ).toMatchInlineSnapshot(`
        "# Backport

        This will backport the following commits from \`main\` to \`7.x\`:
         - [My commit message (#55)](https://github.com/backport-org/different-merge-strategies/pull/55)
         - Another commit message (qwertyui)

        <!--- Backport version: 1.2.3-mocked -->

        ### Questions ?
        Please refer to the [Backport tool documentation](https://github.com/sorenlouv/backport)"
      `);
    });

    it('when a PR is merged (instead of squashed) and the individual commits are selected', () => {
      expect(
        getPullRequestBody({
          options: createOptions(),
          commits: [
            createCommit({
              sourceCommit: {
                message: 'Merge strategy: Second commit',
                sha: 'e8df5eaa4db7b94474b48e2320b02d33a830d9fb',
              },
              sourcePullRequest: {
                number: 1,
                title: 'My PR Title',
                url: 'https://github.com/backport-org/different-merge-strategies/pull/1',
              },
              sourceBranch: 'main',
            }),
            createCommit({
              sourceCommit: {
                message: 'Merge strategy: First commit',
                sha: '5411b1c1144093e422220008f23f2c2b909ed113',
              },
              sourcePullRequest: {
                number: 1,
                title: 'My PR Title',
                url: 'https://github.com/backport-org/different-merge-strategies/pull/1',
              },
              sourceBranch: 'main',
            }),
          ],

          targetBranch: '7.x',
        }),
      ).toMatchInlineSnapshot(`
        "# Backport

        This will backport the following commits from \`main\` to \`7.x\`:
         - [Merge strategy: Second commit](https://github.com/backport-org/different-merge-strategies/pull/1)
         - [Merge strategy: First commit](https://github.com/backport-org/different-merge-strategies/pull/1)

        <!--- Backport version: 1.2.3-mocked -->

        ### Questions ?
        Please refer to the [Backport tool documentation](https://github.com/sorenlouv/backport)"
      `);
    });
  });

  describe('handlebars', () => {
    it('should return default description if handlebars compilation fails', () => {
      const compileError = new Error('Simulated compile error');

      // Stub Handlebars.compile to throw an error.
      const compileSpy = vi
        .spyOn(Handlebars, 'compile')
        .mockImplementation(() => {
          throw compileError;
        });

      const options = createOptions();

      expect(getPullRequestBody({ options, commits, targetBranch: '7.x' }))
        .toMatchInlineSnapshot(`
          "# Backport

          This will backport the following commits from \`main\` to \`7.x\`:
           - [My commit message (#55)](https://github.com/backport-org/different-merge-strategies/pull/55)
           - [Another commit message (#56)](https://github.com/backport-org/different-merge-strategies/pull/56)

          <!--- Backport version: 1.2.3-mocked -->

          ### Questions ?
          Please refer to the [Backport tool documentation](https://github.com/sorenlouv/backport)"
        `);

      // Restore the stubs.
      compileSpy.mockRestore();
    });
  });

  describe('conflict resolution note', () => {
    it('should not append a note when hasAnyCommitWithConflicts is false', () => {
      const body = getPullRequestBody({
        options: createOptions({ conflictResolution: 'theirs' }),
        commits,
        targetBranch: '7.x',
        hasAnyCommitWithConflicts: false,
      });

      expect(body).not.toContain('auto-resolved');
      expect(body).not.toContain('committed verbatim');
    });

    it('should describe the `theirs` strategy when conflictResolution is "theirs"', () => {
      const body = getPullRequestBody({
        options: createOptions({ conflictResolution: 'theirs' }),
        commits,
        targetBranch: '7.x',
        hasAnyCommitWithConflicts: true,
        unresolvedFiles: [],
      });

      expect(body).toContain(
        '**Note:** This PR was created with conflicts auto-resolved in favor of the source commit',
      );
      expect(body).toContain('`--strategy-option=theirs`');
      expect(body).not.toContain('still had unresolved conflicts');
      expect(body).not.toContain('committed verbatim');
    });

    it('should list unresolved files when the `theirs` retry still failed on some files', () => {
      const body = getPullRequestBody({
        options: createOptions({ conflictResolution: 'theirs' }),
        commits,
        targetBranch: '7.x',
        hasAnyCommitWithConflicts: true,
        unresolvedFiles: ['la-liga.md', 'premier-league.md'],
      });

      expect(body).toContain('still had unresolved conflicts after the retry');
      expect(body).toContain('`la-liga.md`');
      expect(body).toContain('`premier-league.md`');
    });

    it('should describe checked-in markers when conflictResolution is "commit"', () => {
      const body = getPullRequestBody({
        options: createOptions({ conflictResolution: 'commit' }),
        commits,
        targetBranch: '7.x',
        hasAnyCommitWithConflicts: true,
        unresolvedFiles: [],
      });

      expect(body).toContain('conflict markers committed verbatim');
      expect(body).toContain("`conflictResolution: 'commit'`");
      expect(body).toContain('resolved manually before this PR can be merged');
      // Must NOT claim auto-resolution — that's the opposite of what happened.
      expect(body).not.toContain('auto-resolved');
      expect(body).not.toContain('`--strategy-option=theirs`');
      // No file list when none provided.
      expect(body).not.toContain('contain committed conflict markers');
    });

    it('should list conflicted files when conflictResolution is "commit" and files are provided', () => {
      const body = getPullRequestBody({
        options: createOptions({ conflictResolution: 'commit' }),
        commits,
        targetBranch: '7.x',
        hasAnyCommitWithConflicts: true,
        unresolvedFiles: ['la-liga.md', 'premier-league.md'],
      });

      expect(body).toContain(
        'The following files contain committed conflict markers:',
      );
      expect(body).toContain('`la-liga.md`');
      expect(body).toContain('`premier-league.md`');
      // Should not borrow the theirs-mode trailer wording.
      expect(body).not.toContain(
        'still had unresolved conflicts after the retry',
      );
    });
  });

  describe('when the description exceeds the maximum length', () => {
    // a squashed commit message contains the entire description of the source pull request
    const longMessage = `Fix the thing (#55)\n\n${'A very long description. '.repeat(2000)}`;

    const commitsWithLongMessages = [
      createCommit({
        sourceBranch: 'main',
        sourceCommit: { sha: 'acbcdef', message: longMessage },
        sourcePullRequest: {
          number: 55,
          url: 'https://github.com/elastic/kibana/pull/55',
          mergeCommit: { sha: 'acbcdef', message: longMessage },
        },
        targetPullRequestStates: [],
      }),
    ];

    const shortCommits = commits.map((commit) => ({
      ...commit,
      targetPullRequestStates: [],
    }));

    // the template used by Kibana
    const prDescription =
      '{defaultPrDescription}\n\n<!--BACKPORT {commits} BACKPORT-->';

    it('is not changed when it fits', () => {
      const body = getPullRequestBody({
        options: createOptions({ prDescription }),
        commits,
        targetBranch: '7.x',
      });

      expect(body).not.toContain('truncated');
      expect(body).toContain('"message":"My commit message (#55)"');
    });

    it('keeps only the first line of the commit messages, so the JSON stays valid', () => {
      const body = getPullRequestBody({
        options: createOptions({ prDescription }),
        commits: commitsWithLongMessages,
        targetBranch: '7.x',
      });

      expect(body.length).toBeLessThanOrEqual(MAX_PULL_REQUEST_BODY_LENGTH);
      expect(body).not.toContain('truncated');

      const json = /<!--BACKPORT (.*?) BACKPORT-->/s.exec(body)?.[1];
      expect(JSON.parse(json!)).toEqual([
        {
          author: { name: 'Test User', email: 'test@example.com' },
          sourceBranch: 'main',
          sourceCommit: {
            committedDate: '2021-01-01T00:00:00Z',
            sha: 'acbcdef',
            message: 'Fix the thing (#55)',
          },
          sourcePullRequest: {
            number: 55,
            title: 'My pull request',
            labels: [],
            url: 'https://github.com/elastic/kibana/pull/55',
            mergeCommit: { sha: 'acbcdef', message: 'Fix the thing (#55)' },
          },
          suggestedTargetBranches: [],
          targetPullRequestStates: [],
        },
      ]);
    });

    it('also shortens the messages of the target pull requests', () => {
      // Kibana maps a label to the source branch, so the source commit message is listed once more.
      // The merge commit of a backport that was already merged has the same long message.
      const body = getPullRequestBody({
        options: createOptions({ prDescription }),
        commits: [
          {
            ...commitsWithLongMessages[0],
            targetPullRequestStates: [
              {
                branch: 'main',
                label: 'v9.0.0',
                branchLabelMappingKey: '^v9.0.0$',
                state: 'MERGED',
                isSourceBranch: true,
                mergeCommit: { sha: 'acbcdef', message: longMessage },
              },
              {
                branch: '8.x',
                state: 'MERGED',
                number: 56,
                url: 'https://github.com/elastic/kibana/pull/56',
                mergeCommit: { sha: 'fedcba', message: `[8.x] ${longMessage}` },
              },
              {
                branch: '7.x',
                label: 'v7.17.0',
                branchLabelMappingKey: '^v7.17.0$',
                state: 'NOT_CREATED',
                isSourceBranch: false,
              },
            ],
          },
        ],
        targetBranch: '7.x',
      });

      expect(body).not.toContain('truncated');
      expect(body).not.toContain('A very long description.');

      const json = /<!--BACKPORT (.*?) BACKPORT-->/s.exec(body)?.[1];
      expect(JSON.parse(json!)[0].targetPullRequestStates).toEqual([
        {
          branch: 'main',
          label: 'v9.0.0',
          branchLabelMappingKey: '^v9.0.0$',
          state: 'MERGED',
          isSourceBranch: true,
          mergeCommit: { sha: 'acbcdef', message: 'Fix the thing (#55)' },
        },
        {
          branch: '8.x',
          state: 'MERGED',
          number: 56,
          url: 'https://github.com/elastic/kibana/pull/56',
          mergeCommit: { sha: 'fedcba', message: '[8.x] Fix the thing (#55)' },
        },
        {
          branch: '7.x',
          label: 'v7.17.0',
          branchLabelMappingKey: '^v7.17.0$',
          state: 'NOT_CREATED',
          isSourceBranch: false,
        },
      ]);
    });

    it('does not modify the commits that were passed in', () => {
      getPullRequestBody({
        options: createOptions({ prDescription }),
        commits: commitsWithLongMessages,
        targetBranch: '7.x',
      });

      expect(commitsWithLongMessages[0].sourceCommit.message).toBe(longMessage);
    });

    describe('when it is still too long', () => {
      const longText = 'This template is very long. '.repeat(3000);

      it('truncates the description and adds a note', () => {
        const body = getPullRequestBody({
          options: createOptions({ prDescription: longText }),
          commits: shortCommits,
          targetBranch: '7.x',
        });

        expect(body.length).toBeLessThanOrEqual(MAX_PULL_REQUEST_BODY_LENGTH);
        expect(body.length).toBeGreaterThan(MAX_PULL_REQUEST_BODY_LENGTH - 50);
        expect(body.startsWith('This template is very long. ')).toBe(true);
        expect(
          body.endsWith(
            '\n\n---\n**Note:** This description was truncated because it exceeded the maximum length of a pull request description.',
          ),
        ).toBe(true);
      });

      it('keeps the conflict note', () => {
        const body = getPullRequestBody({
          options: createOptions({
            prDescription: longText,
            conflictResolution: 'commit',
          }),
          commits: shortCommits,
          targetBranch: '7.x',
          hasAnyCommitWithConflicts: true,
          unresolvedFiles: ['la-liga.md'],
        });

        expect(body.length).toBeLessThanOrEqual(MAX_PULL_REQUEST_BODY_LENGTH);
        expect(body).toContain('This description was truncated');
        expect(
          body.endsWith(
            'The following files contain committed conflict markers:\n - `la-liga.md`',
          ),
        ).toBe(true);
      });

      it('removes a comment that would be cut off, instead of leaving it open', () => {
        const body = getPullRequestBody({
          options: createOptions({
            prDescription: `Visible text\n\n<!--BACKPORT ${longText} BACKPORT-->`,
          }),
          commits: shortCommits,
          targetBranch: '7.x',
        });

        expect(body).toBe(
          'Visible text\n\n---\n**Note:** This description was truncated because it exceeded the maximum length of a pull request description.',
        );
      });

      it('does not split an emoji', () => {
        // the cut-off point is in the middle of the last emoji
        const prefixLength =
          MAX_PULL_REQUEST_BODY_LENGTH - TRUNCATION_NOTE_LENGTH - 1;
        const body = getPullRequestBody({
          options: createOptions({
            prDescription: `${'a'.repeat(prefixLength)}💚${'b'.repeat(200)}`,
          }),
          commits: shortCommits,
          targetBranch: '7.x',
        });

        expect(body.isWellFormed()).toBe(true);
        expect(body.startsWith(`${'a'.repeat(prefixLength)}\n\n---`)).toBe(
          true,
        );
      });
    });
  });
});
