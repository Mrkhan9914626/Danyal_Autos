import type { JSX } from 'react';
import { useEffect, useState } from 'react';
import { api } from '../ipc';
import { Field } from '../components/Field';
import type { SearchHit } from '../../main/repositories/searchIndex';
import type { PersonRow } from '../../main/repositories/people';

const ENTITY_LABELS: Record<SearchHit['entity'], string> = {
  person: 'Customer',
  sale: 'Sale',
  motorcycle: 'Motorcycle',
  payment: 'Receipt',
};

export function Search({
  onOpenAccount,
  onOpenCustomer,
}: {
  onOpenAccount: (saleId: number) => void;
  onOpenCustomer: (personId: number) => void;
}): JSX.Element {
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [searched, setSearched] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [customers, setCustomers] = useState<PersonRow[]>([]);
  const [customersError, setCustomersError] = useState<string | null>(null);

  useEffect(() => {
    setSearchError(null);
    if (!query.trim()) {
      setHits([]);
      setSearched(false);
      return;
    }
    api
      .search({ query })
      .then((results) => {
        setHits(results);
        setSearched(true);
      })
      .catch((err) => setSearchError(err instanceof Error ? err.message : String(err)));
  }, [query]);

  useEffect(() => {
    api
      .listPeople()
      .then(setCustomers)
      .catch((err) => setCustomersError(err instanceof Error ? err.message : String(err)));
  }, []);

  return (
    <>
      <h2>Customers</h2>

      <div className="panel">
        <Field
          label="Search"
          hint="Customer name, CNIC, phone, engine number, chassis number, khata number or receipt number."
        >
          <input
            className="search-bar"
            aria-label="Search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </Field>
      </div>

      {searchError && (
        <div className="panel">
          <p className="error">{searchError}</p>
        </div>
      )}

      {searched && !searchError && (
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

          {hits.length === 0 && <p className="empty">Nothing found for that search.</p>}
        </div>
      )}

      <div className="panel">
        <h3>All Customers</h3>
        {customersError && <p className="error">{customersError}</p>}
        {customers.map((person) => (
          <button key={person.id} className="hit" onClick={() => onOpenCustomer(person.id)}>
            <div>{person.name}</div>
            {(person.cnic ?? person.phone) && (
              <span className="field-hint">
                {[person.cnic, person.phone].filter(Boolean).join(' — ')}
              </span>
            )}
          </button>
        ))}
        {!customersError && customers.length === 0 && <p className="empty">No customers yet.</p>}
      </div>
    </>
  );
}
