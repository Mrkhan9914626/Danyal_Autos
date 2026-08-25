import { app, ipcMain } from 'electron';
import type { ZodType } from 'zod';
import { ZodError } from 'zod';
import type { Db } from '../db/connection';
import type { AppPaths } from '../paths';
import type { Logger } from '../logger';
import * as schemas from './schemas';
import { addMotorcycleBatch, listStock, receiveChit } from '../services/stock';
import {
  createPerson,
  getPerson,
  attachCnicImage,
  listAllPeople,
  listPeopleNeedingCnicImage,
} from '../services/people';
import { createSale, editMuddatInstallment } from '../services/sales';
import { recordPayment, getAccount } from '../services/payments';
import { searchIndex } from '../repositories/searchIndex';
import { getAllSettings, setSetting } from '../repositories/settings';
import { storeCnicImage } from '../files/images';
import { printReceipt } from '../printing/receipt';
import { printContract } from '../printing/contract';
import { getDashboard, getCollectionsChart } from '../services/dashboard';
import {
  listCollections,
  grantInstallmentExtension,
  logCollectionCall,
  dismissCollectionAlert,
  getCallHistory,
} from '../services/collections';
import { getDayActivity, listCompletedSales } from '../services/activity';
import { getCustomerHistory } from '../services/customerHistory';
import { runBackup, getBackupStatus, performRestore } from '../services/backup';
import { importMotorcyclesCsv, importPeopleCsv, importSalesCsv } from '../services/import';

export interface IpcContext {
  db: Db;
  paths: AppPaths;
  logger: Logger;
}

/** The showroom PC's clock is the source of "today" — never the domain layer's. */
function today(): string {
  return new Date().toISOString().slice(0, 10);
}

function nowTimestamp(): string {
  return new Date().toISOString();
}

/** A backdated payment keeps today's real time-of-day; only the calendar date is overridden. */
function timestampOnDate(date: string): string {
  return `${date}T${nowTimestamp().slice(11)}`;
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

  handle('people:create', schemas.createPersonSchema, (person) =>
    createPerson(db, person, nowTimestamp()),
  );

  handle('people:get', schemas.personIdSchema, ({ personId }) => getPerson(db, personId));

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

  handle('sales:editInstallment', schemas.editInstallmentSchema, (patch) =>
    editMuddatInstallment(db, patch.installmentId, {
      dueDate: patch.dueDate,
      amount: patch.amount,
    }),
  );

  handle('payments:record', schemas.recordPaymentSchema, ({ paidOn, ...input }) =>
    recordPayment(db, { ...input, paidAt: paidOn ? timestampOnDate(paidOn) : nowTimestamp() }, today()),
  );

  handle('payments:account', schemas.saleIdSchema, ({ saleId }) =>
    getAccount(db, saleId, today()),
  );

  handle('search:query', schemas.searchSchema, ({ query }) => searchIndex(db, query));

  handle('settings:getAll', schemas.noPayloadSchema, () => getAllSettings(db));

  handle('settings:set', schemas.setSettingSchema, ({ key, value }) =>
    setSetting(db, key, value),
  );

  handle('print:receipt', schemas.printReceiptSchema, ({ paymentId }) =>
    printReceipt(db, paymentId),
  );

  handle('collections:list', schemas.listCollectionsSchema, ({ dueSoonDays }) =>
    listCollections(db, today(), dueSoonDays),
  );

  handle('collections:grantExtension', schemas.grantExtensionSchema, (input) =>
    grantInstallmentExtension(db, input, today()),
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
    const result = performRestore(paths, db, snapshotFile);
    // The database handle is gone; the app must come back up on the new file.
    app.relaunch();
    app.exit(0);
    return result;
  });

  handle('import:csv', schemas.importCsvSchema, ({ kind, text }) => {
    const now = nowTimestamp();
    if (kind === 'motorcycles') return importMotorcyclesCsv(db, text, now);
    if (kind === 'people') return importPeopleCsv(db, text, now);
    return importSalesCsv(db, text, now);
  });
}
