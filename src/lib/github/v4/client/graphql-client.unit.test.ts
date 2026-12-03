import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Writable } from 'node:stream';
import winston, { format } from 'winston';
import {
  cleanupFetchMock,
  mockGraphqlRequest,
  setupFetchMock,
} from '../../../../test/helpers/mock-fetch.js';
import { initLogger } from '../../../logger.js';
import { fetchAuthorId } from '../fetch-author-id.js';

// Use the real logger: the log entries are read by consumers, e.g. kibana-github-actions reports every error entry as an error annotation
vi.unmock('../../../logger.js');

const githubApiBaseUrlV4 = 'http://localhost/graphql';

describe('graphqlRequest logging', () => {
  let logDir: string;
  let logEntries: () => Promise<Record<string, unknown>[]>;

  beforeEach(() => {
    setupFetchMock();

    // the entries are captured as the file transport would write them, without writing a file
    logDir = fs.mkdtempSync(path.join(os.tmpdir(), 'backport-log-'));
    const logger = initLogger({
      interactive: false,
      logFilePath: path.join(logDir, 'backport.log'),
    });
    const lines: string[] = [];
    logger.clear();
    logger.add(
      new winston.transports.Stream({
        stream: new Writable({
          write(chunk, _encoding, callback) {
            lines.push(chunk.toString());
            callback();
          },
        }),
        format: format.json(),
      }),
    );

    logEntries = async () => {
      // the logger passes entries to its transports asynchronously
      await new Promise((resolve) => setImmediate(resolve));
      return lines
        .map((line) => JSON.parse(line))
        .filter((entry) => entry.level !== 'verbose');
    };
  });

  afterEach(() => {
    cleanupFetchMock();
    fs.rmSync(logDir, { recursive: true, force: true });
  });

  it('includes the GraphQL error in the message of the log entry', async () => {
    mockGraphqlRequest({
      operationName: 'AuthorId',
      body: {
        errors: [
          {
            type: 'NOT_FOUND',
            message: "Could not resolve to a User with the login of 'foo'.",
          },
        ],
      },
    });

    await expect(
      fetchAuthorId({
        githubApiBaseUrlV4,
        githubToken: 'my-token',
        author: 'foo',
      }),
    ).rejects.toThrow('Could not resolve to a User');

    expect(await logEntries()).toEqual([
      {
        level: 'error',
        message:
          "GraphQL Error: [GraphQL] Could not resolve to a User with the login of 'foo'.",
        metadata: {},
        timestamp: expect.any(String),
      },
    ]);
  });
});
