import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createLogger } from './logger';

let dir: string;
let logFile: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'showroom-log-'));
  logFile = join(dir, 'showroom.log');
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('createLogger', () => {
  it('writes an info line with a timestamp', () => {
    createLogger(logFile).info('database opened');
    expect(readFileSync(logFile, 'utf8')).toMatch(
      /^\d{4}-\d{2}-\d{2}T[\d:.]+Z INFO database opened$/m,
    );
  });

  it('writes an error with its message', () => {
    createLogger(logFile).error('save failed', new Error('disk full'));
    const contents = readFileSync(logFile, 'utf8');

    expect(contents).toContain('ERROR save failed');
    expect(contents).toContain('disk full');
  });

  it('handles a thrown value that is not an Error', () => {
    createLogger(logFile).error('odd failure', 'just a string');
    expect(readFileSync(logFile, 'utf8')).toContain('just a string');
  });

  it('appends rather than replacing', () => {
    const log = createLogger(logFile);
    log.info('first');
    log.info('second');

    const lines = readFileSync(logFile, 'utf8').trim().split('\n');
    expect(lines).toHaveLength(2);
  });

  it('rotates once the file passes its size limit', () => {
    const log = createLogger(logFile, 200);
    for (let i = 0; i < 20; i += 1) {
      log.info(`line number ${i} with enough text to push past the limit`);
    }

    expect(existsSync(`${logFile}.1`)).toBe(true);
    expect(readFileSync(logFile, 'utf8').length).toBeLessThan(400);
  });

  it('exposes its path so errors can tell the user where to look', () => {
    expect(createLogger(logFile).file).toBe(logFile);
  });
});
