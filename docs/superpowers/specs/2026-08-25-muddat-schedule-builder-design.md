# Muddat Schedule Builder — Design

**Date:** 2026-08-25
**Status:** Approved
**Source requirements:** `PRD.md` §4 (Short-Term / Muddat Plan), `docs/superpowers/specs/2026-08-22-motorcycle-showroom-management-design.md` §4.1

---

## 1. Problem

A Muddat plan is a short-term (roughly 2–5 month) credit arrangement whose schedule is
negotiated per customer — unlike a standard installment sale, due dates aren't evenly monthly
and amounts aren't equal per row.

Today, `New Sale` builds a Muddat schedule with the exact same generator used for standard
installment sales (`generateScheduleByAmount` / `generateScheduleByCount`, monthly cadence from
one first due date). The negotiated, uneven reality of a Muddat plan is only captured afterward,
by editing one row's date and amount at a time from the Account screen
(`editMuddatInstallment`), with no way to add or remove rows. This produces two problems in
practice:

- Staff can't tell, at the point of sale, when the second/third/fourth installment is actually
  due, because the schedule was never built to fit the real agreement — it was generated and
  then has to be hand-corrected row by row.
- Nothing enforces that the corrected schedule ever adds back up to the amount actually owed;
  the Account screen tolerates and displays a mismatch instead.

## 2. Resolution

Confirmed with the product owner during brainstorming:

- The full Muddat schedule — every installment's date and amount — is agreed with the customer
  **at the moment the contract is signed**. It is not negotiated incrementally over the life of
  the plan.
- Once the sale is created, **the schedule is locked**. There is no post-creation editing of
  Muddat installment rows, ever.

This means the fix belongs entirely at sale-creation time: replace the monthly generator with a
schedule the showroom builds by hand, row by row, and enforce that it reconciles with the baqaya
before the sale can be saved. Nothing downstream needs to tolerate drift, so the existing
post-creation edit path and its mismatch handling become dead code and are removed.

Standard installment sales are untouched — they keep the existing amount/count generator, since
their schedule genuinely is a fixed monthly pattern.

---

## 3. New Sale UI

When `type === 'muddat'`, the form drops the "Installment Amount" / "Number of Installments" /
"First Due Date" fields (these remain for `type === 'installment'`, whose schedule really is a
formula) and shows a schedule builder instead:

- Starts with one blank row: due date + amount.
- "Add Installment" appends another blank row. Each row has a "Remove" button. Minimum 1 row.
- A footer line shows **Schedule total: Rs X — Baqaya: Rs Y**, with the total highlighted when
  the two differ.
- "Save Sale" is rejected (consistent with the form's existing inline validation) until every
  row has a valid date and a positive integer amount, **and** the total equals the opening
  baqaya exactly.
- Rows are sent in the order entered; the domain layer sorts them by due date before assigning
  installment numbers, so staff don't have to add them in chronological order.

No due-day / first-due-date concept applies to Muddat — each row carries its own explicit date.

---

## 4. Domain layer — `domain/schedule.ts`

A new pure function alongside the existing two generators:

```ts
scheduleFromRows(rows: { dueDate: IsoDate; amount: number }[], baqaya: number): ScheduleRow[]
```

Behavior:

- Reuses `assertBaqaya` on `baqaya`.
- Throws if `rows` is empty, or if any row's amount is not a positive integer (same rule the
  existing generators already apply).
- Sums the amounts; if the sum ≠ `baqaya`, throws a descriptive error (e.g. `Schedule totals Rs
  X but the baqaya is Rs Y`) — this is the actual enforcement point, not just a UI affordance.
- Sorts rows by `dueDate` ascending (stable sort, so same-day rows keep entry order), then
  assigns `number` 1..n.

`generateScheduleByAmount` and `generateScheduleByCount` are unchanged and continue to serve
`installment` sales exclusively.

---

## 5. Service layer — `services/sales.ts`

`buildSchedule` currently generates the same way for `installment` and `muddat`. It now branches
on `input.type`:

- `installment`: unchanged — `installmentAmount` / `installmentCount` + `firstDueDate`, monthly
  cadence.
- `muddat`: calls `scheduleFromRows(input.installments!, baqaya)`. Throws if
  `input.installments` is missing or empty, or if any of `installmentAmount` /
  `installmentCount` / `firstDueDate` are supplied instead — mirroring the existing
  mutually-exclusive-fields validation style already used for the installment branch.

`CreateSaleInput` gains one field:

```ts
installments?: { dueDate: IsoDate; amount: number }[];
```

`dueDay` remains irrelevant to Muddat sales (stored `null`, as today).

**Removed entirely:** `editMuddatInstallment`. Before deleting
`repositories/installments.ts#updateInstallment`, confirm it isn't also used by the extensions
feature (due-date extensions touch installment rows through a related path) — keep the
repository function if so, remove it only if `editMuddatInstallment` was its sole caller.

---

## 6. IPC contract

- `createSaleSchema` (`ipc/schemas.ts`) gains:
  `installments: z.array(z.object({ dueDate: isoDate, amount: positiveRupees })).optional()`.
- **Removed:** `editInstallmentSchema`, the `sales:editInstallment` handler
  (`ipc/index.ts`), and the `editMuddatInstallment` import — there is no row-editing channel
  anymore.
- `renderer/ipc.ts` loses its edit-installment wrapper and gains `installments` on the
  `createSale` payload type.

---

## 7. Account.tsx / domain/account.ts cleanup

Once the schedule is guaranteed to reconcile with the baqaya at creation and can never be edited
afterward, nothing can make it drift. `scheduleTotal` and the mismatch banner therefore carry no
information and are removed along with the edit UI:

- `Account.tsx`: delete `editing` / `draftDate` / `draftAmount` state, `saveRow`, the Edit/Save
  button column (`isMuddat && <td>…</td>`, and its matching header `<th />`), the
  `scheduleMismatch` banner block, and `isMuddat` itself (no longer referenced once the above are
  gone).
- `domain/account.ts`: drop `scheduleTotal` from the `AccountView` type and from
  `deriveAccount`.

The Payment Schedule table on the Account screen becomes purely read-only, for every sale type.

---

## 8. Testing

- `domain/schedule.test.ts` — new cases for `scheduleFromRows`: sorts by date; rejects sum ≠
  baqaya; rejects non-positive/non-integer amounts; rejects an empty array.
- `services/sales.test.ts` — `createSale` with `type: 'muddat'` now builds from `installments`
  rows instead of amount/count; add mutual-exclusivity error cases matching the installment
  branch's existing style; remove the `editMuddatInstallment` tests entirely.
- `renderer/screens/NewSale.test.tsx` — replace the muddat-generates-monthly-schedule tests with
  add-row / remove-row interaction tests and the disabled-until-total-matches behavior.
- `renderer/screens/Account.test.tsx` — remove the edit-row and mismatch-banner tests.

---

## 9. Open items carried into planning

1. Confirm `repositories/installments.ts#updateInstallment` has no caller besides
   `editMuddatInstallment` before deleting it (§5).
2. Existing Muddat sales already in the dev database were created under the old
   generate-then-edit flow; no migration is planned since there is no production data yet — this
   is a pre-launch cleanup, not a data migration.
