# Motorcycle Showroom Management System — Design

**Date:** 2026-08-22
**Status:** Approved
**Source requirements:** `PRD.md`

---

## 1. Context and shape

The showroom currently keeps its records on paper. This system replaces that with a single
digital source of truth for stock, customers, sales contracts, installment ledgers, collections,
and finances, while preserving the showroom's existing business vocabulary and workflows.

Decisions taken during design:

| Decision | Choice | Reason |
| --- | --- | --- |
| Deployment | Single Windows PC, offline-first desktop app | Matches PRD §13. No sync, no concurrency, no server. |
| Stack | Electron + React + SQLite (`better-sqlite3`) | Chromium gives the best printing story for receipts and contracts; Windows packaging via electron-builder is well-trodden; a synchronous data layer suits a single local user. |
| UI language | English interface, Urdu domain terms preserved | Screens read "Khata Number", "Baqaya Raqam", "Muddat Plan". Left-to-right layout throughout. |
| Ledger model | Fixed generated installment schedule | The showroom thinks in numbered installments. Missed counts, partials, and credit all fall out of the data instead of being inferred. |
| Access control | None | Single trusted user on one PC. |
| Printing | In scope | Payment receipts and sale contracts. |
| Importing existing records | In scope | Phase 4, ahead of go-live. |
| Customer images | **CNIC front only** | One image per person. Profile photographs and CNIC back images are deferred — see §11. |
| Backup destination | Google Drive for Desktop sync folder | Zero authentication code; Google's own client handles upload retry and offline queueing. |
| Backup trigger | Manual button, plus automatically on app close | The owner can back up at any moment; the automatic one is a safety net for when they forget. |

---

## 2. Architecture

Electron splits the application into a **renderer** (the window, a React app) and a **main
process** (the engine, which may touch disk, database and printer). The renderer holds no
business logic and issues no SQL; it calls the main process over a typed IPC bridge.

```
┌─ Renderer (React) ───────────────────────────────────┐
│  Stock · Sales · Collections · Payments · Dashboard   │
│  History · Search · Settings                          │
│  No SQL. No business rules. Calls a typed IPC client. │
└───────────────────────┬──────────────────────────────┘
                        │  contextBridge / typed IPC
┌───────────────────────▼──────────────────────────────┐
│  Main process                                         │
│   ipc/          thin handlers; validate input (zod)   │
│   services/     orchestration; owns transactions      │
│   domain/       pure functions; zero I/O              │
│   repositories/ one per aggregate; sole caller of db/ │
│   db/           schema, migrations, the only SQL      │
│   files/        CNIC front images on disk             │
│   printing/     HTML template → Chromium print        │
│   backup/       snapshot / restore                    │
└──────────────────────────────────────────────────────┘
```

### 2.1 Module responsibilities

- **`ipc/`** — one handler per channel. Validates the incoming payload with a zod schema and
  calls exactly one service function. No logic beyond that.
- **`services/`** — orchestrates a complete task: open a transaction, call domain functions,
  persist through repositories, commit. One exported function per user-meaningful action
  (`recordPayment`, `createInstallmentSale`, `grantExtension`).
- **`domain/`** — every business rule, expressed as pure functions. No database access, no file
  access, no reads of the system clock; the current date is always passed in as an argument.
  This is where testing concentrates.
- **`repositories/`** — one per aggregate (people, motorcycles, sales, installments, payments,
  extensions, calls). Accepts and returns domain objects. The only module permitted to call `db/`.
- **`db/`** — schema definition, versioned migrations, connection management. The only module
  containing SQL.
- **`files/`** — accepts an incoming image, normalises it, and writes it to the app-data image
  directory under a name derived from the person's id. Stores a *relative* path in the database,
  never an absolute one, so a database restored onto a different PC still resolves its images.
- **`printing/`** — renders an HTML template with data and prints it via a hidden `BrowserWindow`.
- **`backup/`** — snapshot creation and restore.

### 2.2 Two load-bearing decisions

**All business rules live in `domain/`, and `domain/` is pure.** Schedule generation, payment
allocation, status derivation, missed-payment counting, defaulter classification and dashboard
aggregation are deterministic functions of `(schedule, payments, allocations, extensions, today)`.
They can be tested exhaustively with no database. When the showroom changes its mind about a
rule — and it will — the change lands in one place.

