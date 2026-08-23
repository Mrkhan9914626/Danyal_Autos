import { BrowserWindow } from 'electron';
import { readFileSync } from 'node:fs';
import type { Db } from '../db/connection';
import type { AppPaths } from '../paths';
import type { PersonRow } from '../repositories/people';
import { getAllSettings } from '../repositories/settings';
import { listInstallmentsBySale } from '../repositories/installments';
import { imageExists, resolveImagePath } from '../files/images';
import { getAccount } from '../services/payments';
import { renderContractHtml, type ContractPerson } from './contractTemplate';

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

/** A missing image is normal, and must never stop a contract printing. */
function toContractPerson(
  paths: AppPaths,
  role: string,
  person: PersonRow,
): ContractPerson {
  let cnicImageDataUri: string | null = null;

  if (imageExists(paths.dataDir, person.cnicFrontPath)) {
    const bytes = readFileSync(resolveImagePath(paths.dataDir, person.cnicFrontPath!));
    cnicImageDataUri = `data:image/jpeg;base64,${bytes.toString('base64')}`;
  }

  return {
    role,
    name: person.name,
    cnic: person.cnic,
    phone: person.phone,
    address: person.address,
    cnicImageDataUri,
  };
}

export async function printContract(db: Db, paths: AppPaths, saleId: number): Promise<void> {
  const account = getAccount(db, saleId, today());
  const settings = getAllSettings(db);

  const html = renderContractHtml({
    showroomName: settings.showroom_name || 'Showroom',
    showroomAddress: settings.showroom_address || '',
    showroomPhone: settings.showroom_phone || '',
    khataNumber: account.sale.khataNumber,
    saleType: account.sale.type,
    saleDate: account.sale.saleDate,
    motorcycle: {
      company: account.motorcycle.company,
      model: account.motorcycle.model,
      colour: account.motorcycle.colour,
      engineNo: account.motorcycle.engineNo,
      chassisNo: account.motorcycle.chassisNo,
    },
    customer: toContractPerson(paths, 'Customer', account.customer),
    guarantor: account.guarantor
      ? toContractPerson(paths, 'Guarantor', account.guarantor)
      : null,
    salePrice: account.sale.salePrice,
    advanceAmount: account.sale.advanceAmount,
    openingBaqaya: account.sale.openingBaqaya,
    schedule: listInstallmentsBySale(db, saleId).map((row) => ({
      number: row.number,
      dueDate: row.dueDate,
      amount: row.amount,
    })),
  });

  const window = new BrowserWindow({ show: false, webPreferences: { sandbox: true } });

  try {
    await window.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);

    await new Promise<void>((resolve, reject) => {
      window.webContents.print({ silent: false, printBackground: true }, (success, reason) => {
        if (!success && reason !== 'cancelled') {
          reject(new Error(`Printing failed: ${reason}`));
          return;
        }
        resolve();
      });
    });
  } finally {
    window.destroy();
  }
}
