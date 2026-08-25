import type { MotorcycleRow } from '../main/repositories/motorcycles';
import type { PersonRow } from '../main/repositories/people';
import type { SearchHit } from '../main/repositories/searchIndex';
import type { AccountView, RecordPaymentResult } from '../main/services/payments';
import type { CreateSaleInput, CreateSaleResult } from '../main/services/sales';
import type { SharedDetails, StockUnit } from '../main/services/stock';
import type { ChitStatus, ImportKind, PaymentMethod, StockStatus } from '../main/domain/types';
import type { ImportReport } from '../main/services/import';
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

  createPerson(payload: {
    name: string; phone?: string | null; address?: string | null;
    cnic?: string | null; notes?: string | null;
  }): Promise<number>;
  getPerson(payload: { personId: number }): Promise<PersonRow | null>;
  listPeople(): Promise<PersonRow[]>;
  peopleNeedingImage(): Promise<PersonRow[]>;
  attachCnicImage(payload: { personId: number; bytes: Uint8Array }): Promise<{
    relativePath: string; bytes: number;
  }>;
  customerHistory(payload: { personId: number }): Promise<CustomerHistory>;

  createSale(payload: CreateSaleInput): Promise<CreateSaleResult>;

  recordPayment(payload: {
    saleId: number; amount: number; method: PaymentMethod; notes?: string | null;
    paidOn?: string;
  }): Promise<RecordPaymentResult>;
  getAccount(payload: { saleId: number }): Promise<AccountView>;

  search(payload: { query: string }): Promise<SearchHit[]>;

  getSettings(): Promise<Record<string, string>>;
  setSetting(payload: { key: string; value: string }): Promise<void>;

  printReceipt(payload: { paymentId: number }): Promise<void>;

  listCollections(payload?: { dueSoonDays?: number }): Promise<CollectionRow[]>;
  grantExtension(payload: {
    installmentId: number; newDueDate: string; reason?: string | null;
  }): Promise<void>;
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

  importCsv(payload: { kind: ImportKind; text: string }): Promise<ImportReport>;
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
