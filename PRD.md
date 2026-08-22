# Motorcycle Showroom Management System

## 1. Customer & Sales Record Management

The system shall maintain a complete digital record for every motorcycle sale contract, including customer, guarantor, motorcycle, pricing, payment terms, and supporting documents.

Each sale shall have a unique **Khata/Ledger Number** that can be manually specified when necessary to match the showroom's physical records.

The system shall maintain customer and guarantor identification records, including:

* Name and contact information
* CNIC number
* Profile photograph
* CNIC front and back images

**Why:** To maintain complete, verifiable customer records and preserve consistency between digital and physical showroom records.

---

## 2. Motorcycle Stock & Inventory

The system shall maintain the showroom's complete motorcycle inventory, including:

* Company and model
* Color
* Cost price
* Sale price
* Engine number
* Chassis number
* Stock status

The system shall support efficient entry of multiple motorcycles with shared details.

Motorcycles shall remain in the system throughout their lifecycle, with clear distinction between available, sold, and chit-pending motorcycles.

The system shall maintain an archive of historical stock records.

**Why:** To provide accurate visibility into current stock, sold motorcycles, and historical inventory without losing records.

---

## 3. Open Chit Management

The system shall track the physical document status of each motorcycle's open chit as **Pending** or **Received**.

The system shall allow the showroom to identify motorcycles whose chit documents have not yet been received.

**Why:** To prevent missing or unresolved motorcycle documentation from being overlooked.

---

## 4. Sales & Contract Management

The system shall support three types of sales:

### Cash Sale

A cash sale shall record the motorcycle as sold and the sale as fully settled.

### Standard Installment Sale

The system shall support installment-based motorcycle sales with:

* Customer and guarantor information
* Motorcycle information
* Sale price
* Advance payment
* Remaining balance
* Payment schedule
* Payment due day
* Installment amount

The showroom shall be able to manually specify the initial **Baqaya Raqam (remaining balance)** when required.

### Short-Term / Muddat Plan

The system shall support short-term payment agreements lasting approximately 2–5 months, including flexible payment schedules and customized profit margins.

**Why:** To support the different payment and financing arrangements used by the showroom.

---

## 5. Sales & Inventory Search

The system shall provide a universal search capability across important showroom records.

Users shall be able to search using information such as:

* Customer name
* CNIC
* Phone number
* Engine number
* Chassis number
* Khata number
* Receipt number

Installment-related searches shall also support price-based searching when required.

**Why:** To allow staff to quickly locate any customer, motorcycle, sale, or payment record.

---

## 6. Debt & Collection Management

The system shall continuously track outstanding balances for installment and Muddat customers.

For every active account, the system shall show:

* Upcoming payment due date
* Current amount due
* Outstanding balance
* Missed payment count
* Payment status

Accounts with repeated missed payments shall be clearly identified as **defaulters**.

Partial payments shall leave the unpaid amount attached to the customer's outstanding balance and carry it into future payment cycles.

Advance payments shall create credit against future installments and prevent unnecessary overdue alerts while the credit remains available.

**Why:** To give the showroom a clear picture of who owes money, how much they owe, and which customers require collection follow-up.

---

## 7. Collection Alerts & Follow-Up

The system shall provide an active collection/defaulter panel for customers requiring payment follow-up.

The system shall support:

* Defaulter identification
* Payment due alerts
* Missed-payment tracking
* Temporary payment extensions
* Collection call tracking
* Last-contact information
* Dismissing/waiving an alert without deleting the customer's debt record

Extended accounts shall remain visible while being clearly identified as extended.

**Why:** To help showroom staff systematically follow up on overdue customers without losing debt history.

---

## 8. Payment & Receipt Management

Every customer payment shall be recorded with:

* Payment date and time
* Customer
* Khata number
* Amount
* Receipt number
* Payment type

The system shall maintain the customer's complete payment history.

**Why:** To provide reliable financial records and prevent payment disputes or missing receipt information.

---

## 9. Customer Payment History & Credit Record

The system shall provide a complete lifetime payment history for every customer.

The history shall show:

* Payment dates
* Amounts paid
* Receipt numbers
* Payment status
* Late payments
* Extended payments
* Payment reliability

The history shall remain accessible when a customer purchases another motorcycle.

**Why:** To help the showroom evaluate a repeat customer's previous payment behavior and credit reliability.

---

## 10. Financial Dashboard & Analytics

The system shall provide an overall financial dashboard showing important showroom financial information, including:

* Expected profit from active sales
* Capital currently tied up in installment sales
* Advance collections
* Installment collections
* Total daily income
* Monthly income
* Historical monthly financial performance

The dashboard shall provide daily collection information for each day of the month and distinguish between different income categories.

Monthly financial records shall be preserved for historical review.

**Why:** To allow the showroom owner to understand current cash flow, outstanding capital, expected profit, and historical financial performance.

---

## 11. Completed Sales

The system shall maintain a dedicated history of completed sales.

A sale shall be considered completed when its outstanding balance reaches zero.

The completed sales history shall include:

* Cash sales
* Fully paid installment sales
* Fully paid Muddat plans
* Motorcycle information
* Customer information
* Khata number
* Open chit status

**Why:** To preserve a permanent history of completed business transactions without mixing them with active accounts.

---

## 12. Daily Activity & Collection History

The system shall provide a daily activity view showing all payments received on a selected day.

It shall provide:

* Total daily collection
* Payment timestamp
* Customer name
* Khata number
* Receipt number
* Amount collected

**Why:** To allow staff and management to reconcile daily collections and quickly verify individual transactions.

---

## 13. Data Safety & Backup

The application shall continue providing its core functionality without an internet connection.

The system shall protect showroom records and supporting customer documents from accidental data loss.

The system shall support manual or automated backup of the application's data and documents to an external/cloud storage location when connectivity is available.

**Why:** The showroom must be able to operate during internet outages while still having a reliable way to recover its business data.

---

## 14. Core Business Outcome

The system shall provide the showroom with a single reliable source of truth for:

* Motorcycle inventory
* Customer and guarantor records
* Sales contracts
* Installment and Muddat plans
* Outstanding debts
* Payment collections
* Receipt records
* Defaulter follow-up
* Customer payment history
* Daily and monthly finances
* Completed sales
* Motorcycle documentation
* Historical business records

The primary goal is to **replace fragmented physical/manual record keeping with a reliable digital showroom management system while preserving the business rules and workflows of the existing showroom.**
