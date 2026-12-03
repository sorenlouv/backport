import os from 'node:os';
import { createOptions } from '../test/factories.js';
import { getGlobalConfigPath, getRepoPath } from './env.js';

describe('env', () => {
  beforeEach(() => {
    vi.spyOn(os, 'homedir').mockReturnValue('/myHomeDir');
  });

  describe('getGlobalConfigPath', () => {
    it('uses homedir when no argument is given', () => {
      expect(getGlobalConfigPath()).toBe('/myHomeDir/.backport/config.json');
    });

    it('uses custom config when given', () => {
      expect(getGlobalConfigPath('/my/path/to/global/config.json')).toBe(
        '/my/path/to/global/config.json',
      );
    });
  });

  it('getRepoPath', () => {
    expect(
      getRepoPath(
        createOptions({
          repoOwner: 'elastic',
          repoName: 'kibana',
        }),
      ),
    ).toBe('/myHomeDir/.backport/repositories/elastic/kibana');
  });
});