**Derived state is never stored.** The database holds only facts that occurred: schedule rows,
payment records, allocations, extensions, dismissals. It never stores `status`, `missed_count`,
or `is_defaulter`. These are computed at read time.

The reason is specific to this being an offline desktop app: there is no server process to age
accounts overnight. If the shop is shut for two days, a stored `status` column silently goes
stale and the app begins lying about who is overdue. Derived state cannot go stale, and no two
screens can disagree, because they run the same computation. The cost is recalculation on every
account read, which at showroom data volumes is imperceptible.

The same principle covers PRD §10's requirement that monthly financial records be preserved:
they are recomputed from the payment records, which are never deleted, rather than snapshotted
into a separate monthly table that could drift from the ledger.

---

## 3. Data model

```
people                       motorcycles
 ├ name, phone, address       ├ company, model, colour
 ├ cnic                       ├ engine_no  (unique)
 ├ cnic_front_path (nullable) ├ chassis_no (unique)
 └ notes                      ├ cost_price, sale_price
        │                     ├ stock_status: available | sold
        │                     ├ chit_status:  pending   | received
        │                     └ acquired_on
        └───────┬─────────────────────┘
                ▼
             sales
              ├ khata_number  (unique, user-settable)
              ├ type: cash | installment | muddat
              ├ motorcycle_id, customer_id, guarantor_id
              ├ sale_price, advance_amount, opening_baqaya
              ├ sale_date, due_day
              └ notes
                   │
     ┌─────────────┼──────────────┬────────────────┬──────────────┐
     ▼             ▼              ▼                ▼              ▼
installments    payments      extensions    collection_calls  dismissals
 ├ number        ├ receipt_no   ├ installment  ├ called_on      ├ until
 ├ due_date      ├ amount       ├ new_due_date ├ outcome        └ reason
 └ amount        ├ paid_at      ├ reason       └ notes
     ▲           ├ kind         └ granted_on
     │           └ method
     │                 │
     └── allocations ──┘
         (payment_id, installment_id, amount)

settings (key/value)   search_index (entity, entity_id, term)
```

### 3.1 Deliberate modelling choices

**Customers and guarantors share one `people` table.** A guarantor today is frequently a customer
later, and PRD §9 requires payment history to follow a person across purchases. Separate tables
would record the same human twice with no link between the records. Role is a property of the
sale, not of the person.

**Stock status and chit status are independent fields.** PRD §2 lists "available, sold, and
chit-pending" as one set, but they are two axes — a motorcycle can be sold and still awaiting its
chit. Keeping them separate makes "every bike still missing its chit" answerable regardless of
sale state.

**Nothing is ever deleted.** A sold motorcycle keeps its row and links to its sale. "Archive" in
PRD §2 means historical records remain queryable; there is no separate archive store to keep in
step.

**`allocations` is what makes partial payments tractable.** A payment is not merely "Ali paid
3,000" but "3,000 arrived and settled these specific installments by these specific amounts."
Without it, the moment payments stop matching installments one-to-one — the normal case — the
system cannot say which installment is still short.

**Every rupee received is a row in `payments`, including the advance.** There is no money anywhere
in the system that is not a payment record. `sales.advance_amount` exists only as the contract
term used to compute the opening baqaya; the money itself is a payment row. This means the
advance appears in the customer's ledger, in Daily Activity, and can be given a printed receipt —
and it means every income figure has exactly one source rather than two that can disagree.

Payments carry two independent fields, which PRD §8 refers to jointly as "payment type":

- **`kind`** — what the money is *for*: `advance` · `installment` · `opening_balance`
- **`method`** — how it *arrived*: `cash` · `bank` · `other`

`advance` covers money taken at contract time, and for a cash sale that is the entire sale price
as a single payment. `installment` covers money against the schedule. `opening_balance` marks
synthetic payments created by the Phase 4 import, representing money collected before this system
existed; these are excluded from every income figure but appear, clearly labelled, in the
customer's ledger.

Only `installment` payments are allocated to installments. An `advance` is already netted out of
the opening baqaya, so it carries no allocation.

**Money is stored as integer rupees.** No decimal or floating-point columns anywhere. Balances
must reconcile exactly against a paper ledger.

