# Showroom Application Audit — 33 Findings

**Date:** 27 August 2026
**Branch:** `phase-1-spine`
**Scope:** Whole application — main process, IPC boundary, renderer. 20,049 lines.
**Baseline at time of audit:** 874 tests passing, 0 type errors. None of these findings show up in the test suite.

## How to read this

Each finding has a number (**1–33**) used when working through them in order, and an ID (**SHR-NN**) matching the published report. Severity is what happens if it is left alone, not how hard it is to fix.

| Severity | Meaning | Count |
| --- | --- | --- |
| **Critical** | Bricks the app or silently corrupts money | 4 |
| **High** | Wrong data with no warning, or a dead end for staff | 7 |
| **Medium** | Correctness gaps and scaling cliffs | 11 |
| **Low** | Worth doing, nothing on fire | 11 |

**11 of the 33 were reproduced** against the real services with throwaway tests, not inferred from reading. Those carry a `Reproduced` line with the actual output. The rest are `By inspection`.

### Progress

- [x] **3** — Blank white window on a render crash *(fixed 27 Aug 2026)*
- [x] **4** — Uncaught exception showed a box and carried on *(fixed 27 Aug 2026)*
- [x] **2** — A schedule could grow to one row per rupee *(fixed 27 Aug 2026)*
- [x] **5** — A comma in a price passes validation and becomes NaN *(fixed 27 Aug 2026)*
- [x] **13** — Every failed sale leaves a ghost customer *(fixed 27 Aug 2026)*
- [x] **7** — The sale price, advance and baqaya do not have to add up *(fixed 27 Aug 2026)*
- [x] **8** — Impossible calendar dates are accepted *(fixed 27 Aug 2026)*
- [x] **10** — "Today" is the wrong day between midnight and 5am *(fixed 27 Aug 2026)*
- [x] **12** — A person can stand guarantor for their own sale *(fixed 27 Aug 2026)*
- [x] **17** — Deleting a customer stranded their guarantors *(fixed 27 Aug 2026)*
- [x] **18** — Re-using a khata number showed database jargon *(fixed 27 Aug 2026)*
- [x] **19** — Ten screens fail silently when they cannot load *(fixed 27 Aug 2026)*
- [x] **20** — Saving settings could half-succeed *(fixed 27 Aug 2026)*
- [x] **22** — Three screens ran a full ledger recalculation over every sale *(fixed 27 Aug 2026)*
- [x] **26** — Record Payment could not find an account by CNIC or phone *(fixed 27 Aug 2026)*
- [x] **1** — Restoring the wrong file kills the app *(fixed 28 Aug 2026)*
- [x] **33** — The backup folder is typed by hand, with no picker and no check *(fixed 28 Aug 2026)*
- [ ] 6, 9, 11, 14–16, 21, 23–25, 27–32

---

## A. Things that stop the app working

### 1. Restoring the wrong file kills the app

**Critical** · `SHR-01` · **Fixed 28 Aug 2026** · Reproduced

**What happened:** When you restored a backup, the app closed the database first and opened the backup file second. If the file turned out to be broken — a half-synced Google Drive placeholder, a renamed zip, a truncated download — the app had already let go of the real database and could not get it back. Staff saw a polite "that isn't a usable backup" message and a window that looked completely normal. Every screen they touched after that failed, with nothing explaining why. Only closing and reopening the app fixed it.

**What was done:** `restoreSnapshot`'s zip-opening and `showroom.db`-entry checks were pulled out into `openSnapshotZip` (`src/main/backup/restore.ts`), and `performRestore` now calls it — and lets it throw — **before** `db.close()`. A broken backup is now rejected on the same handle that was open a moment before, so it reaches the renderer as an ordinary error with the database untouched, not a bricked app. As a second guard, the IPC handler in `src/main/ipc/index.ts` now runs `app.relaunch()` / `app.exit(0)` from a `finally`, keyed on `db.open`, so a failure that manages to happen *after* the close (mid file-copy, disk full) still brings the app back on a working handle instead of stranding it.

**Where:** `src/main/services/backup.ts`, `src/main/backup/restore.ts`, `src/main/ipc/index.ts`

**Verified:**
```
performRestore(paths, db, badZip)  →  throws "... is not a usable backup"
db.open                            →  true   (was: false, connection unrecoverable)
db.prepare('SELECT 1').get()       →  { 1: 1 }
```

**Files:** `src/main/backup/restore.ts`, `src/main/services/backup.ts`, `src/main/services/backup.test.ts`, `src/main/ipc/index.ts`. 2 tests added; 996 passing, 0 type errors.

---

### 2. One wrong digit in "Installment Amount" freezes the app permanently

**Critical** · `SHR-02` · **Fixed 27 Aug 2026** · Reproduced

**What happened:** Typing `1` instead of `1000` made the app create one installment per rupee — 100,000 rows on a Rs 100,000 baqaya. The Account screen draws every row on one page, so the window locked solid and the khata stayed unusable.

**What was done:** Two limits in `domain/schedule.ts`, both chosen by the owner:

- `MIN_INSTALLMENT_AMOUNT = 2000` — a floor under any generated installment. Rs 2,000 sits well below the longest plans the showroom writes (around Rs 4,000 a month), so nothing legitimate is refused.
- `MAX_INSTALLMENT_COUNT = 100` — a ceiling on the row count of **any** schedule, whichever way it was built. A hundred monthly payments is over eight years.

