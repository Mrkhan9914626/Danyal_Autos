import { contextBridge, ipcRenderer } from 'electron';

/**
 * The renderer can only reach the main process through these named calls.
 * No Node APIs, no database handle, no filesystem.
 */
const api = {
  listStock: (filter: unknown) => ipcRenderer.invoke('stock:list', filter ?? {}),
  addStockBatch: (payload: unknown) => ipcRenderer.invoke('stock:addBatch', payload),
  receiveChit: (payload: unknown) => ipcRenderer.invoke('stock:receiveChit', payload),

  createPerson: (payload: unknown) => ipcRenderer.invoke('people:create', payload),
  getPerson: (payload: unknown) => ipcRenderer.invoke('people:get', payload),
  peopleNeedingImage: () => ipcRenderer.invoke('people:needingImage', {}),
  attachCnicImage: (payload: unknown) => ipcRenderer.invoke('people:attachImage', payload),

  createSale: (payload: unknown) => ipcRenderer.invoke('sales:create', payload),
  editInstallment: (payload: unknown) => ipcRenderer.invoke('sales:editInstallment', payload),

  recordPayment: (payload: unknown) => ipcRenderer.invoke('payments:record', payload),
  getAccount: (payload: unknown) => ipcRenderer.invoke('payments:account', payload),

  search: (payload: unknown) => ipcRenderer.invoke('search:query', payload),

  getSettings: () => ipcRenderer.invoke('settings:getAll', {}),
  setSetting: (payload: unknown) => ipcRenderer.invoke('settings:set', payload),

  printReceipt: (payload: unknown) => ipcRenderer.invoke('print:receipt', payload),
};

contextBridge.exposeInMainWorld('showroom', api);

export type ShowroomApi = typeof api;
