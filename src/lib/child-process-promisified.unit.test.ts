import { SpawnError, spawnPromise } from './child-process-promisified.js';

// runs a script in a real node process
function runNode(script: string) {
  return spawnPromise(process.execPath, ['-e', script], process.cwd());
}

describe('spawnPromise', () => {
  it('resolves with stdout and stderr', async () => {
    const res = await runNode(
      `process.stdout.write('my stdout'); process.stderr.write('my stderr');`,
    );

    expect(res).toMatchObject({
      code: 0,
      stdout: 'my stdout',
      stderr: 'my stderr',
    });
  });

  it('rejects with a SpawnError when the exit code is non-zero', async () => {
    const promise = runNode(
      `process.stdout.write('my stdout'); process.stderr.write('my stderr'); process.exit(3);`,
    );

    await expect(promise).rejects.toBeInstanceOf(SpawnError);
    await expect(promise).rejects.toMatchObject({
      context: { code: 3, stdout: 'my stdout', stderr: 'my stderr' },
    });
  });

  it('keeps multi-byte characters intact when they are split across chunks', async () => {
    // "ø" is encoded as the two bytes 0xC3 0xB8. They are written as separate chunks
    const res = await runNode(
      `process.stdout.write(Buffer.from([0x66, 0xc3]));
       setTimeout(() => process.stdout.write(Buffer.from([0xb8, 0x6f])), 100);`,
    );

    expect(res.stdout).toBe('føo');
  });
});
