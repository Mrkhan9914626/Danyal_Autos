import { z } from 'zod';
import { existsSync, statSync } from 'node:fs';
import { parseIsoDate } from '../domain/dates';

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
// The regex alone only checks the shape — it let '2026-02-31' and '2026-13-45'
// through, since both fit \d{4}-\d{2}-\d{2} but name no real day. parseIsoDate
// already rejects those; refining over it covers every date field at once.
const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected a YYYY-MM-DD date')
  .refine(
    (d) => {
      try {
        parseIsoDate(d);
        return true;
      } catch {
        return false;
      }
    },
    { message: 'That date does not exist' },
  );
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

/**
 * Deleting a motorcycle carries the owner's Dashboard password, the same as
 * deleting a customer. The schema only checks that one was sent; whether it is
 * the right one is for the handler to decide against the stored setting.
 */
export const deleteMotorcycleSchema = z.object({
  motorcycleId: z.number().int().positive(),
  password: z.string(),
});

export const createPersonSchema = z.object({
  name: nonEmpty,
  fatherName: z.string().nullable().default(null),
  phone: z.string().nullable().default(null),
  address: z.string().nullable().default(null),
  cnic: z.string().nullable().default(null),
  notes: z.string().nullable().default(null),
});

export const personIdSchema = z.object({ personId: z.number().int().positive() });

/**
 * Editing and deleting a customer both carry the owner's Dashboard password.
 * The schema only checks that one was sent; whether it is the right one is for
 * the handler to decide against the stored setting.
 */
export const updatePersonSchema = z.object({
  personId: z.number().int().positive(),
  password: z.string(),
  name: nonEmpty,
  fatherName: z.string().nullable().default(null),
  phone: z.string().nullable().default(null),
  address: z.string().nullable().default(null),
  cnic: z.string().nullable().default(null),
  notes: z.string().nullable().default(null),
});

export const deletePersonSchema = z.object({
  personId: z.number().int().positive(),
  password: z.string(),
});

export const attachImageSchema = z.object({
  personId: z.number().int().positive(),
  /** Raw file bytes from Browse, drag-drop or paste. Capped well above any real CNIC photo. */
  bytes: z.instanceof(Uint8Array).refine((b) => b.byteLength <= 20 * 1024 * 1024, {
    message: 'That image is too large — please use a photo under 20 MB.',
  }),
});

export const createSaleSchema = z.object({
  /** A cash sale is numbered by the app, so the form does not send one. */
  khataNumber: nonEmpty.optional(),
  type: saleTypeSchema,
  motorcycleId: z.number().int().positive(),
  /**
   * Either the id of somebody already on file, or the details of somebody new
   * for the sale's own transaction to insert. New Sale sends details: a person
   * saved by a separate call beforehand outlives a rejected sale, and every
   * corrected retry writes another copy of them.
   */
  customerId: z.number().int().positive().optional(),
  customer: createPersonSchema.optional(),
  guarantorId: z.number().int().positive().nullable().default(null),
  guarantor: createPersonSchema.optional(),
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
  installments: z
    .array(z.object({ dueDate: isoDate, amount: positiveRupees }))
    .min(1)
    .optional(),
})
  // `custom` issues are the only ones the handler passes through word for word,
  // which is why these read as sentences rather than a list of field names.
  .refine((input) => (input.customerId === undefined) !== (input.customer === undefined), {
    message: 'A sale needs either a customer already on file or the details of a new one.',
  })
  .refine((input) => input.guarantorId === null || input.guarantor === undefined, {
    message: 'A sale takes either a guarantor already on file or the details of a new one, not both.',
  })
  .refine((input) => input.advanceAmount <= input.salePrice, {
    message: 'The advance cannot be more than the sale price.',
  })
  .refine(
    (input) => input.openingBaqaya === undefined || input.openingBaqaya <= input.salePrice - input.advanceAmount,
    { message: 'Baqaya Raqam cannot be more than the sale price minus the advance.' },
  )
  .refine((input) => input.customerId === undefined || input.customerId !== input.guarantorId, {
    message: 'The guarantor cannot be the same person as the customer.',
  });

export const recordPaymentSchema = z.object({
  saleId: z.number().int().positive(),
  amount: positiveRupees,
  method: paymentMethodSchema,
  notes: z.string().nullable().default(null),
  /** The date the money actually changed hands; defaults to today when omitted. */
  paidOn: isoDate.optional(),
  /** Must be true to record a payment larger than the baqaya still owed. */
  confirmOverpayment: z.boolean().optional(),
});

export const saleIdSchema = z.object({ saleId: z.number().int().positive() });

/** Marking the customer's chit received afterwards; the sale is all it needs. */
export const receiveCustomerChitSchema = saleIdSchema;

export const searchSchema = z.object({ query: z.string() });

export const settingKeySchema = z.enum([
  'showroom_name',
  'showroom_address',
  'showroom_phone',
  'receipt_prefix',
  'defaulter_threshold',
  'backup_folder',
  'backup_retention',
  'dashboard_password',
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
  )
  // Empty is the "not configured yet" state and is left to requireFolder to
  // catch at backup time. A non-empty value that is not a real, existing
  // folder is refused here instead, since a typo otherwise looks successful:
  // createSnapshot creates whatever path it is given.
  .refine(
    (data) =>
      data.key !== 'backup_folder' ||
      data.value === '' ||
      (existsSync(data.value) && statSync(data.value).isDirectory()),
    { message: 'That folder does not exist. Use "Choose Folder…" or check the path.', path: ['value'] },
  );

/** Every entry validated as strictly as a lone `setSettingSchema`, so a bad
 * field is rejected before anything in the batch is written. */
export const setManySettingsSchema = z.object({ entries: z.array(setSettingSchema).min(1) });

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

export const extendOverdueSchema = z.object({
  saleId: z.number().int().positive(),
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
