export const up = `
CREATE TABLE people (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  name            TEXT NOT NULL,
  phone           TEXT,
  address         TEXT,
  cnic            TEXT,
  cnic_front_path TEXT,
  notes           TEXT,
  created_at      TEXT NOT NULL
);

CREATE TABLE motorcycles (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  company      TEXT NOT NULL,
  model        TEXT NOT NULL,
  colour       TEXT,
  engine_no    TEXT NOT NULL UNIQUE,
  chassis_no   TEXT NOT NULL UNIQUE,
  cost_price   INTEGER NOT NULL,
  sale_price   INTEGER NOT NULL,
  stock_status TEXT NOT NULL DEFAULT 'available'
               CHECK (stock_status IN ('available','sold')),
  chit_status  TEXT NOT NULL DEFAULT 'pending'
               CHECK (chit_status IN ('pending','received')),
  acquired_on  TEXT NOT NULL,
  created_at   TEXT NOT NULL
);

CREATE TABLE sales (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  khata_number   TEXT NOT NULL UNIQUE,
  type           TEXT NOT NULL CHECK (type IN ('cash','installment','muddat')),
  motorcycle_id  INTEGER NOT NULL REFERENCES motorcycles(id),
  customer_id    INTEGER NOT NULL REFERENCES people(id),
  guarantor_id   INTEGER REFERENCES people(id),
  sale_price     INTEGER NOT NULL,
  advance_amount INTEGER NOT NULL DEFAULT 0,
  opening_baqaya INTEGER NOT NULL DEFAULT 0,
  sale_date      TEXT NOT NULL,
  due_day        INTEGER,
  notes          TEXT,
  created_at     TEXT NOT NULL
);

CREATE TABLE installments (
  id       INTEGER PRIMARY KEY AUTOINCREMENT,
  sale_id  INTEGER NOT NULL REFERENCES sales(id),
  number   INTEGER NOT NULL,
  due_date TEXT NOT NULL,
  amount   INTEGER NOT NULL,
  UNIQUE (sale_id, number)
);

CREATE TABLE payments (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  sale_id    INTEGER NOT NULL REFERENCES sales(id),
  receipt_no TEXT NOT NULL UNIQUE,
  amount     INTEGER NOT NULL,
  paid_at    TEXT NOT NULL,
  kind       TEXT NOT NULL
             CHECK (kind IN ('advance','installment','opening_balance')),
  method     TEXT NOT NULL CHECK (method IN ('cash','bank','other')),
  notes      TEXT
);

CREATE TABLE allocations (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  payment_id     INTEGER NOT NULL REFERENCES payments(id),
  installment_id INTEGER REFERENCES installments(id),
  amount         INTEGER NOT NULL
);

CREATE TABLE settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE search_index (
  entity    TEXT NOT NULL CHECK (entity IN ('person','motorcycle','sale','payment')),
  entity_id INTEGER NOT NULL,
  sale_id   INTEGER,
  term      TEXT NOT NULL,
  label     TEXT NOT NULL
);

CREATE INDEX idx_installments_sale   ON installments (sale_id);
CREATE INDEX idx_payments_sale       ON payments (sale_id);
CREATE INDEX idx_payments_paid_at    ON payments (paid_at);
CREATE INDEX idx_allocations_payment ON allocations (payment_id);
CREATE INDEX idx_allocations_inst    ON allocations (installment_id);
CREATE INDEX idx_search_term         ON search_index (term);
CREATE INDEX idx_motorcycles_stock   ON motorcycles (stock_status);
CREATE INDEX idx_motorcycles_chit    ON motorcycles (chit_status);
`;
