import { contextBridge, ipcRenderer } from 'electron';

/**
 * The renderer can only reach the main process through these named calls.
 * No Node APIs, no database handle, no filesystem.
 */
const api = {
  listStock: (filter: unknown) => ipcRenderer.invoke('stock:list', filter ?? {}),
  addStockBatch: (payload: unknown) => ipcRenderer.invoke('stock:addBatch', payload),
  receiveChit: (payload: unknown) => ipcRenderer.invoke('stock:receiveChit', payload),
  deleteStock: (payload: unknown) => ipcRenderer.invoke('stock:delete', payload),

  createPerson: (payload: unknown) => ipcRenderer.invoke('people:create', payload),
  getPerson: (payload: unknown) => ipcRenderer.invoke('people:get', payload),
  updatePerson: (payload: unknown) => ipcRenderer.invoke('people:update', payload),
  deletePerson: (payload: unknown) => ipcRenderer.invoke('people:delete', payload),
  listPeople: () => ipcRenderer.invoke('people:list', {}),
  peopleNeedingImage: () => ipcRenderer.invoke('people:needingImage', {}),
  attachCnicImage: (payload: unknown) => ipcRenderer.invoke('people:attachImage', payload),
  customerHistory: (payload: unknown) => ipcRenderer.invoke('people:history', payload),

  createSale: (payload: unknown) => ipcRenderer.invoke('sales:create', payload),
  receiveCustomerChit: (payload: unknown) =>
    ipcRenderer.invoke('sales:receiveCustomerChit', payload),

  recordPayment: (payload: unknown) => ipcRenderer.invoke('payments:record', payload),
  getAccount: (payload: unknown) => ipcRenderer.invoke('payments:account', payload),

  search: (payload: unknown) => ipcRenderer.invoke('search:query', payload),
  searchPayableAccounts: (payload: unknown) =>
    ipcRenderer.invoke('payments:searchAccounts', payload),

  getSettings: () => ipcRenderer.invoke('settings:getAll', {}),
  setSetting: (payload: unknown) => ipcRenderer.invoke('settings:set', payload),
  setManySettings: (payload: unknown) => ipcRenderer.invoke('settings:setMany', payload),
  pickBackupFolder: () => ipcRenderer.invoke('settings:pickBackupFolder', {}),

  printReceipt: (payload: unknown) => ipcRenderer.invoke('print:receipt', payload),

  listCollections: (payload: unknown) => ipcRenderer.invoke('collections:list', payload ?? {}),
  grantExtension: (payload: unknown) => ipcRenderer.invoke('collections:grantExtension', payload),
  extendOverdue: (payload: unknown) => ipcRenderer.invoke('collections:extendOverdue', payload),
  logCall: (payload: unknown) => ipcRenderer.invoke('collections:logCall', payload),
  dismissAlert: (payload: unknown) => ipcRenderer.invoke('collections:dismiss', payload),
  callHistory: (payload: unknown) => ipcRenderer.invoke('collections:callHistory', payload),
  dayActivity: (payload: unknown) => ipcRenderer.invoke('activity:day', payload),
  completedSales: () => ipcRenderer.invoke('sales:completed', {}),

  printContract: (payload: unknown) => ipcRenderer.invoke('print:contract', payload),
  getDashboard: () => ipcRenderer.invoke('dashboard:get', {}),
  getCollectionsChart: (payload: unknown) =>
    ipcRenderer.invoke('dashboard:getCollectionsChart', payload),

  runBackup: () => ipcRenderer.invoke('backup:run', {}),
  backupStatus: () => ipcRenderer.invoke('backup:status', {}),
  restoreBackup: (payload: unknown) => ipcRenderer.invoke('backup:restore', payload),
};

contextBridge.exposeInMainWorld('showroom', api);

export type ShowroomApi = typeof api;
