import { join } from 'node:path';

export interface AppPaths {
  dataDir: string;
  dbFile: string;
  imagesDir: string;
  logFile: string;
}

/**
 * Everything the showroom owns lives under one directory, so a backup is a
 * copy of this folder and nothing else.
 */
export function appPaths(userDataDir: string): AppPaths {
  const dataDir = join(userDataDir, 'showroom-data');
  return {
    dataDir,
    dbFile: join(dataDir, 'showroom.db'),
    imagesDir: join(dataDir, 'images'),
    logFile: join(dataDir, 'showroom.log'),
  };
}
