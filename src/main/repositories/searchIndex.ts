import type { Db } from '../db/connection';

export type SearchEntity = 'person' | 'motorcycle' | 'sale' | 'payment';

export interface SearchHit {
  entity: SearchEntity;
  entityId: number;
  saleId: number | null;
  label: string;
}

export interface IndexEntry {
  entity: SearchEntity;
  entityId: number;
  saleId: number | null;
  label: string;
  terms: (string | null | undefined)[];
}

/**
 * Lowercase and strip punctuation, so a CNIC stored as 61101-1234567-1 is
 * found by typing it with dashes, without dashes, or by any fragment.
 */
function normalise(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, '');
}

/** Drops every term for one entity, so a deleted record stops turning up in search. */
export function removeEntityFromIndex(db: Db, entity: SearchEntity, entityId: number): void {
  db.prepare('DELETE FROM search_index WHERE entity = ? AND entity_id = ?').run(entity, entityId);
}

export function indexEntity(db: Db, entry: IndexEntry): void {
  removeEntityFromIndex(db, entry.entity, entry.entityId);

  const statement = db.prepare(
    'INSERT INTO search_index (entity, entity_id, sale_id, term, label) VALUES (?, ?, ?, ?, ?)',
  );

  for (const term of entry.terms) {
    if (!term) continue;
    const normalised = normalise(term);
    if (!normalised) continue;
    statement.run(entry.entity, entry.entityId, entry.saleId, normalised, entry.label);
  }
}

/**
 * A sale's own indexed label. Lets a hit on something belonging to the sale —
 * a receipt, say — be shown under the account's name instead, without
 * restating the label format the sale was indexed with.
 */
export function saleLabel(db: Db, saleId: number): string | null {
  const row = db
    .prepare("SELECT label FROM search_index WHERE entity = 'sale' AND entity_id = ? LIMIT 1")
    .get(saleId) as { label: string } | undefined;

  return row?.label ?? null;
}

export function searchIndex(db: Db, query: string, limit = 50): SearchHit[] {
  const needle = normalise(query);
  if (!needle) return [];

  const rows = db
    .prepare(
      `SELECT entity, entity_id AS entityId, sale_id AS saleId, label
       FROM search_index
       WHERE term LIKE ?
       GROUP BY entity, entity_id
       ORDER BY label
       LIMIT ?`,
    )
    .all(`%${needle}%`, limit) as SearchHit[];

  return rows;
}