**Dates are stored as `YYYY-MM-DD` text; timestamps as ISO 8601.** `paid_at` records both date
and time, because PRD §12 requires a payment timestamp on the daily activity view.

**Uniqueness is enforced by database constraints**, not UI checks, on: `khata_number`,
`engine_no`, `chassis_no`, `receipt_no`.

**Search uses a maintained index table.** Rather than querying nine tables live, `search_index`
holds searchable terms (name, CNIC, phone, engine no, chassis no, khata no, receipt no) against
the entity they belong to, and is updated in the same transaction as the record it describes.
One query serves the universal search box, and a new searchable field is one line of code.

---

## 4. Business rules

All of the following live in `domain/` as pure functions.

### 4.1 Generating a schedule

An installment or Muddat sale has an **opening baqaya** = `sale_price − advance_amount`. The
showroom may override this figure manually at contract time (PRD §4), in which case the entered
value is used verbatim and no reconciliation against sale price is enforced.

The schedule is generated one of two ways, whichever the user supplies:

- **By installment amount `A`:** produce `n = floor(B / A)` rows of `A`. If a remainder
  `r = B − nA` is greater than zero, append a final row of `r`.
  *Example: B = 145,000, A = 8,500 → seventeen rows of 8,500 (144,500) plus a final row of 500.*
- **By number of installments `n`:** produce `n` rows. The first `n − 1` rows carry
  `A = floor(B / n)`; the final row carries `B − (n − 1)A`, absorbing the difference and so
  always the largest row.
  *Example: B = 145,000, n = 18 → seventeen rows of 8,055 plus a final row of 8,065.*

  `floor` rather than `ceil` matters: with `ceil`, `(n − 1) × A` can exceed `B` and the final row
  goes negative (B = 10, n = 9 gives eight rows of 2 and a final row of −6). With `floor` the
  final row is never smaller than the others. Generating by count requires `n ≤ B` so that every
  row is at least one rupee; the app rejects a larger `n`.

Due dates run monthly from the first due date on the sale's `due_day`. Where a month is shorter
than `due_day` (e.g. day 31 in June), the due date clamps to the last day of that month.

Muddat plans generate the same way, then permit each row's date and amount to be edited
individually, since these are negotiated per customer (PRD §4). Editing a row does not
recalculate the others; the schedule total may therefore differ from the opening baqaya, and the
account screen displays both figures when they diverge.

Creating an installment or Muddat sale with a non-zero advance also creates one payment row of
`kind = 'advance'` for that amount, dated the sale date, with its own receipt number.

Cash sales generate no schedule. The motorcycle is marked sold, one payment row of
`kind = 'advance'` is created for the full sale price, and the sale is settled on its sale date.

### 4.2 Allocating a payment

A payment is applied to the **oldest unpaid installment first**, then spills forward.

```
Owed: #7 short by 5,500 · #8 unpaid 8,500 · #9 unpaid 8,500

Payment of 20,000  ──►  5,500 → #7   Paid
                        8,500 → #8   Paid
                        6,000 → #9   Partial (2,500 short)
```

A payment exceeding everything currently outstanding continues into future installments, marking
them paid ahead of schedule. This is the mechanism by which PRD §6's advance credit suppresses
unnecessary overdue alerts: a prepaid installment is simply Paid when its due date arrives.

Any amount remaining after the final installment is recorded as an allocation with a null
`installment_id`, representing unapplied credit on the sale.

### 4.3 Deriving status

For each installment, let its **effective due date** be its `new_due_date` if an extension exists
for it, otherwise its `due_date`.

| Condition | Status |
| --- | --- |
| Allocated total ≥ amount | **Paid** |
| `0 < allocated total < amount`, effective due date not yet passed | **Partial** |
| Allocated total = 0, effective due date not yet passed | **Due** |
| Allocated total < amount, effective due date passed | **Overdue** |

There are exactly four statuses — Paid, Partial, Due, Overdue — and no others appear anywhere in
the application. Note that a partly paid installment past its date is **Overdue**, not Partial:
once the date passes, the shortfall is what matters.

### 4.4 Defaulters

`missed_count` = the number of installments currently **Overdue**. An account is flagged a
defaulter when `missed_count >= defaulter_threshold`, a value held in Settings and defaulting
to **2**.

