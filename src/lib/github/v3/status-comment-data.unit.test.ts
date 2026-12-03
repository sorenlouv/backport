import { defaultConfigOptions } from '../../../options/option-schema.js';
import type { ValidConfigOptions } from '../../../options/options.js';
import type { Result } from '../../run-sequentially.js';
import { getCommentBody } from './create-status-comment.js';
import {
  getStatusCommentMarker,
  parseStatusComment,
} from './status-comment-data.js';

const options: ValidConfigOptions = {
  ...defaultConfigOptions,
  author: null,
  authenticatedUsername: 'sorenlouv',
  githubToken: 'my-token',
  publishStatusCommentOnFailure: true,
  publishStatusCommentOnSuccess: true,
  repoForkOwner: 'sorenlouv',
  repoName: 'kibana',
  repoOwner: 'elastic',
  sourceBranch: 'main',
};

const results: Result[] = [
  {
    status: 'success',
    targetBranch: '8.x',
    pullRequestNumber: 101,
    pullRequestUrl: 'https://github.com/elastic/kibana/pull/101',
  },
  {
    status: 'error',
    targetBranch: '8.19',
    errorCode: 'merge-conflict-exception',
    errorMessage:
      'Commit could not be cherrypicked due to conflicts in: src/index.ts',
    errorContext: {
      code: 'merge-conflict-exception',
      conflictingFiles: ['src/index.ts'],
      commitsWithoutBackports: [],
    },
  },
  {
    status: 'error',
    targetBranch: '7.17',
    errorCode: 'unhandled-exception',
    errorMessage: 'Something unexpected happened',
  },
];

describe('parseStatusComment', () => {
  it('reads the results from a status comment', () => {
    const body = getCommentBody({
      options,
      pullNumber: 100,
      backportResponse: { commits: [], results },
    });

    expect(parseStatusComment(body!)).toEqual({
      version: 1,
      backportVersion: '1.2.3-mocked',
      sourcePullRequestNumber: 100,
      results: [
        {
          status: 'success',
          targetBranch: '8.x',
          pullRequestNumber: 101,
          pullRequestUrl: 'https://github.com/elastic/kibana/pull/101',
        },
        {
          status: 'error',
          targetBranch: '8.19',
          errorCode: 'merge-conflict-exception',
          errorMessage:
            'Commit could not be cherrypicked due to conflicts in: src/index.ts',
        },
        // the message of an unhandled exception is not shown in the comment, so it is not in the data either
        {
          status: 'error',
          targetBranch: '7.17',
          errorCode: 'unhandled-exception',
        },
      ],
    });
  });

  it('reads the error of a run that failed before a target branch was processed', () => {
    const body = getCommentBody({
      options,
      pullNumber: 100,
      backportResponse: {
        commits: [],
        results: [
          {
            status: 'error',
            errorCode: 'config-error-exception',
            errorMessage: 'Invalid config',
          },
        ],
      },
    });

    expect(parseStatusComment(body!)?.results).toEqual([
      {
        status: 'error',
        errorCode: 'config-error-exception',
        errorMessage: 'Invalid config',
      },
    ]);
  });

  it('keeps the data inside the HTML comment when a value contains `-->`', () => {
    const errorMessage = 'Branch "a-->b" <script>alert(1)</script>';
    const marker = getStatusCommentMarker({
      backportVersion: '1.2.3',
      sourcePullRequestNumber: 100,
      results: [
        {
          status: 'error',
          targetBranch: '8.x',
          errorCode: 'github-api-exception',
          errorMessage,
        },
      ],
    });

    // the only `<` and `>` are the ones of the HTML comment
    expect(marker.match(/[<>]/g)).toEqual(['<', '>']);
    expect(parseStatusComment(marker)?.results[0]).toEqual(
      expect.objectContaining({ errorMessage }),
    );
  });

  it('returns undefined when the comment has no data', () => {
    expect(
      parseStatusComment(
        '## 💚 All backports created successfully\n<!--- Backport version: 9.0.0 -->',
      ),
    ).toBeUndefined();
  });

  it('returns undefined when the data is invalid', () => {
    expect(
      parseStatusComment('<!--BACKPORT_STATUS {"version": BACKPORT_STATUS-->'),
    ).toBeUndefined();
    expect(
      parseStatusComment(
        '<!--BACKPORT_STATUS {"version":2,"results":[]} BACKPORT_STATUS-->',
      ),
    ).toBeUndefined();
  });

  it('returns undefined when the data is not closed', () => {
    expect(
      parseStatusComment(
        '<!--BACKPORT_STATUS a'.repeat(5000) + '{"version":1}',
      ),
    ).toBeUndefined();
  });

  it('is not read as the commits of a backport pull request', () => {
    const body = getCommentBody({
      options,
      pullNumber: 100,
      backportResponse: { commits: [], results },
    });

    // the pattern consumers (e.g. kibana-github-actions) use to read `<!--BACKPORT [...] BACKPORT-->` from a pull request description
    expect(body).not.toMatch(/<!--BACKPORT (.*?) BACKPORT-->/s);
  });
});