The floor alone would not have closed it. Row count is *baqaya ÷ installment*, and there are three doors into the same code:

| Route | Before | After |
| --- | --- | --- |
| `installmentAmount: 1` | 100,000 rows | refused, names the floor |
| `installmentCount: 100000` | 100,000 rows | refused, names the ceiling |
| Sale price with two extra zeros, at a legal Rs 2,000 | 9,250 rows | refused, names the ceiling |
| Muddat schedule of 101 hand-entered rows | accepted | refused, names the ceiling |

The ceiling is applied in `generateScheduleByAmount`, `generateScheduleByCount` **and** `scheduleFromRows`, so "no schedule ever exceeds 100 rows" is a real invariant rather than a guard on one path. In the amount route it is counted *before* the array is allocated, because the allocation is itself the cost.

**Also:** `NewSale.validate()` now catches both limits **before any IPC call**, so a slipped digit saves nobody — which matters because of finding 13, where a rejected sale otherwise leaves a ghost customer. Both fields gained a hint (*"At least Rs 2,000"*, *"Up to 100"*) so the error is mostly avoidable.

**Where the limits live:** the domain, not the Zod schema. The IPC handler only passes through messages from `custom` Zod issues, so a schema `.min()` would have shown staff *"Please check these fields and try again: installmentAmount."* A domain throw reaches them intact, matching how `assertBaqaya` already works.

**Verified — every route refused, every real plan still accepted:**
```
installmentAmount: 1      → An installment must be at least Rs 2,000. A smaller
                            figure would split this khata into thousands of rows.
installmentCount: 100000  → A schedule cannot run past 100 installments, and this
                            one comes to 100,000.
price x100, amount 2000   → ...and this one comes to 9,250.
muddat with 101 rows      → ...and this one comes to 101.
amount 8500               → ACCEPTED
count 20                  → ACCEPTED
```

**Files:** `src/main/domain/schedule.ts`, `src/main/domain/schedule.test.ts`, `src/renderer/screens/NewSale.tsx`, `src/renderer/screens/NewSale.test.tsx`. 20 tests added.

---

### 3. Any crash inside a screen leaves a blank white window

**High** · `SHR-09` · **Fixed 27 Aug 2026** · Found by inspection, fix verified

**What happened:** There was no safety net. One thrown error while a screen drew itself unmounted the whole React tree — the window went white, the menu went with it, and quitting the app was the only way back.

**What was done:**

- Added `ErrorBoundary` (`src/renderer/components/ErrorBoundary.tsx`) with 8 tests.
- Wrapped the screen area inside `App`, keyed by screen so navigating away clears the error on its own. **The menu stays outside it and keeps working**, so staff move to another screen and carry on with no restart.
- Added a second boundary at the root in `main.tsx` as a backstop for a fault in the menu itself.
- Replaced the two non-null assertions in `getAccount` — the most likely way to *trigger* a white screen — with a `present()` helper that names the missing record: *"Motorcycle 7 is not on file, so this khata cannot be opened. Restore a backup to repair it."* 4 tests added in `src/main/services/payments.test.ts`.

**Verified in the real app** by making Stock throw:
```
heading shown        : Stock could not be opened
menu still there     : 9 nav buttons
after navigating away: Record Payment      ← recovered, error gone
reason on screen     : Cannot read properties of null (reading "engineNo")
```

**Files:** `src/renderer/components/ErrorBoundary.tsx` (new), `ErrorBoundary.test.tsx` (new), `src/renderer/App.tsx`, `src/renderer/main.tsx`, `src/renderer/styles.css`, `src/main/services/payments.ts`, `src/main/services/payments.test.ts`

**Left open deliberately:** a renderer crash is still not written to the log file — the message only appears on screen. Writing it needs a new IPC channel. Worth doing if crashes should be traceable after the fact.

---

### 4. An uncaught exception shows a box and then carries on

**Medium** · `SHR-22` · **Fixed 27 Aug 2026** · By inspection

**What happened:** When an unexpected error reached the top level, the app popped up a warning box and then kept running in whatever state caused it. A fault that repeated stacked one modal dialog per turn. There was no `unhandledRejection` handler at all, so a rejected promise in the main process reached nothing.

**What was done:**

- Extracted the logic into `src/main/fatal.ts` — typed against only the Electron members it uses, the same shape as `singleInstance.ts`, so it is testable without booting Electron. 15 tests.
- **The app now stops** rather than carrying on. The main process holds the only database handle; continuing in a state nothing can vouch for is how a wrong record gets written on top of a wrong one. Committed records survive regardless — SQLite's WAL is crash-safe — but the handle is closed first so no stale `-wal`/`-shm` sidecar is left to break the next start or a restore.
- **One dialog, not one per turn.** Every fault is still logged, because a repeating fault often reads clearer on its second turn.
- **Added the missing `unhandledRejection` handler**, through the same path.
- **The dialog is skipped when `app.isReady()` is false** — it throws on its own that early — but the app still exits, so a half-started copy does not linger holding the single-instance lock.
- Message changed from *"Something went wrong"* to *"Showroom has to close — your records are safe. Open Showroom again to carry on."* plus the log path.

**Companion change:** `loadURL` and `loadFile` in `createWindow` were bare `void` calls. Once rejections became fatal, each needed a real answer. In dev, Vite not being up yet is ordinary and **not** fatal — it now says so and invites a Ctrl+R. In a packaged app a renderer that will not load is a permanently blank window, so that one is fatal. `app.whenReady().then(...)` also gained a `.catch`, so a throw from inside its own error path is labelled rather than surfacing as an unlabelled rejection.