This counts overdue *installments*, not overdue *months*: a customer 5,000 short across two
separate installments counts as 2, not 1.

Extensions are granted **per installment**, not per account. An extended installment is not
overdue until its new date passes, and the account remains visible in the collections panel
marked as extended (PRD §7).

Dismissing an alert hides the account from the collections panel until a chosen date. It changes
no balance, deletes no record, and the account continues to appear in every other view.

### 4.5 Completion

A sale is complete when every installment is fully allocated and the outstanding baqaya is zero.
It then leaves the active accounts views and appears in Completed Sales, carrying its motorcycle,
customer, khata number and chit status (PRD §11). Cash sales are complete from creation.

### 4.6 Dashboard figures

All computed at read time. Every income figure reads from `payments` and nothing else, so the
categories always sum to the total.

| Figure | Definition |
| --- | --- |
| Expected profit from active sales | Σ (`sale_price` − motorcycle `cost_price`) over active installment and Muddat sales |
| Capital tied up | Σ outstanding baqaya over all active sales |
| Advance collections | Σ payments in the period where `kind = 'advance'` |
| Installment collections | Σ payments in the period where `kind = 'installment'` |
| Total daily income | Σ payments on that day where `kind ≠ 'opening_balance'` |
| Monthly income | The same, over the calendar month |
| Historical monthly performance | The same computation applied to prior months |

Payments of `kind = 'opening_balance'` are excluded from every income figure. They represent
money collected before the system existed and would otherwise inflate the first period's takings.

---

## 5. Screens

| Screen | PRD | Purpose |
| --- | --- | --- |
| Dashboard | §10 | Expected profit, capital tied up, daily and monthly collections, monthly history |
| Stock | §2, §3 | Inventory list and filters, batch entry, chit-pending view |
| New Sale | §1, §4 | Cash / installment / Muddat; customer and guarantor details and CNIC front image |
| Account | §1, §9 | One sale in full: schedule, payments, person, motorcycle, history |
| Record Payment | §8 | Fast payment entry; prints the receipt |
| Collections | §6, §7 | Defaulters, due soon, extensions, call log, dismissals |
| Daily Activity | §12 | Every payment received on a chosen day, with day total |
| Completed Sales | §11 | Finished contracts |
| Search | §5 | One box across people, motorcycles, sales, payments |
| Settings | §13 | Backup folder, defaulter threshold, receipt prefix, showroom details |

**Batch stock entry** (PRD §2) works by entering the shared details once — company, model, colour,
cost price, sale price — then entering a list of engine and chassis number pairs. Each pair
becomes one motorcycle row.

**Customer payment history** (PRD §9) is reached from the Account screen and from any person
record. Because history is keyed to the person rather than the sale, a returning customer's prior
contracts, late payments and extensions are visible when assessing them for a new purchase.

---

## 6. Cross-cutting concerns

### 6.1 Printing

Receipts and contracts are HTML templates populated with data and printed through a hidden
Chromium window — the same rendering engine that draws the app. Templates are therefore authored
as web pages, and Urdu customer-facing paperwork remains possible later without changing the
mechanism.

Two templates in scope:

- **Payment receipt** — showroom header, receipt number, date and time, customer, khata number,
  amount received, remaining baqaya. Printed from Record Payment.
- **Sale contract** — motorcycle details, customer and guarantor details including CNIC numbers
  and their CNIC front images where present, sale price, advance, baqaya, and the full payment
  schedule. Printed from the Account screen. A missing image simply leaves its space blank; it
  never blocks printing.

Receipt numbers come from a counter and prefix held in Settings, and are assigned **inside the
same database transaction that saves the payment**. Two payments therefore cannot share a number,
and a number cannot be consumed by a payment that failed to save.

### 6.2 Importing existing records

Import runs from Settings and accepts CSV. Motorcycles and people import directly.

Mid-contract accounts are the difficult case — a customer who has already paid six of eighteen
installments. Two paths are supported:

- **Full history available:** import the sale with its original terms, generate the schedule, then
  import each historical payment. Normal allocation produces the correct current state.
