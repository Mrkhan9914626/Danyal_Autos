import { vi } from 'vitest';
import type { ShowroomApi } from '../ipc';

/**
 * Installs a fake `window.showroom`. Every method resolves with an empty
 * result unless a test overrides it, so a screen test only states what it
 * cares about.
 */
export function installMockApi(overrides: Partial<ShowroomApi> = {}): ShowroomApi {
  const api: ShowroomApi = {
    listStock: vi.fn().mockResolvedValue([]),
    addStockBatch: vi.fn().mockResolvedValue([1]),
    receiveChit: vi.fn().mockResolvedValue(undefined),
    deleteStock: vi.fn().mockResolvedValue({ contractsDeleted: 0, paymentsDeleted: 0 }),
    createPerson: vi.fn().mockResolvedValue(1),
    getPerson: vi.fn().mockResolvedValue(null),
    updatePerson: vi.fn().mockResolvedValue(undefined),
    deletePerson: vi.fn().mockResolvedValue(undefined),
    listPeople: vi.fn().mockResolvedValue([]),
    peopleNeedingImage: vi.fn().mockResolvedValue([]),
    attachCnicImage: vi.fn().mockResolvedValue({ relativePath: 'images/person-1.jpg', bytes: 1024 }),
    customerHistory: vi.fn().mockResolvedValue({
      personId: 11, name: 'Ali Raza', contracts: [],
      totalPaid: 0, totalOutstanding: 0, everDefaulted: false,
    }),
    createSale: vi.fn().mockResolvedValue({
      saleId: 1, khataNumber: '1042', advanceReceiptNo: 'R-0001', customerId: 11, guarantorId: null,
    }),
    receiveCustomerChit: vi.fn().mockResolvedValue(undefined),
    recordPayment: vi.fn().mockResolvedValue({ paymentId: 1, receiptNo: 'R-0002', account: null }),
    getAccount: vi.fn().mockResolvedValue(null),
    search: vi.fn().mockResolvedValue([]),
    searchPayableAccounts: vi.fn().mockResolvedValue([]),
    getSettings: vi.fn().mockResolvedValue({}),
    setSetting: vi.fn().mockResolvedValue(undefined),
    setManySettings: vi.fn().mockResolvedValue(undefined),
    pickBackupFolder: vi.fn().mockResolvedValue({ path: null }),
    printReceipt: vi.fn().mockResolvedValue(undefined),
    listCollections: vi.fn().mockResolvedValue([]),
    grantExtension: vi.fn().mockResolvedValue(undefined),
    extendOverdue: vi.fn().mockResolvedValue(1),
    logCall: vi.fn().mockResolvedValue(1),
    dismissAlert: vi.fn().mockResolvedValue(1),
    callHistory: vi.fn().mockResolvedValue([]),
    dayActivity: vi.fn().mockResolvedValue({
      date: '2026-09-05', payments: [], total: 0, advanceTotal: 0, installmentTotal: 0,
    }),
    completedSales: vi.fn().mockResolvedValue([]),
    printContract: vi.fn().mockResolvedValue(undefined),
    getDashboard: vi.fn().mockResolvedValue(null),
    getCollectionsChart: vi.fn().mockResolvedValue({ bars: [] }),
    runBackup: vi.fn().mockResolvedValue({
      file: 'C:/Drive/db/showroom-2026-08-22T18-40-12.zip',
      name: 'showroom-2026-08-22T18-40-12.zip',
      takenAt: '2026-08-22T18:40:12.000Z',
      bytes: 3_100_000,
      imagesCopied: 0,
    }),
    backupStatus: vi.fn().mockResolvedValue({
      folder: '', lastBackupAt: null, daysSinceLastBackup: null,
      isStale: true, retention: 60, snapshots: [],
    }),
    restoreBackup: vi.fn().mockResolvedValue({ restoredFrom: '' }),
    ...overrides,
  };

  (window as unknown as { showroom: ShowroomApi }).showroom = api;
  return api;
}
