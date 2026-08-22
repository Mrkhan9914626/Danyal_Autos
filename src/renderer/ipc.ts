import type { MotorcycleRow } from '../main/repositories/motorcycles';
import type { PersonRow } from '../main/repositories/people';
import type { SearchHit } from '../main/repositories/searchIndex';
import type { AccountView, RecordPaymentResult } from '../main/services/payments';
import type { CreateSaleInput, CreateSaleResult } from '../main/services/sales';
import type { SharedDetails, StockUnit } from '../main/services/stock';
import type { ChitStatus, PaymentMethod, StockStatus } from '../main/domain/types';

export interface ShowroomApi {
  listStock(filter?: { stockStatus?: StockStatus; chitStatus?: ChitStatus }): Promise<MotorcycleRow[]>;
  addStockBatch(payload: { shared: SharedDetails; units: StockUnit[] }): Promise<number[]>;
  receiveChit(payload: { motorcycleId: number }): Promise<void>;

  createPerson(payload: {
    name: string; phone?: string | null; address?: string | null;
    cnic?: string | null; notes?: string | null;
  }): Promise<number>;
  getPerson(payload: { personId: number }): Promise<PersonRow | null>;
  peopleNeedingImage(): Promise<PersonRow[]>;
  attachCnicImage(payload: { personId: number; bytes: Uint8Array }): Promise<{
    relativePath: string; bytes: number;
  }>;

  createSale(payload: CreateSaleInput): Promise<CreateSaleResult>;
  editInstallment(payload: { installmentId: number; dueDate: string; amount: number }): Promise<void>;

  recordPayment(payload: {
    saleId: number; amount: number; method: PaymentMethod; notes?: string | null;
  }): Promise<RecordPaymentResult>;
  getAccount(payload: { saleId: number }): Promise<AccountView>;

  search(payload: { query: string }): Promise<SearchHit[]>;

  getSettings(): Promise<Record<string, string>>;
  setSetting(payload: { key: string; value: string }): Promise<void>;

  printReceipt(payload: { paymentId: number }): Promise<void>;
}

declare global {
  interface Window {
    showroom: ShowroomApi;
  }
}

export const api: ShowroomApi = new Proxy({} as ShowroomApi, {
  get(target, prop) {
    return (window.showroom as any)[prop];
  },
});
