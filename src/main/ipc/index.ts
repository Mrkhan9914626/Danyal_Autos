import { app, dialog, ipcMain } from 'electron';
import type { ZodType } from 'zod';
import { ZodError } from 'zod';
import type { Db } from '../db/connection';
import type { AppPaths } from '../paths';
import type { Logger } from '../logger';
import * as schemas from './schemas';
import { addMotorcycleBatch, listStock, receiveChit, removeMotorcycle } from '../services/stock';
import {
  createPerson,
  getPerson,
  updatePersonDetails,
  removePerson,
  attachCnicImage,
  listAllPeople,
  listPeopleNeedingCnicImage,
} from '../services/people';
import { createSale, receiveCustomerChit } from '../services/sales';
import { recordPayment, getAccount, searchPayableAccounts } from '../services/payments';
import { searchIndex } from '../repositories/searchIndex';
import { getAllSettings, setSetting, setManySettings } from '../repositories/settings';
import { storeCnicImage, deleteStoredImage } from '../files/images';
import { verifyOwnerPassword } from '../services/ownerPassword';
import { printReceipt } from '../printing/receipt';
import { printContract } from '../printing/contract';
import { getDashboard, getCollectionsChart } from '../services/dashboard';
import {
  listCollections,
  grantInstallmentExtension,
  extendOverdueInstallments,
  logCollectionCall,
  dismissCollectionAlert,
  getCallHistory,
} from '../services/collections';
import { getDayActivity, listCompletedSales } from '../services/activity';
import { getCustomerHistory } from '../services/customerHistory';
import { runBackup, getBackupStatus, performRestore } from '../services/backup';
import { todayLocal } from '../domain/dates';

export interface IpcContext {
  db: Db;
  paths: AppPaths;
  logger: Logger;
}

/** The showroom PC's clock is the source of "today" — never the domain layer's. */
function today(): string {
  return todayLocal();
}

function nowTimestamp(): string {
  return new Date().toISOString();
}

/**
 * A local, timezone-less instant — no trailing `Z`. `paid_at` is bucketed by
 * its own date prefix (Daily Activity, settledOn), so it has to read as the
 * showroom's own day, not a UTC one that can roll over mid-shift. A bare
 * `YYYY-MM-DDTHH:mm:ss` string is parsed back as local time by `Date`
 * (and by every screen that reformats it for display), so this stays
 * self-consistent end to end.
 */
