import { app, BrowserWindow, dialog } from 'electron';
import { join } from 'node:path';
import { mkdirSync } from 'node:fs';
import { appPaths } from './paths';
import { createLogger, type Logger } from './logger';
import { openDatabase, type Db } from './db/connection';
import { runMigrations } from './db/migrations';
import { seedDefaultSettings } from './repositories/settings';
import { registerIpcHandlers } from './ipc';

const isDev = !app.isPackaged;

let db: Db;
let logger: Logger;

function startDatabase(): void {
  const paths = appPaths(app.getPath('userData'));
  mkdirSync(paths.dataDir, { recursive: true });

  logger = createLogger(paths.logFile);
  db = openDatabase(paths.dbFile);

  // Migrations run in a transaction; a failure rolls back rather than
  // leaving a half-migrated database.
  runMigrations(db);
  seedDefaultSettings(db);
  logger.info(`database ready at ${paths.dbFile}`);

  registerIpcHandlers({ db, paths, logger });
}

function createWindow(): void {
  const window = new BrowserWindow({
    width: 1400,
    height: 900,
    show: false,
    webPreferences: {
      preload: join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  window.once('ready-to-show', () => window.show());

  if (isDev) {
    void window.loadURL('http://localhost:5173');
  } else {
    void window.loadFile(join(__dirname, '../renderer/index.html'));
  }
}

app.whenReady().then(() => {
  try {
    startDatabase();
    createWindow();
  } catch (err) {
    const where = logger?.file ?? 'the application data folder';
    logger?.error('startup failed', err);
    dialog.showErrorBox(
      'Showroom could not start',
      `${err instanceof Error ? err.message : String(err)}\n\nDetails were written to:\n${where}`,
    );
    app.quit();
  }
});

app.on('window-all-closed', () => {
  db?.close();
  app.quit();
});

process.on('uncaughtException', (err) => {
  logger?.error('uncaught exception', err);
  dialog.showErrorBox(
    'Something went wrong',
    `${err.message}\n\nDetails were written to:\n${logger?.file ?? 'the log file'}`,
  );
});
