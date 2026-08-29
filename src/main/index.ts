import { app, BrowserWindow, dialog } from 'electron';
import { join } from 'node:path';
import { mkdirSync } from 'node:fs';
import { appPaths } from './paths';
import { createLogger, type Logger } from './logger';
import { openDatabase, type Db } from './db/connection';
import { runMigrations } from './db/migrations';
import { seedDefaultSettings } from './repositories/settings';
import { registerIpcHandlers } from './ipc';
import { claimSingleInstance } from './singleInstance';
import { createFatalHandler } from './fatal';

// package.json's "name" is the npm/dev-only identifier ("danyal_bacha"), and
// Electron would otherwise use it for the userData folder too. Naming the app
// here fixes that folder to "Showroom" — but a *dev* run must not land in the
// same one: an installed copy and `npm run dev` would then fight over one
// SQLite file and one Chromium cache ("Unable to move the cache: Access is
// denied") whenever both are open. Dev gets its own folder instead.
app.setName(app.isPackaged ? 'Showroom' : 'Showroom Dev');

// Must follow setName: Electron keys the single-instance lock on the userData
// folder, so naming the app first is what keeps a dev run from being turned
// away by an installed copy that happens to be open.
const isPrimary = claimSingleInstance(app, () => BrowserWindow.getAllWindows());

const isDev = !app.isPackaged;

let db: Db;
let logger: Logger;

// `logger` and `db` are assigned during startup, so every dependency reads them
// through a closure at the moment of the fault rather than capturing an
// undefined here at module load — a crash before startDatabase still logs what
// it can and still stops the app.
const fatal = createFatalHandler({
  isReady: () => app.isReady(),
  showErrorBox: (title, content) => dialog.showErrorBox(title, content),
  exit: (code) => app.exit(code),
  log: (message, err) => logger?.error(message, err),
  logFile: () => logger?.file,
  closeDatabase: () => db?.close(),
});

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

  // Both of these were bare `void` calls. Now that an unhandled rejection ends
  // the app, each needs a real answer for what a failed load means.
  if (isDev) {
    // Vite not up yet is the ordinary case, and it is not fatal — reloading
    // once the dev server arrives is all it takes.
    window.loadURL('http://localhost:5173').catch((err: unknown) => {
      logger?.error('renderer could not load from the dev server', err);
      dialog.showErrorBox(
        'Dev server not running',
        'The window could not load http://localhost:5173.\n\n' +
          'Start Vite, then reload the window with Ctrl+R.',
      );
    });
  } else {
    // In a packaged app there is no second chance: a renderer that will not
    // load is a window that stays blank for good.
    window
      .loadFile(join(__dirname, '../renderer/index.html'))
      .catch((err: unknown) => fatal('renderer could not load', err));
  }
}

// A second copy has already been told to quit; opening the database in it would
// put two live handles on one file, which is what a restore cannot survive.
if (isPrimary) {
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
    // A throw from inside that catch — showErrorBox or quit failing — would
    // otherwise surface as an unlabelled unhandled rejection.
  }).catch((err: unknown) => fatal('startup failed', err));

  app.on('window-all-closed', () => {
    db?.close();
    app.quit();
  });
}

// A rejected promise nobody handled used to reach nothing at all here. Both
// routes are fatal: Node's own default is to crash on an unhandled rejection,
// and this process holds the only database handle.
process.on('uncaughtException', (err) => fatal('uncaught exception', err));
process.on('unhandledRejection', (reason) => fatal('unhandled rejection', reason));