**Note this changes dev behaviour**, not just production: an unhandled rejection anywhere in the main process now closes the app.

**Files:** `src/main/fatal.ts` (new), `src/main/fatal.test.ts` (new), `src/main/index.ts`

---

## B. Things that put wrong numbers in the ledger

### 5. A comma in a price passes validation and becomes NaN

**Critical** · `SHR-04` · **Fixed 27 Aug 2026** · Reproduced

**What happened:** Prices are written `185,000` on paper and typed that way. The app did not understand the comma. Worse than a plain failure: the Baqaya Raqam box beside the price showed **Rs 0** while the price said 185,000 — the screen looked wrong in a way that was easy to miss. Then the customer was created (see finding 13), the sale was rejected, and the message was *"Please check these fields and try again: salePrice."*

**What was done:** Every money field in `NewSale.tsx` and `RecordPayment.tsx` now goes through `toRupees()` — the existing parser that strips commas, rejects fractions and rejects negatives, and previously had no callers anywhere in the app.

- **Live display** (the running Baqaya total and the muddat schedule total, both computed while the form is still being typed into) uses a `safeRupees()` wrapper that reads a blank or not-yet-valid field as 0 instead of throwing, so the screen never freezes mid-keystroke.
- **`validate()`** now parses Sale Price, Advance, Baqaya Raqam, Installment Amount and every muddat row amount through `toRupees`, catching its error and naming the field: *"Sale Price — Amount "185k" is not a number."* This runs — and fails — before `createPerson` is ever called, so a bad price no longer commits a customer that a rejected sale would strand (finding 13).
- **The submit payload** re-parses the same fields with `toRupees` (validated moments earlier, so this cannot throw) instead of `Number()`, so the value the server receives is the one the screen showed, not `NaN`.
- **Record Payment** gained the same guard: an empty or non-numeric amount is caught before `recordPayment` is called, with the field named in the message.

**Where:** `src/renderer/screens/NewSale.tsx`, `src/renderer/screens/RecordPayment.tsx`, parser at `src/main/domain/money.ts:6`

**Verified:**
```
Sale Price "185,000", Advance "40,000"  → Baqaya Raqam shows 145000 (was: 0)
Sale Price "185k"                       → "Sale Price — Amount "185k" is not a number.", createPerson not called
Payment Amount "8,500"                  → recordPayment called with amount: 8500
Payment Amount "abc"                    → "Amount — Amount "abc" is not a number.", recordPayment not called
```

**Files:** `src/renderer/screens/NewSale.tsx`, `src/renderer/screens/NewSale.test.tsx`, `src/renderer/screens/RecordPayment.tsx`, `src/renderer/screens/RecordPayment.test.tsx`. 4 tests added.

---

### 6. Overpaying closes a khata and nobody notices

**High** · `SHR-05` · Open · Reproduced

**What happens:** An extra zero — Rs 5,000,000 instead of 500,000 — is accepted, pays off every installment, parks the leftover as unused credit, and the confirmation panel announces *"— account settled"*. No warning. There is no void or edit anywhere in the app to reverse it.

**Where:** `src/main/services/payments.ts:146`, `src/main/domain/allocation.ts:40`

**Reproduced:**
```
recordPayment(5_000_000) on a 100_000 baqaya
  outstanding:      0
  unappliedCredit:  4_900_000
  isComplete:       true      ← screen says "account settled"
```

**Fix:** Reject anything above the outstanding balance, or require an explicit confirmation naming both numbers. Unapplied credit should be a deliberate act, not a typo's landing place.

---

### 7. The sale price, advance and baqaya do not have to add up

**Medium** · `SHR-12` · **Fixed 27 Aug 2026** · Reproduced

**What happened:** Baqaya Raqam is calculated for you but you can type over it, with no bound and no cross-check. A sale saved cleanly with a price of 100,000, an advance of 500,000 and a baqaya of 999,999. The printed contract showed all three side by side, and the Dashboard's expected profit is derived from the sale price, so a row like this poisoned the figures too.

**What was done:** Two `.refine` checks added to `createSaleSchema`, at the same layer as the existing customer/guarantor refines so a violation reads as a sentence rather than a field list: the advance can never exceed the sale price, and an explicit opening baqaya can never exceed price minus advance. Both are checked at the IPC boundary, before the sale's transaction opens — so a rejected sale leaves nothing behind (no ghost customer, per finding 13, since the customer is created inside that same transaction).

**Where:** `src/main/ipc/schemas.ts:91–137`

**Verified:**
```
price=100000  advance=500000  openingBaqaya=999999  → "The advance cannot be more than the sale price."
price=185000  advance=40000   openingBaqaya=999999  → "Baqaya Raqam cannot be more than the sale price minus the advance."
price=185000  advance=40000   openingBaqaya=145000  → ACCEPTED
```

**Files:** `src/main/ipc/schemas.ts`, `src/main/ipc/schemas.test.ts`. 5 tests added.

---

### 8. Impossible calendar dates are accepted

**High** · `SHR-07` · **Fixed 27 Aug 2026** · Reproduced

**What happened:** `2026-02-31` and `2026-13-45` both saved without complaint. The date field is free text, so they could be typed. Nothing crashed — the dates just sorted and reported wrong forever.

