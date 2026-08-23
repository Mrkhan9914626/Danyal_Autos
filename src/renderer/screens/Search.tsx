import type { JSX } from 'react';
import { useEffect, useState } from 'react';
import { api } from '../ipc';
import { Field } from '../components/Field';
import type { SearchHit } from '../../main/repositories/searchIndex';

const ENTITY_LABELS: Record<SearchHit['entity'], string> = {
  person: 'Customer',
  sale: 'Sale',
  motorcycle: 'Motorcycle',
  payment: 'Receipt',
};

export function Search({
  onOpenAccount,
}: {
  onOpenAccount: (saleId: number) => void;
}): JSX.Element {
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [searched, setSearched] = useState(false);

  useEffect(() => {
    if (!query.trim()) {
      setHits([]);
      setSearched(false);
      return;
    }
    void api.search({ query }).then((results) => {
      setHits(results);
      setSearched(true);
    });
  }, [query]);

  return (
    <>
      <h2>Search</h2>

      <div className="panel">
        <Field
          label="Search"
          hint="Customer name, CNIC, phone, engine number, chassis number, khata number or receipt number."
        >
          <input aria-label="Search" value={query} onChange={(e) => setQuery(e.target.value)} />
        </Field>
      </div>

      <div className="panel">
        {hits.map((hit) => (
          <button
            key={`${hit.entity}-${hit.entityId}`}
            className="hit"
            disabled={hit.saleId === null}
            onClick={() => hit.saleId !== null && onOpenAccount(hit.saleId)}
          >
            <span className="field-hint">{ENTITY_LABELS[hit.entity]}</span>
            <div>{hit.label}</div>
          </button>
        ))}

        {searched && hits.length === 0 && (
          <p className="empty">Nothing found for that search.</p>
        )}
        {!searched && <p className="empty">Start typing to search.</p>}
      </div>
    </>
  );
}
