import { execSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Integration test to verify that the `bin` field in package.json exposes a working `backport` CLI.
// Strategy:
// 1. Pack the current project into a tarball (npm pack)
// 2. Create a fresh temp project and install the tarball with npm install
// 3. Assert that node_modules/.bin/backport exists and is executable
// 4. Run `backport --version` and compare output with package.json version
// 5. (Smoke) Run `backport --help` to ensure it exits 0 (no interactive prompt)

describe('binary backport file', () => {
  let workDir: string; // consumer project
  let tarballPath: string;
  let version: string;
  let repoRoot: string;
  let binPath: string;

  vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });

  beforeAll(() => {
    repoRoot = path.resolve(import.meta.dirname, '../..');

    // read version early
    version = JSON.parse(
      fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf8'),
    ).version;

    workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'backport-bin-consumer-'));

    // pack project; npm pack outputs the tarball filename as the last line of stdout
    const tarballName = execSync('npm pack --pack-destination .', {
      cwd: repoRoot,
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'ignore'],
    })
      .trim()
      .split('\n')
      .pop()!;
    tarballPath = path.join(repoRoot, tarballName);

    // install tarball (this creates node_modules/.bin/backport symlink / shim)
    execSync(`npm install ${tarballPath}`, {
      cwd: workDir,
      stdio: 'ignore',
    });

    binPath = path.join(workDir, 'node_modules', '.bin', 'backport');
  });

  afterAll(() => {
    try {
      fs.rmSync(workDir, { recursive: true, force: true });
      if (tarballPath) fs.rmSync(tarballPath, { force: true });
    } catch {
      // ignore cleanup errors
    }
  });

  it('only publishes runtime files', () => {
    const packageDir = path.join(workDir, 'node_modules', 'backport');
    const publishedFiles = fs
      .readdirSync(packageDir, { recursive: true })
      .map((entry) => entry.toString())
      .filter((file) => !file.startsWith('node_modules'));

    // sanity check: the package was actually installed
    expect(publishedFiles).toContain(
      path.join('dist', 'src', 'entrypoint.api.js'),
    );

    const unexpectedFiles = publishedFiles.filter((file) =>
      /\.tsbuildinfo$|\.test\.|(^|[/\\])(test|mocks)([/\\]|$)|mock/i.test(file),
    );
    expect(unexpectedFiles).toEqual([]);
  });

  it('can be imported without touching the home directory', () => {
    const homeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'backport-home-'));

    try {
      // a home directory that is not writable (e.g. in a container) must not break the import
      fs.chmodSync(homeDir, 0o555);

      const res = spawnSync(
        process.execPath,
        [
          '--input-type=module',
          '--eval',
          `const { backportRun } = await import('backport'); console.log(typeof backportRun);`,
        ],
        {
          cwd: workDir,
          encoding: 'utf8',
          env: { ...process.env, HOME: homeDir, USERPROFILE: homeDir },
          timeout: 15_000,
        },
      );

      expect(res.stderr).toBe('');
      expect(res.stdout.trim()).toBe('function');
      expect(res.status).toBe(0);
      expect(fs.readdirSync(homeDir)).toEqual([]);
    } finally {
      fs.chmodSync(homeDir, 0o755);
      fs.rmSync(homeDir, { recursive: true, force: true });
    }
  });

  it('creates the CLI binary in node_modules/.bin', () => {
    expect(fs.existsSync(binPath)).toBe(true);
    const stat = fs.statSync(binPath);
    // at least one execute bit set (symlink or wrapper script)
    expect((stat.mode & 0o111) !== 0).toBe(true);
  });

  it('reports correct version with --version', () => {
    const res = spawnSync(binPath, ['--version'], {
      cwd: workDir,
      encoding: 'utf8',
      env: { ...process.env, CI: 'true' },
      shell: false,
      timeout: 15_000,
    });
    if (res.error) throw res.error;
    expect(res.status).toBe(0);
    expect(res.stdout.trim()).toBe(version);
  });

  // A bundle (e.g. ncc in backport-github-action) does not include backport's package.json.
  // The version is written into the status comment, and was "unknown" when it was read from package.json at runtime.
  it('knows its version without its package.json', () => {
    const relocatedDir = path.join(workDir, 'relocated');
    fs.cpSync(
      path.join(workDir, 'node_modules', 'backport', 'dist'),
      path.join(relocatedDir, 'dist'),
      { recursive: true },
    );
    // the published files are ESM
    fs.writeFileSync(
      path.join(relocatedDir, 'package.json'),
      JSON.stringify({ type: 'module' }),
    );

    const res = spawnSync(
      process.execPath,
      [
        '--input-type=module',
        '--eval',
        `const { getPackageVersion } = await import('./relocated/dist/src/utils/package-version.js'); console.log(getPackageVersion());`,
      ],
      { cwd: workDir, encoding: 'utf8', timeout: 15_000 },
    );

    expect(res.stderr).toBe('');
    expect(res.stdout.trim()).toBe(version);
  });

  it('shows help with --help (smoke test)', () => {
    const res = spawnSync(binPath, ['--help'], {
      cwd: workDir,
      encoding: 'utf8',
      env: { ...process.env, CI: 'true' },
      shell: false,
      timeout: 15_000,
    });
    if (res.error) throw res.error;
    expect(res.status).toBe(0);
    // Basic sanity: Should mention backport or usage
    expect(res.stdout.toLowerCase()).toContain('backport');
  });
});
