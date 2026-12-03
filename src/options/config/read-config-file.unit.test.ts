import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Mock } from 'vitest';
import { consoleLog, logger } from '../../lib/logger.js';
import { parseConfigFile, readConfigFile } from './read-config-file.js';

describe('readConfigFile', () => {
  let dir: string;
  let filepath: string;

  // the logger is mocked for all tests
  function getWarnings() {
    const { spy } = logger as unknown as { spy: Mock<(msg: string) => void> };
    return spy.mock.calls
      .map(([message]) => message)
      .filter((message) => message.startsWith('[WARN]'));
  }

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'backport-config-'));
    filepath = path.join(dir, '.backportrc.json');
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('warns about unknown options and still reads the config', async () => {
    fs.writeFileSync(
      filepath,
      JSON.stringify({
        repoOwner: 'elastic',
        targetBranchChoice: ['8.x'],
        autoMerges: true,
      }),
    );

    const config = await readConfigFile(filepath);

    expect(config.repoOwner).toBe('elastic');
    const message = `"${filepath}" contains unknown options, which are ignored: "targetBranchChoice", "autoMerges". See the available options: https://github.com/sorenlouv/backport/blob/main/docs/configuration.md#options-reference`;
    expect(getWarnings()).toEqual([`[WARN] ${message}`]);
    expect(consoleLog).toHaveBeenCalledWith(message);
  });

  it('does not warn about deprecated options as unknown', async () => {
    fs.writeFileSync(
      filepath,
      JSON.stringify({ upstream: 'elastic/kibana', labels: ['backport'] }),
    );

    await readConfigFile(filepath);

    expect(getWarnings()).toEqual([
      '[WARN] "upstream" is deprecated. Use "repoOwner/repoName" instead.',
      '[WARN] "labels" is deprecated. Use "targetPRLabels" instead.',
    ]);
  });

  it('does not warn when all options are known', async () => {
    fs.writeFileSync(
      filepath,
      `{
        // comments are allowed
        "repoOwner": "elastic",
        "repoName": "kibana",
        "targetBranchChoices": ["8.x"],
        "branchLabelMapping": { "^backport-to-8.x$": "8.x" }
      }`,
    );

    await readConfigFile(filepath);

    expect(getWarnings()).toEqual([]);
    expect(consoleLog).not.toHaveBeenCalled();
  });
});

describe('parseConfigFile', () => {
  describe('personal access token', () => {
    it('should read githubToken', () => {
      const config = parseConfigFile('{ "githubToken": "my-github-token" }');
      expect(config.githubToken).toEqual('my-github-token');
    });

    it('should map accessToken to githubToken', () => {
      const config = parseConfigFile('{ "accessToken": "my-access-token" }');
      expect(config.githubToken).toEqual('my-access-token');
    });

    it('should prefer githubToken over accessToken if both are present in global config', () => {
      const config = parseConfigFile(
        '{ "githubToken": "my-github-token", "accessToken": "my-access-token" }',
      );
      expect(config.githubToken).toEqual('my-github-token');
      expect('accessToken' in config).toBe(false);
    });
  });

  describe('branches', () => {
    it('should map branches to targetBranchChoices', () => {
      const config = parseConfigFile('{ "branches": ["main", "staging"] }');
      expect(config.targetBranchChoices).toEqual(['main', 'staging']);
      expect('branches' in config).toBe(false);
    });
  });

  describe('upstream', () => {
    it('should map upstream to repoOwner and repoName', () => {
      const config = parseConfigFile('{ "upstream": "elastic/kibana" }');
      expect(config.repoOwner).toEqual('elastic');
      expect(config.repoName).toEqual('kibana');
      expect('upstream' in config).toBe(false);
    });
  });

  describe('labels', () => {
    it('should map labels to targetPRLabels', () => {
      const config = parseConfigFile('{ "labels": ["backport"] }');
      expect(config.targetPRLabels).toEqual(['backport']);
      expect('labels' in config).toBe(false);
    });
  });

  describe('copySourcePRReviewers', () => {
    it('should map addOriginalReviewers to copySourcePRReviewers', () => {
      const config = parseConfigFile('{ "addOriginalReviewers": true }');
      expect(config.copySourcePRReviewers).toEqual(true);
      expect('addOriginalReviewers' in config).toBe(false);
    });
  });

  describe('conflictResolution', () => {
    it('should map commitConflicts to conflictResolution: commit', () => {
      const config = parseConfigFile('{ "commitConflicts": true }');
      expect(config.conflictResolution).toEqual('commit');
      expect('commitConflicts' in config).toBe(false);
    });

    it('should map autoResolveConflictsWithTheirs to conflictResolution: theirs', () => {
      const config = parseConfigFile(
        '{ "autoResolveConflictsWithTheirs": true }',
      );
      expect(config.conflictResolution).toEqual('theirs');
      expect('autoResolveConflictsWithTheirs' in config).toBe(false);
    });

    it('should prefer theirs if both autoResolveConflictsWithTheirs and commitConflicts are present', () => {
      const config = parseConfigFile(
        '{ "autoResolveConflictsWithTheirs": true, "commitConflicts": true }',
      );
      expect(config.conflictResolution).toEqual('theirs');
    });

    it('should not map if conflictResolution is already present', () => {
      const config = parseConfigFile(
        '{ "conflictResolution": "abort", "commitConflicts": true }',
      );
      expect(config.conflictResolution).toEqual('abort');
    });
  });

  describe('renamed cli arguments', () => {
    it('should map maxNumber to maxCount', () => {
      const config = parseConfigFile('{ "maxNumber": 20 }');
      expect(config.maxCount).toEqual(20);
      expect('maxNumber' in config).toBe(false);
    });

    it('should map prFilter to prQuery', () => {
      const config = parseConfigFile('{ "prFilter": "is:pr" }');
      expect(config.prQuery).toEqual('is:pr');
      expect('prFilter' in config).toBe(false);
    });

    it('should map dateSince and dateUntil', () => {
      const config = parseConfigFile(
        '{ "dateSince": "2020", "dateUntil": "2021" }',
      );
      expect(config.since).toEqual('2020');
      expect(config.until).toEqual('2021');
      expect('dateSince' in config).toBe(false);
      expect('dateUntil' in config).toBe(false);
    });

    it('should map dir to workdir', () => {
      const config = parseConfigFile('{ "dir": "/tmp" }');
      expect(config.workdir).toEqual('/tmp');
      expect('dir' in config).toBe(false);
    });

    it('should map cherrypickRef to cherryPickRef', () => {
      const config = parseConfigFile('{ "cherrypickRef": false }');
      expect(config.cherryPickRef).toEqual(false);
      expect('cherrypickRef' in config).toBe(false);
    });

    it('should map details to verbose', () => {
      const config = parseConfigFile('{ "details": true }');
      expect(config.verbose).toEqual(true);
      expect('details' in config).toBe(false);
    });
  });

  describe('all', () => {
    it('should map all: true to author: null', () => {
      const config = parseConfigFile('{ "all": true }');
      expect(config.author).toEqual(null);
      expect('all' in config).toBe(false);
    });

    it('should map all: false to leave author undefined', () => {
      const config = parseConfigFile('{ "all": false }');
      expect(config.author).toBeUndefined();
      expect('all' in config).toBe(false);
    });
  });
});
