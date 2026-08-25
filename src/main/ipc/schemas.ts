import { z } from 'zod';
import { IMPORT_KINDS } from '../domain/types';

/**
 * Nullable fields use `.nullable().default(null)` instead of `.nullish()` because
 * `exactOptionalPropertyTypes: true` rejects a zod-inferred `T | undefined` field
 * being passed to a service function whose type declares that field as `field?: T | null`
 * (optional but never undefined). The `.default(null)` ensures the field is always
 * present with value `null` when omitted, avoiding the cast-free `as any` workaround.
 */

/** Money is always whole rupees, never a decimal. */
const rupees = z.number().int().nonnegative();
const positiveRupees = z.number().int().positive();
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected a YYYY-MM-DD date');
const nonEmpty = z.string().trim().min(1);

export const paymentMethodSchema = z.enum(['cash', 'bank', 'other']);
export const saleTypeSchema = z.enum(['cash', 'installment', 'muddat']);

export const addBatchSchema = z.object({
  shared: z.object({
    company: nonEmpty,
    model: nonEmpty,
    colour: z.string().nullable().default(null),
    costPrice: rupees,
    salePrice: rupees,
    acquiredOn: isoDate,
  }),
  units: z
    .array(z.object({ engineNo: nonEmpty, chassisNo: nonEmpty }))
    .min(1, 'Add at least one motorcycle'),
});

export const listStockSchema = z.object({
  stockStatus: z.enum(['available', 'sold']).optional(),
  chitStatus: z.enum(['pending', 'received']).optional(),
});

export const receiveChitSchema = z.object({ motorcycleId: z.number().int().positive() });

export const createPersonSchema = z.object({
  name: nonEmpty,
  phone: z.string().nullable().default(null),
  address: z.string().nullable().default(null),
  cnic: z.string().nullable().default(null),
  notes: z.string().nullable().default(null),
});

export const personIdSchema = z.object({ personId: z.number().int().positive() });

export const attachImageSchema = z.object({
  personId: z.number().int().positive(),
  /** Raw file bytes from Browse, drag-drop or paste. Capped well above any real CNIC photo. */
  bytes: z.instanceof(Uint8Array).refine((b) => b.byteLength <= 20 * 1024 * 1024, {
    message: 'That image is too large — please use a photo under 20 MB.',
  }),
});

export const createSaleSchema = z.object({
  khataNumber: nonEmpty,
  type: saleTypeSchema,
  motorcycleId: z.number().int().positive(),
  customerId: z.number().int().positive(),
  guarantorId: z.number().int().positive().nullable().default(null),
  salePrice: positiveRupees,
  advanceAmount: rupees,
  saleDate: isoDate,
  method: paymentMethodSchema,
  notes: z.string().nullable().default(null),
  openingBaqaya: rupees.optional(),
  firstDueDate: isoDate.optional(),
  /** Whether the customer received their chit when the sale was made. */
  chitReceived: z.boolean().optional(),
  installmentAmount: positiveRupees.optional(),
  installmentCount: z.number().int().positive().optional(),
});

export const editInstallmentSchema = z.object({
  installmentId: z.number().int().positive(),
  dueDate: isoDate,
  amount: positiveRupees,
});

export const recordPaymentSchema = z.object({
  saleId: z.number().int().positive(),
  amount: positiveRupees,
  method: paymentMethodSchema,
  notes: z.string().nullable().default(null),
  /** The date the money actually changed hands; defaults to today when omitted. */
  paidOn: isoDate.optional(),
});

export const saleIdSchema = z.object({ saleId: z.number().int().positive() });

export const searchSchema = z.object({ query: z.string() });

export const settingKeySchema = z.enum([
  'showroom_name',
  'showroom_address',
  'showroom_phone',
  'receipt_prefix',
  'defaulter_threshold',
  'backup_folder',
  'backup_retention',
]);

export const setSettingSchema = z
  .object({ key: settingKeySchema, value: z.string() })
  .refine(
    (data) => data.key !== 'defaulter_threshold' || /^[1-9]\d*$/.test(data.value),
    { message: 'Defaulter threshold must be a whole number of at least 1.', path: ['value'] },
  )
  .refine(
    (data) => data.key !== 'backup_retention' || /^[1-9]\d*$/.test(data.value),
    { message: 'Backups to keep must be a whole number of at least 1.', path: ['value'] },
  );

export const printReceiptSchema = z.object({ paymentId: z.number().int().positive() });

export const noPayloadSchema = z.object({});

export const callOutcomeSchema = z.enum([
  'promised',
  'no_answer',
  'refused',
  'paid',
  'other',
]);

export const listCollectionsSchema = z.object({
  dueSoonDays: z.number().int().positive().optional(),
});

export const grantExtensionSchema = z.object({
  installmentId: z.number().int().positive(),
  newDueDate: isoDate,
  reason: z.string().nullable().default(null),
});

export const logCallSchema = z.object({
  saleId: z.number().int().positive(),
  outcome: callOutcomeSchema,
  notes: z.string().nullable().default(null),
});

export const dismissSchema = z.object({
  saleId: z.number().int().positive(),
  until: isoDate,
  reason: z.string().nullable().default(null),
});

export const daySchema = z.object({ date: isoDate });

export const printContractSchema = z.object({ saleId: z.number().int().positive() });

export const collectionsChartSchema = z.object({
  mode: z.enum(['week', 'month', 'year']),
  anchor: isoDate,
});

export const restoreSchema = z.object({ snapshotFile: z.string().min(1) });

export const importCsvSchema = z.object({
  kind: z.enum(IMPORT_KINDS),
  text: z.string().min(1),
});
