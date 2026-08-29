import type { MotorcycleRow } from '../main/repositories/motorcycles';
import type { PersonRow } from '../main/repositories/people';
import type { SearchHit } from '../main/repositories/searchIndex';
import type { AccountView, RecordPaymentResult } from '../main/services/payments';
import type { CreateSaleInput, CreateSaleResult } from '../main/services/sales';
import type { RemovedMotorcycle, SharedDetails, StockUnit } from '../main/services/stock';
import type { ChitStatus, PaymentMethod, StockStatus } from '../main/domain/types';
import type { CollectionRow } from '../main/domain/collections';
import type { CallOutcome, CallRow } from '../main/repositories/collectionCalls';
import type { DayActivity, CompletedSale } from '../main/services/activity';
import type { CustomerHistory } from '../main/services/customerHistory';
import type { DashboardView, CollectionsChartView } from '../main/services/dashboard';
import type { ChartMode } from '../main/domain/types';
import type { BackupStatus } from '../main/services/backup';
import type { SnapshotResult } from '../main/backup/snapshot';

export interface ShowroomApi {
  listStock(filter?: { stockStatus?: StockStatus; chitStatus?: ChitStatus }): Promise<MotorcycleRow[]>;
  addStockBatch(payload: { shared: SharedDetails; units: StockUnit[] }): Promise<number[]>;
  receiveChit(payload: { motorcycleId: number }): Promise<void>;
  /** Carries the owner's Dashboard password; the main process judges it. */
  deleteStock(payload: { motorcycleId: number; password: string }): Promise<RemovedMotorcycle>;

  createPerson(payload: {
    name: string; fatherName?: string | null;
    phone?: string | null; address?: string | null;
    cnic?: string | null; notes?: string | null;
  }): Promise<number>;
  getPerson(payload: { personId: number }): Promise<PersonRow | null>;
  /** Both of these carry the owner's Dashboard password; the main process judges it. */
  updatePerson(payload: {
    personId: number; password: string; name: string;
    fatherName?: string | null; phone?: string | null; address?: string | null;
    cnic?: string | null; notes?: string | null;
  }): Promise<void>;
  deletePerson(payload: { personId: number; password: string }): Promise<void>;
  listPeople(): Promise<PersonRow[]>;
  peopleNeedingImage(): Promise<PersonRow[]>;
  attachCnicImage(payload: { personId: number; bytes: Uint8Array }): Promise<{
    relativePath: string; bytes: number;
  }>;
  customerHistory(payload: { personId: number }): Promise<CustomerHistory>;

  createSale(payload: CreateSaleInput): Promise<CreateSaleResult>;
  /** Marks the chit handed to the customer after the sale was already made. */
  receiveCustomerChit(payload: { saleId: number }): Promise<void>;

  recordPayment(payload: {
    saleId: number; amount: number; method: PaymentMethod; notes?: string | null;
    paidOn?: string; confirmOverpayment?: boolean;
  }): Promise<RecordPaymentResult>;
  getAccount(payload: { saleId: number }): Promise<AccountView>;

  search(payload: { query: string }): Promise<SearchHit[]>;
  /** Search narrowed to accounts that can take a payment: no cash sales, no settled khatas. */
  searchPayableAccounts(payload: { query: string }): Promise<SearchHit[]>;

  getSettings(): Promise<Record<string, string>>;
  setSetting(payload: { key: string; value: string }): Promise<void>;
  /** Writes every entry in one transaction, so a bad field never leaves the rest half-saved. */
  setManySettings(payload: { entries: { key: string; value: string }[] }): Promise<void>;
  /** Opens a native folder picker; `path` is null if the dialog was cancelled. */
  pickBackupFolder(): Promise<{ path: string | null }>;

  printReceipt(payload: { paymentId: number }): Promise<void>;

  listCollections(payload?: { dueSoonDays?: number }): Promise<CollectionRow[]>;
  grantExtension(payload: {
    installmentId: number; newDueDate: string; reason?: string | null;
  }): Promise<void>;
  /** Moves every overdue installment on the sale at once; returns how many moved. */
  extendOverdue(payload: {
    saleId: number; newDueDate: string; reason?: string | null;
  }): Promise<number>;
  logCall(payload: { saleId: number; outcome: CallOutcome; notes?: string | null }): Promise<number>;
  dismissAlert(payload: { saleId: number; until: string; reason?: string | null }): Promise<number>;
  callHistory(payload: { saleId: number }): Promise<CallRow[]>;
  dayActivity(payload: { date: string }): Promise<DayActivity>;
  completedSales(): Promise<CompletedSale[]>;

  printContract(payload: { saleId: number }): Promise<void>;
  getDashboard(): Promise<DashboardView>;
  getCollectionsChart(payload: { mode: ChartMode; anchor: string }): Promise<CollectionsChartView>;

  runBackup(): Promise<SnapshotResult>;
  backupStatus(): Promise<BackupStatus>;
  restoreBackup(payload: { snapshotFile: string }): Promise<{ restoredFrom: string }>;
}

declare global {
  interface Window {
    showroom: ShowroomApi;
  }
}

/**
 * `ipcRenderer.invoke` wraps whatever the main process throws as
 * `Error invoking remote method '<channel>': Error: <message>` — Electron's
 * own framing, not ours, and it swamps the human-readable message the main
 * process handler already built. Strip it so every screen's `err.message`
 * is what the handler actually said.
 */
const IPC_ERROR_PREFIX = /^Error invoking remote method '[^']*': (?:Error: )?/;

function unwrapIpcError(err: unknown): Error {
  if (err instanceof Error) {
    const message = err.message.replace(IPC_ERROR_PREFIX, '');
    return message === err.message ? err : new Error(message);
  }
  return new Error(String(err));
}

export const api: ShowroomApi = new Proxy({} as ShowroomApi, {
  get(target, prop) {
    const method = (window.showroom as any)[prop];
    if (typeof method !== 'function') return method;

    return (...args: unknown[]) =>
      (method(...args) as Promise<unknown>).catch((err: unknown) => {
        throw unwrapIpcError(err);
      });
  },
});
