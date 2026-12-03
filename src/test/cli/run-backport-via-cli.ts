import type { ChildProcessWithoutNullStreams } from 'node:child_process';
import { spawn } from 'node:child_process';
import path from 'node:path';
import stripAnsi from 'strip-ansi';
import { FIXTURE_AUTHOR } from '../helpers/github-user.js';
import {
  getSandboxPath,
  resetSandbox,
  SANDBOX_PATH,
} from '../helpers/sandbox.js';

const tsxBinary = path.resolve('./node_modules/.bin/tsx');
const entrypointFile = path.resolve('./src/entrypoint.cli.ts');

vi.setConfig({ testTimeout: 15_000 });

// Track all spawned processes so they can be cleaned up if the test worker exits
const activeProcesses = new Set<ChildProcessWithoutNullStreams>();

afterAll(() => {
  for (const proc of activeProcesses) {
    if (!proc.killed) {
      proc.kill('SIGKILL');
    }
  }
  activeProcesses.clear();
});

type RunBackportOptions = {
  /** How long to wait for the process to exit, or for `waitForString`. Keep it below the test's timeout so a failure includes the output. */
  timeoutSeconds?: number;
  showOra?: boolean;
  waitForString?: string;
  cwd?: string;
  keepAlive?: boolean;
};

/**
 * Runs the backport CLI in a subprocess.
 * Unless the args contain `--author` or `--all`, commits are filtered by the author of the fixture repos (`--author=sorenlouv`)
 * instead of by the user the GITHUB_TOKEN belongs to, so the output does not depend on whose token runs the tests.
 */
export async function runBackportViaCli(
  backportArgs: string[],
  runBackportOptions: RunBackportOptions = {},
) {
  const chunks = '';
  const randomString = Math.random().toString(36).slice(2);
  const sandboxPath = getSandboxPath({
    filename: import.meta.filename,
    specname: randomString,
  });
  await resetSandbox(sandboxPath);

  const cmdArgs = [
    entrypointFile,
    `--log-file-path=${SANDBOX_PATH}/backport.log`,
    ...(backportArgs.some((arg) => arg.includes('--dir'))
      ? []
      : [`--dir=${sandboxPath}`]),
    ...(backportArgs.some((arg) => /^(--author|--all$|-a$)/.test(arg))
      ? []
      : [`--author=${FIXTURE_AUTHOR}`]),
    ...backportArgs,
  ];

  const proc = spawn(tsxBinary, cmdArgs, { cwd: runBackportOptions.cwd });
  activeProcesses.add(proc);
  proc.on('exit', () => activeProcesses.delete(proc));
  return getPromise(proc, runBackportOptions, cmdArgs, chunks);
}

const keyCodeMap = {
  down: '\u{1B}[B',
  up: '\u{1B}[A',
  enter: '\r',
};
type KeyCode = keyof typeof keyCodeMap;

function getPromise(
  proc: ChildProcessWithoutNullStreams,
  runBackportOptions: RunBackportOptions,
  cmdArgs: string[],
  chunks: string,
) {
  if (proc.killed) {
    throw new Error(
      'Process is already killed. Did you forget `keepAlive: true`?',
    );
  }

  const {
    timeoutSeconds = 10,
    waitForString,
    showOra,
    keepAlive,
  } = runBackportOptions;

  const promise = new Promise<{
    output: string;
    code: number | null;
    keypress: (
      keyCode: KeyCode,
      runBackportOptions?: RunBackportOptions,
    ) => Promise<{ output: string }>;
  }>((resolve, reject) => {
    // a hard limit, counted from when the process started (or the key was pressed)
    const timeout = setTimeout(() => {
      const formattedChunks = formatChunk(chunks);
      const cmd = [tsxBinary, ...cmdArgs.map(redactToken)].join(' ');
      reject(
        new Error(
          waitForString
            ? `Expectation '${waitForString}' not found within ${timeoutSeconds} seconds in:\n\n${formattedChunks}\n\nCommand: ${cmd}`
            : `Process did not complete within ${timeoutSeconds} seconds. Received:\n${formattedChunks}\n\nCommand: ${cmd}`,
        ),
      );
    }, timeoutSeconds * 1000);

    function formatChunk(data: string) {
      return stripAnsi(data).trim();
    }

    function keypress(
      keyCode: KeyCode,
      runBackportOptions: RunBackportOptions = {},
    ) {
      const p = getPromise(proc, runBackportOptions, cmdArgs, chunks);
      proc.stdin.write(keyCodeMap[keyCode]);
      return p;
    }

    // No encoding is set on the streams, so chunks arrive as Buffers
    const onChunk = (data: Buffer) => {
      const chunk = data.toString();
      chunks += chunk;

      if (!waitForString || !formatChunk(chunk).includes(waitForString)) {
        return;
      }

      clearTimeout(timeout);
      resolve({ output: formatChunk(chunks), code: null, keypress });
    };

    proc.on('exit', (code) => {
      clearTimeout(timeout);
      if (waitForString) {
        reject(
          new Error(
            `runBackportViaCli exited before finding: ${waitForString}. Output: ${formatChunk(
              chunks,
            )}`,
          ),
        );
      } else {
        resolve({ output: formatChunk(chunks), code, keypress });
      }
    });

    proc.stdout.on('data', (chunk: Buffer) => {
      onChunk(chunk);
    });

    // ora (loading spinner) is redirected to stderr
    proc.stderr.on('data', (chunk: Buffer) => {
      if (showOra) {
        onChunk(chunk);
      }
    });

    proc.on('error', (err) => {
      clearTimeout(timeout);
      reject(new Error(`runBackportViaCli failed with: ${err}`));
    });
  });

  // an async function would turn the synchronous `proc.killed` throw above into a rejection
  return promise.finally(() => {
    if (keepAlive) {
      proc.removeAllListeners('exit');
      proc.stdout.removeAllListeners('data');
      proc.stderr.removeAllListeners('data');
      proc.removeAllListeners('error');
    } else {
      proc.kill('SIGKILL');
    }
  });
}

// keeps the token out of error messages
function redactToken(arg: string) {
  return arg.replace(/^(--(github|access)-token=).+$/, '$1<REDACTED>');
}
