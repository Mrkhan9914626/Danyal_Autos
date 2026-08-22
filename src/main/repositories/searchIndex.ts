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

export function indexEntity(db: Db, entry: IndexEntry): void {
  db.prepare('DELETE FROM search_index WHERE entity = ? AND entity_id = ?').run(
    entry.entity,
    entry.entityId,
  );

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
