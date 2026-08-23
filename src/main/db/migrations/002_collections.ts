export const up = `
CREATE TABLE extensions (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  installment_id INTEGER NOT NULL UNIQUE REFERENCES installments(id),
  new_due_date   TEXT NOT NULL,
  reason         TEXT,
  granted_on     TEXT NOT NULL
);

CREATE TABLE collection_calls (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  sale_id   INTEGER NOT NULL REFERENCES sales(id),
  called_on TEXT NOT NULL,
  outcome   TEXT NOT NULL
            CHECK (outcome IN ('promised','no_answer','refused','paid','other')),
  notes     TEXT
);

CREATE TABLE dismissals (
  id      INTEGER PRIMARY KEY AUTOINCREMENT,
  sale_id INTEGER NOT NULL REFERENCES sales(id),
  until   TEXT NOT NULL,
  reason  TEXT,
  made_on TEXT NOT NULL
);

CREATE INDEX idx_calls_sale       ON collection_calls (sale_id);
CREATE INDEX idx_dismissals_sale  ON dismissals (sale_id);
`;