**What was done:** The `isoDate` schema in `src/main/ipc/schemas.ts` now `.refine`s over the existing `parseIsoDate` (already used elsewhere in the domain, and already rejecting impossible days) after its shape check. Every field typed `isoDate` — sale dates, muddat installment due dates, payment dates, extension due dates, stock acquired dates — goes through the same regex-then-`parseIsoDate` gate at the IPC boundary, so this closes every date channel from one place rather than one field at a time. `scheduleFromRows` needed no change: a muddat row with an impossible due date is now refused before it ever reaches the schedule builder.

**Where:** `src/main/ipc/schemas.ts:12–27`

**Verified:**
```
saleDate: '2026-02-31'                       → refused
muddat installment dueDate: '2026-13-45'     → refused
recordPayment paidOn: '2026-02-31'           → refused
addBatch acquiredOn: '2026-02-31', '2026-13-45' → refused
```

**Files:** `src/main/ipc/schemas.ts`, `src/main/ipc/schemas.test.ts`. 5 tests added.

---

### 9. A backdated payment is filed against the wrong installment

**Medium** · `SHR-16` · Open · By inspection

**What happens:** The app decides which installment a payment covers at the moment you record it and never revisits that. Record today's payment first, then go back and enter last month's, and the older one lands on the newer installments. It can then be marked "late" when it was not, and "settled on" dates come out wrong.

The screen actively invites this — the hint under the date field reads *"Backdate this if you're logging a payment after the fact."*

**Detail:** `listCompletedSales` reads `settledOn` from `payments.at(-1)` of a list ordered by `paid_at`, which is no longer the payment that actually settled the khata.

**Where:** `src/main/services/payments.ts:146–196`, `src/main/services/activity.ts:99`

**Fix:** Recompute allocations for the sale in date order whenever a payment is inserted out of sequence, or refuse a `paidOn` earlier than the most recent payment on that khata.

---

### 10. "Today" is the wrong day between midnight and 5am

**Medium** · `SHR-15` · **Fixed 27 Aug 2026** · By inspection

**What happened:** The app asked for the date in UTC rather than Pakistan time. Pakistan is 5 hours ahead, so anything done between midnight and 5am local was filed under yesterday — the payment's date, the overdue arithmetic, and Daily Activity's idea of which day it is.

`timestampOnDate` compounded it by gluing a chosen calendar date to a UTC time-of-day. The receipt formatted that timestamp with `toLocaleDateString` while Daily Activity bucketed on the raw first ten characters, so in that window the printed receipt and the day's ledger could name **different days for the same payment**.

**What was done:** Every place that asked the clock for "today" now derives it from the machine's own local time, not UTC:

- Added `todayLocal()` to `src/main/domain/dates.ts` — reads the year/month/day off a `Date` directly (`getFullYear`/`getMonth`/`getDate`, which are always local in JS), rather than slicing a UTC ISO string. `src/main/ipc/index.ts`'s `today()`, and the duplicate `today()` in both `src/main/printing/receipt.ts` and `contract.ts`, now delegate to it.
- Replaced `nowTimestamp()` with a new `localTimestamp()` for `paidAt` specifically — a bare `YYYY-MM-DDTHH:mm:ss.sss` string with **no trailing `Z`**. A timestamp without a UTC designator is parsed back as local time by `Date` (and by every screen that reformats it — the receipt's `toLocaleDateString`, Daily Activity's `toLocaleTimeString`), so the stored value, the raw-substring bucket, and the on-screen date always agree. `nowTimestamp()` itself is untouched and still used for plain audit-trail timestamps (`created_at` fields, backup filenames) that nothing buckets by calendar day.
- `timestampOnDate` (backdated payments) now glues the chosen date to the **local** time-of-day instead of the UTC one, for the same reason.
- The four renderer duplicates of the same UTC-based `today()` — `RecordPayment.tsx` (the Date Received default), `DailyActivity.tsx` (the day picker default), `Collections.tsx` and `CollectionsChart.tsx` — now call a shared `todayLocal()` in the new `src/renderer/today.ts`, kept separate from the main-process version because the renderer never imports runtime code from `main` (see the comment in `CollectionsChart.tsx`).