- **Only a running total available:** import the sale and generate the schedule, then import a
  single payment for the total already paid, with `kind = 'opening_balance'`, dated the sale's
  start. Allocation settles the earliest installments, reproducing the correct position.

Opening-balance payments appear in the customer's ledger, clearly labelled, and are excluded from
all income reporting.

Import runs inside a transaction and reports a per-row summary. A file with any invalid row is
rejected in full rather than partially applied.

### 6.3 CNIC image capture and storage

One image per person: the front of the CNIC. It is **optional**, and a sale is never blocked by a
missing one — the showroom must be able to record a contract when the scanner is down or the card
is not to hand.

**Getting an image in.** Three routes, all cheap because Chromium provides them:

- **Browse** — a normal file picker. Covers scanners and any image already on the PC.
- **Drag and drop** onto the image box.
- **Ctrl+V paste** — the one that matters most in practice. If the customer sent their CNIC over
  WhatsApp, the owner copies it from WhatsApp Web and pastes it straight in, with no saving,
  no Downloads folder, and no picking the wrong file.

Webcam capture is deliberately not in Phase 1. It is the only route needing real camera code, and
it can be added later without disturbing anything else if the showroom wants it.

**Normalising on the way in.** A phone photo of a CNIC is 3–4 MB. On import the app resizes it to
1600px on the long edge and re-encodes it as JPEG, landing around 200 KB — still comfortably
readable, roughly 20× smaller. This is what keeps the image library and its backup manageable.
Whatever format arrives (JPEG, PNG, HEIC from a phone), what gets stored is a JPEG.

**Replacing.** A blurred scan gets retaken. Replacing a person's image is an action on the person
record and does not require editing any sale. The old file is overwritten.

**Tracking what's missing.** Because the image is optional, the Stock screen's chit-pending
pattern is reused for people: a filter lists every person on an active sale with no CNIC image, so
nothing is quietly forgotten. Same habit, same place, no new concept for staff to learn.

### 6.4 Backup

Two kinds of data are backed up, and they are handled differently because they behave
differently.

**The database changes constantly and is small.** Every backup writes a fresh timestamped zip of
it — a few megabytes — produced using SQLite's own backup mechanism so the copy is never captured
mid-write.

**CNIC images never change and are comparatively large.** A saved scan is never edited, so
re-copying it on every backup would upload the same unchanging files indefinitely. Instead each
image is copied to the destination **once**, the first time a backup runs after it was saved, and
then left alone. In practice a backup copies the handful of images added since the last one —
usually none — and pruning never touches them.

At roughly 200 KB per person this stays small: even a thousand customers is about 200 MB of
images, uploaded once over the life of the showroom rather than nightly.

