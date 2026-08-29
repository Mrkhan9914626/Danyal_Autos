// SHR-23: `term LIKE '%needle%'` has a leading wildcard, so the old
// `idx_search_term` index could never be used — every keystroke scanned the
// whole table. FTS5's trigram tokenizer indexes every 3-letter slice of each
// term, which lets SQLite answer a `%needle%` LIKE query straight from the
// index instead of a full scan. The query in searchIndex.ts is unchanged.
export const up = `
CREATE VIRTUAL TABLE search_index_new USING fts5(
  entity UNINDEXED,
  entity_id UNINDEXED,
  sale_id UNINDEXED,
  term,
  label UNINDEXED,
  tokenize = 'trigram'
);

INSERT INTO search_index_new (entity, entity_id, sale_id, term, label)
SELECT entity, entity_id, sale_id, term, label FROM search_index;

DROP INDEX idx_search_term;
DROP TABLE search_index;
ALTER TABLE search_index_new RENAME TO search_index;
`;