**Verified** with `vi.setSystemTime` at `2026-08-27T22:00:00.000Z` (03:00 on 2026-08-28 in Asia/Karachi, the dev machine's own timezone): `todayLocal()` now returns `2026-08-28`, where the old UTC-sliced version would have said `2026-08-27`.

**Files:** `src/main/domain/dates.ts`, `src/main/domain/dates.test.ts`, `src/main/ipc/index.ts`, `src/main/printing/receipt.ts`, `src/main/printing/contract.ts`, `src/renderer/today.ts` (new), `src/renderer/screens/RecordPayment.tsx`, `src/renderer/screens/DailyActivity.tsx`, `src/renderer/screens/Collections.tsx`, `src/renderer/components/CollectionsChart.tsx`, plus their test files. 2 tests added; 966 passing, 0 type errors.

---

### 11. A defaulter threshold of zero flags every customer

**Medium** · `SHR-14` · Open · Reproduced

**What happens:** The rule is "flag them if missed payments is at least the threshold". At zero everybody qualifies, including customers who owe nothing yet, and the Alerts screen fills with people who are perfectly up to date. The opposite failure is just as quiet: a missing setting makes the value `NaN`, every comparison false, and **no** account a defaulter.

The settings screen blocks 0, so this needs a restore or a hand-edited database to reach — but the domain rule is the place that should not accept it.

**Where:** `src/main/domain/account.ts:102`

**Reproduced:**
```
threshold '0' → missedCount=0, isDefaulter=true
```

**Fix:** Clamp inside `deriveAccount` — fall back to the seeded default when the value is not a positive integer.

---

### 12. A person can stand guarantor for their own sale

**Medium** · `SHR-13` · **Fixed 27 Aug 2026** · Reproduced

**What happened:** `guarantorId` equal to `customerId` was accepted at every layer. The contract then printed the same person as both signatories — which defeats the entire point of having a guarantor.

**What was done:** One more `.refine` on `createSaleSchema`, at the same layer as the advance/baqaya checks from finding 7, so the violation reads as a sentence rather than a field list. It only fires when both `customerId` and `guarantorId` are sent as existing-person ids and they're equal — a guarantor sent as inline `guarantor` details is always a distinct new person, so no collision is possible there and nothing needed to change on that path.

**Where:** `src/main/ipc/schemas.ts`

**Verified:**
```
customerId=1  guarantorId=1                        → "The guarantor cannot be the same person as the customer."
customerId=1  guarantorId=2                        → ACCEPTED
customerId=1  guarantor: { name: 'Zameen Sahib' }   → ACCEPTED (inline, distinct person)
```

**Files:** `src/main/ipc/schemas.ts`, `src/main/ipc/schemas.test.ts`. 3 tests added.

---

## C. Things that lose or hide records

### 13. Every failed sale leaves a ghost customer, and every retry leaves another

**Critical** · `SHR-03` · **Fixed 27 Aug 2026** · Reproduced

**What happened:** New Sale saved the customer first, then the guarantor, then the sale — three separate calls, the first two committing immediately. When the sale was rejected — duplicate khata number, a schedule the builder refused, anything — the people were already on file. Staff corrected the problem and pressed Create Sale again, which wrote **another** copy of the same customer plus another copy of their CNIC photo. `listPeople` hid the symptom by returning only people who have a sale, and the comment there named this exact case.

**What was done:** The people now travel inside the `sales:create` payload and are inserted **inside the sale's own transaction**, which already covered the sale row, the schedule, the stock change, the advance payment with its receipt number and the search index.

- `createSaleSchema` takes `customer` / `guarantor` details as well as the existing `customerId` / `guarantorId`. Two `.refine`s make it exactly one of each — `custom` issues, so the sentence reaches the screen intact rather than becoming *"Please check these fields and try again: …"*.
- `createSale` calls the existing `createPerson` from inside its transaction. better-sqlite3 runs a nested transaction as a `SAVEPOINT`, so the person insert **and** their search-index row roll back with the parent. No refactor of the people service was needed.
- **Ids stayed accepted deliberately.** A repeat customer buying a second bike must attach to the person already on file, and the "find existing customer" screen that would use it is still to come (see finding 15's neighbours). Requiring inline details would have shut that door.
- `CreateSaleResult` now reports `customerId` and `guarantorId`, because the renderer no longer knows them.

**The photos moved to after the sale, not before.** A photo is a file named `person-<id>.jpg`, so it needs an id that exists only once the row is committed, and a file write cannot join a SQLite transaction. That reversal is the point: a rejected sale now leaves no person and no photo, and a photo that fails costs the scan alone. When one does fail, the screen says *"Khata 1042 was created, but a CNIC photo could not be saved: …"*, disables Create Sale — a second press could only collide with the khata number it just took — and offers **Open Khata 1042** instead.

**Not done here, deliberately:** the ghost rows already sitting in live databases. Deleting people is destructive and wants the owner's say-so, so it is its own change.

**Verified:**
```
rejected sale, customer + guarantor inline  → people table unchanged, search finds nothing
failure at the LAST step in the transaction → people table unchanged  (real rollback, not control flow)
rejected, corrected, retried                → 1 customer row, not 2
repeat customer sent by id                  → same person, no new row
photo write fails after a good sale         → khata kept, "Open Khata 1042" offered
```

**Files:** `src/main/services/sales.ts`, `src/main/services/sales.test.ts`, `src/main/ipc/schemas.ts`, `src/main/ipc/schemas.test.ts`, `src/renderer/screens/NewSale.tsx`, `src/renderer/screens/NewSale.test.tsx`, `src/renderer/testing/mockApi.ts`. 23 tests added; 949 passing, 0 type errors.

**Left open deliberately:** `people:create` still exists as an IPC channel with no caller. It is the honest API for a future "add a customer" screen, but nothing stops that screen from reintroducing this bug if it is written the old way.

---

### 14. Customers with Urdu names cannot be found at all

**High** · `SHR-06` · Open · Reproduced

**What happens:** The search only understands English letters and digits. A customer entered as محمد اسلم is saved with **nothing to search on**, and typing the same name into the search box finds nothing. It also strips the customer's name out of the khata's search terms, so that sale becomes findable only by its number, engine number or chassis number.

**Detail:** `normalise()` keeps only `[a-z0-9]`; an Urdu-script name normalises to an empty string and the indexer skips empty terms.

**Where:** `src/main/repositories/searchIndex.ts:24`

**Reproduced:**
```
createPerson({ name: 'محمد اسلم' })
  search_index rows: 0
  search('محمد'):    []
```

**Fix:** Strip by Unicode category rather than an ASCII allowlist — `replace(/[^\p{L}\p{N}]/gu, '')` — which keeps CNIC dash-insensitivity while letting every script through.

---

### 15. CNIC photos can only ever be attached during the sale

**Medium** · `SHR-21` · Open · By inspection

**What happens:** If the photo is not to hand on the day, it never gets in. There is no screen listing who is missing a CNIC scan, and no way to attach one afterwards.

**Detail:** `peopleNeedingImage` exists in the repository, the service, the IPC handlers and the preload bridge — with **zero callers** in the renderer. The spec also asks for a profile photograph and CNIC **front and back**; the app stores one front image, at one moment.

**Where:** `src/main/repositories/people.ts:126` → `src/main/ipc/index.ts:130` → `src/main/preload.ts:18`, unreferenced; `PRD.md:12–14`

---

### 16. A replaced CNIC photo is never backed up, and a restore can keep the wrong one

**Medium** · `SHR-20` · Open · By inspection

**What happens:** The backup skips any photo whose filename it already holds. A replacement photo reuses the same filename, so the backup never learns about it and keeps the old one forever. The same skip-if-exists rule during restore means restoring an older backup can leave a contract printing somebody else's CNIC.

**Detail:** `copyNewImages` justifies the skip on the grounds that "CNIC scans never change once saved" — but `storeCnicImage` always writes to `person-<id>.jpg`, so re-attaching *does* overwrite.

**Where:** `src/main/backup/snapshot.ts:64–78`, `src/main/backup/restore.ts:106–113`, `src/main/files/images.ts:26`

**Fix:** Compare size and mtime rather than mere existence, or give each stored image a content-addressed name so a replacement is a new file.

---

### 17. Deleting a customer strands their guarantors

**Low** · Fixed 27 Aug 2026 · By inspection

**What happened:** When a customer was deleted, people who were only ever guarantors on their sales stayed in the database with nothing attached, along with their photo files.

**Where:** `src/main/services/people.ts:104`

**Fix:** `removePerson` now tracks the guarantor on each contract it erases, and once the cascade is done, deletes any of them left unreferenced by every remaining sale — customer or guarantor — clearing them from the search index and reporting their CNIC photos so the caller removes those files too. A guarantor who still owns a contract, or still guarantees a surviving one, is untouched.

---

## D. Things that show confusing or unhelpful messages

### 18. Re-using a khata number shows database jargon

**High** · `SHR-11` · **Fixed 27 Aug 2026** · Reproduced

**What happened:** The most likely mistake in daily use produced `UNIQUE constraint failed: sales.khata_number`. Stock entry handles the identical situation properly — *"Engine number "E1" is already in stock."* The care went into one screen and not the other.

**What was done:** `createSale` now checks `findSaleByKhata` for the resolved khata number before calling `insertSale`, and throws a plain sentence if it's already taken — checking before the insert rather than catching `SQLITE_CONSTRAINT_UNIQUE`, since the lookup already existed in the same file (used by `generateCashKhataNumber`). It runs inside the sale's own transaction, so a rejected sale still leaves nothing behind (finding 13).

Left out of scope: the "bad reference → `FOREIGN KEY constraint failed`" case from the reproduction is a different, unscoped jargon leak (a stale `motorcycleId` or `customerId`) — this fix only covers the khata-number collision the title names.

**Where:** `src/main/services/sales.ts`

**Verified:**
```
khataNumber '1042', already taken   → "Khata number "1042" is already in use."
khataNumber '1099', free            → ACCEPTED
```

**Files:** `src/main/services/sales.ts`, `src/main/services/sales.test.ts`.

---

### 19. Ten screens fail silently when they cannot load

**High** · `SHR-10` · **Fixed 27 Aug 2026** · By inspection

**What happens:** Ten data loads have no error handling. When they fail the screen sits on "Loading…" or shows an empty list, with nothing telling staff anything is wrong. The sharpest case is New Sale: a failed motorcycle list renders an empty dropdown that looks exactly like *"no bikes in stock"*.

**Where:**
```
NewSale.tsx:63              listStock
RecordPayment.tsx:43        searchPayableAccounts
Search.tsx:33,40            search, listPeople
Dashboard.tsx:16            getSettings
Account.tsx:116             getSettings
CustomerProfile.tsx:27      getPerson + customerHistory
DailyActivity.tsx:28        dayActivity
CompletedSales.tsx:23       completedSales
PersonOwnerActions.tsx:301  customerHistory
```

**Fix:** Settings already does this correctly — `.then(set).catch(setError)` with the error rendered. Applied the same shape to the other eight (`CustomerProfile.tsx` and `PersonOwnerActions.tsx:301` already had it, likely as a side effect of earlier fixes). `Account.tsx:116` kept its safe empty-password fallback but now also surfaces the load error through `NoOwnerPassword` instead of presenting it as "no password set."

---

### 20. Saving settings can half-succeed

**Medium** · `SHR-19` · Fixed 27 Aug 2026 · By inspection

**What happened:** Settings were written one at a time in a loop. A value rejected partway through left the keys before it saved and the keys after it not, with an error on screen that did not say which is which.

**Where:** `src/renderer/screens/Settings.tsx:42–52`

**Fix:** Added a `settings:setMany` channel (`src/main/repositories/settings.ts` → `setManySettings`, wrapped in one `db.transaction()`) validated in one pass by `setManySettingsSchema` (`src/main/ipc/schemas.ts`) — an array of the existing per-key `setSettingSchema` entries, so a bad field anywhere in the batch is rejected before anything is written. `Settings.tsx` now sends every field in a single `api.setManySettings` call instead of looping over `api.setSetting`.

---

## E. Security

### 21. The owner password is handed to the window in plain text, and stored in plain text

**High** · `SHR-08` · Open · By inspection

**What happens:** The Dashboard lock and the customer edit/delete gates all fetch the actual password and compare it in the window. This is the same password that authorises deleting a customer along with every contract and payment behind them. It is stored unencrypted in `showroom.db`, which means it rides inside every backup zip uploaded to Google Drive. DevTools is not disabled.

**Detail:** The comment on `verifyOwnerPassword` says the check lives in the main process "so the guard on an irreversible change cannot be bypassed by the window". That is true of the check — but the secret itself reaches the window anyway.

**Where:** `src/main/repositories/settings.ts:42`, `src/renderer/screens/Dashboard.tsx:16,44`, `src/renderer/screens/Account.tsx:113–117`

**Fix:** Drop `dashboard_password` from the `getAllSettings` response. Add `settings:hasPassword` for the lock screen's "is one set?" question and `settings:verifyPassword` for the unlock, both answered in main. Store a hash, not the password.

---

## F. Things that will get slower over time

### 22. Three screens run a full ledger recalculation over every sale

**Medium** · `SHR-17` · **Fixed 27 Aug 2026** · By inspection

**What happened:** The Dashboard, Alerts and Completed Sales each walked every sale and rebuilt its whole ledger from scratch — roughly eight database lookups per khata. better-sqlite3 is synchronous and this runs on the main process, so the work blocked the **whole app**, not just the screen. The Dashboard is what opens first.

At a few hundred khatas this was fine. At a few thousand it would have been tens of thousands of lookups every time someone clicked the first tab.

**What was done:** Added `getAccountsBySale` in `src/main/services/payments.ts` — the batched sibling of `getAccount`. It fetches installments, allocations, extensions, payments, motorcycles and people once each for the *whole* table (six queries, not six-per-sale), then runs the existing pure `deriveAccount` in memory for every sale. Installment and payment ids are unique across the whole database, so the allocation/extension/due-date lookups need no per-sale slicing — a sale's rows are just looked up by id out of one shared map.

`getDashboard`, `listCollections` and `listCompletedSales` now call `listSales` once, pass the result to `getAccountsBySale` once, and read each account back out of the returned map instead of calling `getAccount` in a loop. `getAccount` itself is untouched and still used everywhere a single khata is opened (Record Payment, Customer Profile, etc.), where a handful of scoped queries is the cheaper choice.

**Where:** `src/main/services/payments.ts` (new `getAccountsBySale`), `src/main/repositories/installments.ts` (`listAllInstallments`), `src/main/repositories/payments.ts` (`allocatedByInstallmentIdAll`, `unappliedCreditBySaleAll`, `earliestDueDateByPaymentIdAll`), `src/main/repositories/extensions.ts` (`allExtensionsByInstallmentId`), `src/main/repositories/people.ts` (`listAllPeople`), `src/main/services/dashboard.ts`, `src/main/services/collections.ts`, `src/main/services/activity.ts`

**Verified:** 982 tests passing (dashboard, collections, activity and payments suites unchanged in behaviour), 0 type errors.

---

### 23. Search cannot use its own index

**Low** · Open · By inspection

Search looks for text anywhere inside a term (`term LIKE '%needle%'`), and the leading wildcard makes `idx_search_term` unusable — every keystroke scans the whole table.

**Where:** `src/main/repositories/searchIndex.ts:69`

---

### 24. Record Payment searches on every keystroke with no delay

**Low** · Open · By inspection

No debounce between letters, and no guard against an earlier query's results arriving after a later one and overwriting them.

**Where:** `src/renderer/screens/RecordPayment.tsx:43`

---

## G. Smaller things

### 25. Printing can hang forever

**Low** · Open · By inspection

The print promise resolves only when the print dialog is answered. Left open, the IPC call never settles and the button stays greyed out.

**Where:** `src/main/printing/receipt.ts:48`, `src/main/printing/contract.ts:77`

---

### 26. Record Payment cannot find an account by CNIC or phone

**Low** · `SHR-23` · **Fixed 27 Aug 2026** · Reproduced

**What happened:** CNIC and phone are indexed only against `person` entities, whose `saleId` is null, and `searchPayableAccounts` skipped any hit with no `saleId` — so typing a CNIC or phone number into Record Payment never led to a payable khata, even though `PRD.md:80–96` lists both as searchable.

**What was done:** `searchPayableAccounts` now resolves a `person` hit to that person's own khatas via `customer_id` (the existing `listSaleIdsByCustomer`, already used by the person-deletion path), rather than baking CNIC/phone into the sale's own indexed terms. Doing it live rather than at index time means a CNIC or phone corrected after the sale was created is found under the new value immediately, with no reindex needed. A person who isn't a customer on any sale — a guarantor-only record, or someone with no sale at all — still resolves to nothing, so finding 26's existing "leaves out people, who are not accounts" behaviour is unchanged.

**Where:** `src/main/services/payments.ts`

**Verified:**
```
search '61101-1234567-1' (customer's CNIC)  → the customer's payable khata
search '03001234567' (customer's phone)     → the same khata
search a CNIC belonging to no sale          → []
```

**Files:** `src/main/services/payments.ts`, `src/main/services/payments.test.ts`. 2 tests added.

---

### 27. A failed preload gives a cryptic message

**Low** · Open · By inspection

The API proxy dereferences `window.showroom` unguarded, so if the preload bridge did not load the first click throws *"Cannot read properties of undefined"* rather than saying the bridge is missing.

**Where:** `src/renderer/ipc.ts:111`

---

### 28. The CNIC image box leaks a little memory

**Low** · Open · By inspection

`ImageDrop` never revokes its object URL on unmount, re-registers the paste listener on every render, and `accept()` has no `catch`.

**Where:** `src/renderer/components/ImageDrop.tsx:22,40–50`

---

### 29. Engine and chassis numbers are compared exactly

**Low** · Open · By inspection

`AB-123` and `ab123` can both be in stock as separate bikes, even though New Sale's lookup deliberately treats them as the same thing.

**Where:** `src/main/db/migrations/001_initial.ts:18–19` vs `src/renderer/screens/NewSale.tsx:11`

---

### 30. The photo path from the database is not checked before deleting

**Low** · Open · By inspection

`resolveImagePath` joins a database string with no containment check, and `deleteStoredImage` runs `rmSync(..., { force: true })` on the result. Safe today because only `storeCnicImage` ever writes that column.

**Where:** `src/main/files/images.ts:46,55`

---

### 31. The search table is missing an index it needs on every write

**Low** · Open · By inspection

`search_index` has no index on `(entity, entity_id)`, which every `indexEntity` delete-then-insert scans for.

**Where:** `src/main/db/migrations/001_initial.ts:79–92`

---

### 32. The logger checks the file on disk before every line

**Low** · Open · By inspection

Two extra syscalls per log entry, and every rejected form field writes a full stack trace.

**Where:** `src/main/logger.ts:22–31`

---

### 33. The backup folder is typed by hand, with no picker and no check

**Medium** · `SHR-18` · **Fixed 28 Aug 2026** · By inspection

**What happened:** The one setting everything else depends on was free text. `createSnapshot` creates the folder recursively, so a mistyped path silently produced a *new* folder, wrote the backups into it, and reported success. Meanwhile the screen tells the owner to point it at Google Drive for Desktop — a long path nobody types correctly by hand.

**What was done:**

- Added a `settings:pickBackupFolder` IPC channel that opens `dialog.showOpenDialog` with `openDirectory` + `createDirectory`. The Backup Folder field in Settings now sits next to a **Choose Folder…** button that fills it from the picker, so the common path never needs typing at all.
- `setSettingSchema` (and therefore `setManySettingsSchema`) now refines `backup_folder`: an empty value still passes, since that is the legitimate "not configured yet" state already handled by `requireFolder` at backup time, but a non-empty value must already exist as a directory — checked with `existsSync` + `statSync(...).isDirectory()`. A typo is refused with *"That folder does not exist. Use "Choose Folder…" or check the path."* instead of quietly creating a new empty folder on the next backup.
- The hand-typed input is left in place (for a folder already synced under a path staff know, or fixing a path on a machine the picker can't reach), but it now goes through the same existence check on save as the picker-filled value.

**Where:** `src/renderer/screens/Settings.tsx`, `src/main/ipc/index.ts`, `src/main/ipc/schemas.ts`, `src/main/preload.ts`, `src/renderer/ipc.ts`

**Verified:**
```
backup_folder: ''                       → ACCEPTED (not configured yet)
backup_folder: '<existing dir>'         → ACCEPTED
backup_folder: '<path that is a file>'  → "That folder does not exist. Use "Choose Folder…" or check the path."
backup_folder: '<path that is missing>' → "That folder does not exist. Use "Choose Folder…" or check the path."
```

**Files:** `src/renderer/screens/Settings.tsx`, `src/renderer/screens/Settings.test.tsx`, `src/main/ipc/index.ts`, `src/main/ipc/schemas.ts`, `src/main/ipc/schemas.test.ts`, `src/main/preload.ts`, `src/renderer/ipc.ts`, `src/renderer/testing/mockApi.ts`, `src/renderer/styles.css`. 6 tests added; 1002 passing, 0 type errors.

---

## Suggested order

1. **5 and 13 together** — same screen, and one causes the mess the other leaves behind. Routing money through the parser that already exists removes the most likely daily error.
2. **1** — the failure mode is a bricked app during the one operation reached for when something has already gone wrong, and the fix is moving three lines above the `db.close()`.
3. **2 and 6** — both single guards against a slipped digit, both currently unrecoverable through the UI.
4. **14 and 8** — one-line fixes with real daily consequences.
5. Everything else by severity.

## What is holding up well

Worth recording, because it shaped how much of the codebase needed suspicion:

- **Transactions are correct and consistent.** A rejected sale leaves the motorcycle available, the receipt counter unburned and no half-written schedule — checked directly.
- **Status and balances are derived on every read rather than stored.** The right call, applied without exception, and it means figures cannot go stale while the app sits closed.
- **Print templates escape their interpolations.**
- **The migration runner, the single-instance lock, and the WAL sidecar handling during restore** are all more careful than they needed to be, and the comments explaining why are unusually good.

The gaps cluster at the edges: the renderer's inputs on the way in, and the operator's recovery paths on the way out.
