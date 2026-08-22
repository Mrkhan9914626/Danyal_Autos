import { appendFileSync, mkdirSync, renameSync, statSync, existsSync } from 'node:fs';
import { dirname } from 'node:path';

const DEFAULT_MAX_BYTES = 2 * 1024 * 1024;

export interface Logger {
  info(message: string): void;
  error(message: string, err?: unknown): void;
  file: string;
}

function describe(err: unknown): string {
  if (err instanceof Error) {
    return `${err.message}\n${err.stack ?? ''}`;
  }
  return String(err);
}

export function createLogger(logFile: string, maxBytes = DEFAULT_MAX_BYTES): Logger {
  mkdirSync(dirname(logFile), { recursive: true });

  function rotateIfNeeded(): void {
    if (existsSync(logFile) && statSync(logFile).size > maxBytes) {
      renameSync(logFile, `${logFile}.1`);
    }
  }

  function write(level: string, text: string): void {
    rotateIfNeeded();
    appendFileSync(logFile, `${new Date().toISOString()} ${level} ${text}\n`, 'utf8');
  }

  return {
    info: (message) => write('INFO', message),
    error: (message, err) =>
      write('ERROR', err === undefined ? message : `${message}: ${describe(err)}`),
    file: logFile,
  };
}