function localTimestamp(): string {
  const d = new Date();
  const pad = (n: number, len = 2): string => String(n).padStart(len, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${pad(d.getMilliseconds(), 3)}`;
}

/** A backdated payment keeps today's real time-of-day; only the calendar date is overridden. */
function timestampOnDate(date: string): string {
  return `${date}T${localTimestamp().slice(11)}`;
}

/** Remove undefined properties from object type and runtime. */
type StripUndefined<T> = {
  [K in keyof T]: Exclude<T[K], undefined>;
};

function stripUndefined<T extends object>(obj: T): StripUndefined<T> {
  return Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined)) as StripUndefined<T>;
}

export function registerIpcHandlers(context: IpcContext): void {
  const { db, paths, logger } = context;

  function handle<T>(
    channel: string,
    schema: ZodType<T>,
    run: (payload: T) => unknown,
  ): void {
    ipcMain.handle(channel, async (_event, raw) => {
      try {
        return await run(schema.parse(raw));
      } catch (err) {
        logger.error(`ipc ${channel} failed`, err);
        if (err instanceof ZodError) {
          const custom = err.issues.find((issue) => issue.code === 'custom');
          if (custom) {
            throw new Error(custom.message);
          }
          const fields = err.issues.map((issue) => issue.path.join('.') || 'input').join(', ');
          throw new Error(`Please check these fields and try again: ${fields}.`);
        }
        throw new Error(err instanceof Error ? err.message : String(err));
      }
    });
  }

  handle('stock:list', schemas.listStockSchema, (filter) => listStock(db, stripUndefined(filter)));

  handle('stock:addBatch', schemas.addBatchSchema, ({ shared, units }) =>
    addMotorcycleBatch(db, shared, units, nowTimestamp()),
  );

  handle('stock:receiveChit', schemas.receiveChitSchema, ({ motorcycleId }) =>
    receiveChit(db, motorcycleId),
  );

  handle('stock:delete', schemas.deleteMotorcycleSchema, ({ motorcycleId, password }) => {
    verifyOwnerPassword(db, password);
    return removeMotorcycle(db, motorcycleId);
  });

  handle('people:create', schemas.createPersonSchema, (person) =>
    createPerson(db, person, nowTimestamp()),
  );

  handle('people:get', schemas.personIdSchema, ({ personId }) => getPerson(db, personId));

  handle('people:update', schemas.updatePersonSchema, ({ personId, password, ...edit }) => {
    verifyOwnerPassword(db, password);
    updatePersonDetails(db, personId, edit);
  });

  handle('people:delete', schemas.deletePersonSchema, ({ personId, password }) => {
    verifyOwnerPassword(db, password);
    const removed = removePerson(db, personId);
    if (removed.cnicFrontPath) {
      deleteStoredImage(paths.dataDir, removed.cnicFrontPath);
    }
    for (const photo of removed.strandedGuarantorPhotos) {
      deleteStoredImage(paths.dataDir, photo);
    }
  });

  handle('people:list', schemas.noPayloadSchema, () => listAllPeople(db));

  handle('people:needingImage', schemas.noPayloadSchema, () =>
    listPeopleNeedingCnicImage(db),
  );

  handle('people:attachImage', schemas.attachImageSchema, async ({ personId, bytes }) => {
    const stored = await storeCnicImage(paths.imagesDir, personId, Buffer.from(bytes));
    attachCnicImage(db, personId, stored.relativePath);
    return stored;
  });

  handle('sales:create', schemas.createSaleSchema, (input) =>
    createSale(db, stripUndefined(input), nowTimestamp()),
  );

  handle('sales:receiveCustomerChit', schemas.receiveCustomerChitSchema, ({ saleId }) =>
    receiveCustomerChit(db, saleId),
  );

  handle('payments:record', schemas.recordPaymentSchema, ({ paidOn, ...input }) =>
    recordPayment(db, { ...input, paidAt: paidOn ? timestampOnDate(paidOn) : localTimestamp() }, today()),
  );

  handle('payments:account', schemas.saleIdSchema, ({ saleId }) =>
    getAccount(db, saleId, today()),
  );

  handle('search:query', schemas.searchSchema, ({ query }) => searchIndex(db, query));

  handle('payments:searchAccounts', schemas.searchSchema, ({ query }) =>
    searchPayableAccounts(db, query),
  );

  handle('settings:getAll', schemas.noPayloadSchema, () => getAllSettings(db));

  handle('settings:set', schemas.setSettingSchema, ({ key, value }) =>
    setSetting(db, key, value),
  );

  handle('settings:setMany', schemas.setManySettingsSchema, ({ entries }) =>
    setManySettings(db, entries),
  );

  // No parent window is passed: the app only ever has the one, and Electron
  // shows an unattached dialog just fine.
  handle('settings:pickBackupFolder', schemas.noPayloadSchema, async () => {
    const result = await dialog.showOpenDialog({
      properties: ['openDirectory', 'createDirectory'],
      title: 'Choose Backup Folder',
    });
    return { path: result.canceled ? null : result.filePaths[0] };
  });

  handle('print:receipt', schemas.printReceiptSchema, ({ paymentId }) =>
    printReceipt(db, paymentId),
  );

  handle('collections:list', schemas.listCollectionsSchema, ({ dueSoonDays }) =>
    listCollections(db, today(), dueSoonDays),
  );

  handle('collections:grantExtension', schemas.grantExtensionSchema, (input) =>
    grantInstallmentExtension(db, input, today()),
  );

  handle('collections:extendOverdue', schemas.extendOverdueSchema, (input) =>
    extendOverdueInstallments(db, input, today()),
  );

  handle('collections:logCall', schemas.logCallSchema, (input) =>
    logCollectionCall(db, input, today()),
  );

  handle('collections:dismiss', schemas.dismissSchema, (input) =>
    dismissCollectionAlert(db, input, today()),
  );

  handle('collections:callHistory', schemas.saleIdSchema, ({ saleId }) =>
    getCallHistory(db, saleId),
  );

  handle('activity:day', schemas.daySchema, ({ date }) => getDayActivity(db, date));

  handle('sales:completed', schemas.noPayloadSchema, () =>
    listCompletedSales(db, today()),
  );

  handle('people:history', schemas.personIdSchema, ({ personId }) =>
    getCustomerHistory(db, personId, today()),
  );

  handle('print:contract', schemas.printContractSchema, ({ saleId }) =>
    printContract(db, paths, saleId),
  );

  handle('dashboard:get', schemas.noPayloadSchema, () => getDashboard(db, today()));

  handle('dashboard:getCollectionsChart', schemas.collectionsChartSchema, ({ mode, anchor }) =>
    getCollectionsChart(db, mode, anchor),
  );

  handle('backup:run', schemas.noPayloadSchema, () =>
    runBackup(db, paths, nowTimestamp()),
  );

  handle('backup:status', schemas.noPayloadSchema, () =>
    getBackupStatus(db, nowTimestamp()),
  );

  handle('backup:restore', schemas.restoreSchema, ({ snapshotFile }) => {
    try {
      return performRestore(paths, db, snapshotFile);
    } finally {
      // performRestore validates the backup before closing db, so a rejected
      // backup never reaches here with the handle closed. But a failure
      // *after* that close (mid file-copy, disk full) would otherwise strand
      // the app on a closed handle with no failure path back to a working
      // one — relaunching unconditionally once db is closed covers that too.
      if (!db.open) {
        app.relaunch();
        app.exit(0);
      }
    }
  });
}
