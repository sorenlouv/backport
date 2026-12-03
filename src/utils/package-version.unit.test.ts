import fs from 'node:fs';
import path from 'node:path';

// `getPackageVersion` is mocked in `automatic-mocks.ts`, which stores the real value on `globalThis`
const packageVersion: string = (globalThis as any).__UNMOCKED_PACKAGE_VERSION__;

describe('getPackageVersion', () => {
  it('returns the version from package.json', () => {
    const packageJson = JSON.parse(
      fs.readFileSync(
        path.resolve(import.meta.dirname, '../../package.json'),
        'utf8',
      ),
    );

    expect(packageVersion).toBe(packageJson.version);
  });

  it('returns a valid semver version string', () => {
    expect(packageVersion).toMatch(/^\d+\.\d+\.\d+/);
  });
});
