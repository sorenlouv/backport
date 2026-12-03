import winston, { format } from 'winston';
import { getLogfilePath } from './env.js';
import {
  githubTokenReplacer,
  redactGithubToken,
  setGithubToken,
} from './redact-github-token.js';

// Nothing is logged until `initLogger` is called.
// The file transports create the `~/.backport` folder and the log files when they are constructed.
// Doing that here would make it a side effect of importing the module, which fails if the home directory is not writable.
export let logger = winston.createLogger({ silent: true });

let _interactive: boolean;

export function initLogger({
  interactive,
  githubToken,
  logFilePath,
}: {
  interactive: boolean;
  githubToken?: string;
  logFilePath?: string;
}) {
  if (githubToken) {
    setGithubToken(githubToken);
  }
  _interactive = interactive;

  logger = winston.createLogger({
    format: format.combine(
      format.timestamp({ format: 'YYYY-MM-DD HH:mm:ss' }),
      // Format the metadata object
      format.metadata({
        fillExcept: ['message', 'level', 'timestamp', 'label'],
      }),
    ),
    transports: logFilePath
      ? [fileTransport({ logLevel: 'debug', logFilePath })]
      : [
          fileTransport({ logLevel: 'info' }),
          fileTransport({ logLevel: 'debug' }),
        ],
  });

  return logger;
}

function fileTransport({
  logFilePath,
  logLevel,
}: {
  logFilePath?: string;
  logLevel: LogLevel;
}) {
  return new winston.transports.File({
    filename: getLogfilePath({ logFilePath, logLevel }),
    level: logLevel,
    format: format.json({ replacer: githubTokenReplacer }),
  });
}

// wrapper around console.log
export function consoleLog(message: string) {
  if (_interactive) {
    console.log(redactGithubToken(message));
  }
}

export type LogLevel = 'error' | 'warn' | 'info' | 'verbose' | 'debug';