The destination is a folder chosen in Settings, expected to be the **Google Drive for Desktop**
sync folder on the showroom PC (for example `C:\Users\<user>\My Drive\ShowroomBackup\`). Google
Drive for Desktop is installed and signed in once on that machine; thereafter it uploads anything
written to that folder and queues uploads while offline. The application writes a file to a
folder and nothing more — it holds no Google credentials, performs no network calls, and needs no
retry logic of its own.

**Two triggers:**

- **The Backup button**, prominent in Settings, run by the owner whenever they want. It reports
  plainly when it finishes: the database file written, its size, how many new images were copied,
  and the time.
- **Automatically on app close**, as a safety net for the times nobody remembers to press it.

Database snapshots being a few megabytes each makes retention effectively free, so the default is
to keep the most recent **sixty** — roughly two months of daily use — with older ones pruned. The
count is configurable in Settings. Images are never pruned; there is only ever one copy of each.

One consequence of a sync folder is worth stating plainly: deleting an old snapshot there also
removes it from Google Drive, so the retained count is the showroom's actual recovery history
rather than local housekeeping. Sixty small files is cheap enough that this should never bind. The
app never prunes a file it did not itself create.

Restore is initiated from Settings: choose a snapshot, confirm, and the app copies back any images
it is missing, replaces its database, and restarts. The current database is snapshotted
immediately beforehand, so a restore chosen by mistake is itself reversible.

A restored database may reference an image that is absent — if, say, the destination folder was
cleared by hand. That is not treated as an error: the person record loads normally and shows a
placeholder where the scan would be, and the person appears in the missing-image list so it can
be recaptured.

Settings displays the timestamp of the last snapshot written and warns if it exceeds seven days.
That is the app's only available signal that backups may have stopped — it can confirm it wrote
the file, but not that Google uploaded it.

---

## 7. Error handling

- **Transactions.** Every write is one all-or-nothing SQLite transaction. A payment, its
  allocations, its receipt number and its search index entries either all commit or none do.
- **Validation at the boundary.** IPC handlers validate payloads with zod before any service or
  domain code runs. Invalid input never reaches the rules.
- **Constraints in the database.** Uniqueness for khata, engine, chassis and receipt numbers is a
  database constraint. Duplicates are impossible rather than merely guarded against.
- **Images.** The file is written to disk before its path is saved, so a crash leaves an orphaned
  file rather than a database row pointing at nothing. An orphan is harmless. A missing file
  renders a placeholder and lists the person as needing a scan; it never fails a screen or a
  printout.
- **Unexpected failures.** Written to a rotating log file in the app-data directory and surfaced
  as a readable message including the log's location. No blank window, no silent failure.
- **Migrations.** Run on startup inside a transaction. A snapshot is taken before any migration.
  A failed migration rolls back and the app reports it rather than starting on a half-migrated
  database.

---

## 8. Testing

- **`domain/` — the bulk of the suite.** Table-driven unit tests requiring no database: schedule
  generation by amount and by count, remainder handling, month-end date clamping, allocation
  across partials, overpayment spilling into future installments, unapplied credit, status
  derivation at each boundary, extension effects, defaulter counting at the threshold, and each
  dashboard figure.
- **Repositories and services.** Tested against a real in-memory SQLite database, focusing on
  transaction rollback, uniqueness enforcement, and receipt-number assignment under failure.
- **End-to-end.** A small number of full walkthroughs driving the packaged app: create an
  installment sale, take three payments including one partial, verify the account screen, the
  collections panel and the daily activity total all agree.

Vitest is the test runner.

---

## 9. Build phases

Each phase ends with something the showroom could use.

**Phase 1 — The spine.** Project setup, database and migrations, people with CNIC front image
capture, stock with batch entry, all three sale types, schedule generation, payment recording with
allocation, the Account screen, universal search, and receipt printing. Receipt printing belongs
here because a payment that cannot produce a receipt is not usable in a real showroom.

**Phase 2 — Collections.** Defaulter panel, due alerts, per-installment extensions, collection
call tracking, alert dismissal, Daily Activity, Completed Sales.

**Phase 3 — The money view.** Dashboard, monthly history, contract printing.

**Phase 4 — Go-live.** Backup and restore first, then import of existing records. That order is
deliberate: import is the first moment real data enters the system, and the safety net should
exist before it does.

Only Phase 1 is covered by the first implementation plan. Later phases get their own.

---

## 10. Assumptions

Recorded so they can be checked against the showroom rather than discovered later.

1. The defaulter threshold counts overdue *installments*, not overdue *months*, and defaults to 2.
2. Extensions apply to a single installment, not to a whole account.
3. Muddat profit is derived as `sale_price − cost_price`; no separate margin field is stored.
4. A manually entered opening baqaya overrides the computed figure without reconciliation.
5. Google Drive for Desktop will be installed and signed in on the showroom PC once, by the
   showroom, before go-live.
6. One person operates the PC. No login, and every figure including cost prices and profit is
   visible to whoever is sitting at it.

---

## 11. Deferred scope

**Profile photographs and CNIC back images — deferred, not dropped.**

PRD §1 requires a profile photograph plus CNIC front *and* back images for each customer and
guarantor. The showroom has agreed to collect the **CNIC front only**, so that is what is built.
No profile photo, no CNIC back: no columns for them, no capture controls, no unused fields added
in anticipation.

Adding them later is deliberately cheap, because the hard parts already exist. `files/`, the
image normalisation, the capture controls, the missing-image list and the copy-once backup are
all built in Phase 1 for the one image. Extending to three is a schema migration adding two
nullable paths and reusing the same components on the person form. Nothing structural changes.

Webcam capture is also deferred, for the same reason — the other three input routes cover every
current workflow, and camera code is the only part that would be new.

These are the places the system knowingly falls short of the PRD, recorded here so they are
decisions on the record rather than omissions discovered later.
