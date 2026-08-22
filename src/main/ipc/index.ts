import { ipcMain } from 'electron';
import type { ZodType } from 'zod';
import type { Db } from '../db/connection';
import type { AppPaths } from '../paths';
import type { Logger } from '../logger';
import * as schemas from './schemas';
import { addMotorcycleBatch, listStock, receiveChit } from '../services/stock';
import {
  createPerson,
  getPerson,
  attachCnicImage,
  listPeopleNeedingCnicImage,
} from '../services/people';
import { createSale, editMuddatInstallment } from '../services/sales';
import { recordPayment, getAccount } from '../services/payments';
import { searchIndex } from '../repositories/searchIndex';
import { getAllSettings, setSetting } from '../repositories/settings';
import { storeCnicImage } from '../files/images';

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
        throw new Error(err instanceof Error ? err.message : String(err));
      }
    });
  }

  handle('stock:list', schemas.listStockSchema, (filter) => {
    // Remove undefined values to match domain type expectations
    const cleaned = { ...filter };
    if (cleaned.stockStatus === undefined) delete (cleaned as any).stockStatus;
    if (cleaned.chitStatus === undefined) delete (cleaned as any).chitStatus;
    return listStock(db, cleaned as any);
  });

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

  handle('people:needingImage', schemas.listStockSchema, () =>
    listPeopleNeedingCnicImage(db),
  );

  handle('people:attachImage', schemas.attachImageSchema, async ({ personId, bytes }) => {
    const stored = await storeCnicImage(paths.imagesDir, personId, Buffer.from(bytes));
    attachCnicImage(db, personId, stored.relativePath);
    return stored;
  });

  handle('sales:create', schemas.createSaleSchema, (input) => {
    // Remove undefined values to match domain type expectations
    const cleaned = { ...input };
    if (cleaned.openingBaqaya === undefined) delete (cleaned as any).openingBaqaya;
    if (cleaned.firstDueDate === undefined) delete (cleaned as any).firstDueDate;
    if (cleaned.dueDay === undefined) delete (cleaned as any).dueDay;
    if (cleaned.installmentAmount === undefined) delete (cleaned as any).installmentAmount;
    if (cleaned.installmentCount === undefined) delete (cleaned as any).installmentCount;
    return createSale(db, cleaned as any, nowTimestamp());
  });

  handle('sales:editInstallment', schemas.editInstallmentSchema, (patch) =>
    editMuddatInstallment(db, patch.installmentId, {
      dueDate: patch.dueDate,
      amount: patch.amount,
    }),
  );

  handle('payments:record', schemas.recordPaymentSchema, (input) =>
    recordPayment(db, { ...input, paidAt: nowTimestamp() }, today()),
  );

  handle('payments:account', schemas.saleIdSchema, ({ saleId }) =>
    getAccount(db, saleId, today()),
  );

  handle('search:query', schemas.searchSchema, ({ query }) => searchIndex(db, query));

  handle('settings:getAll', schemas.listStockSchema, () => getAllSettings(db));

  handle('settings:set', schemas.setSettingSchema, ({ key, value }) =>
    setSetting(db, key, value),
  );

  // Task 17 adds: handle('print:receipt', ...)
}
