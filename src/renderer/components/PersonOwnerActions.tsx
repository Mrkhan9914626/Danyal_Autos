import { useEffect, useState } from 'react';
import type { JSX } from 'react';
import { api } from '../ipc';
import { Field } from './Field';
import { formatRupees } from '../../main/domain/money';
import { NO_PASSWORD_SET } from '../../main/domain/ownerPassword';
import type { PersonRow } from '../../main/repositories/people';

export type OwnerAction = 'edit' | 'delete';

/** An emptied box is stored as null, never as an empty string. */
function blankToNull(value: string): string | null {
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
}

/**
 * Shown when Edit or Delete was pressed but no owner password exists yet. With
 * nothing to prove the owner is the one at the keyboard, both actions are
 * refused rather than waved through. The main process refuses them too — this
 * is only so the reason is given up front instead of after a filled-in form.
 */
export function NoOwnerPassword({
  loadError,
  onClose,
}: {
  /** Set when the block is due to the password failing to load, not because none is set. */
  loadError?: string | null;
  onClose: () => void;
}): JSX.Element {
  return (
    <div className="panel">
      <h3>Owner Password Required</h3>
      <p className="error">
        {loadError ? `Could not check the owner password: ${loadError}` : NO_PASSWORD_SET}
      </p>
      <p className="field-hint">
        Editing and deleting a customer both need it, so that only you can change these records.
      </p>
      <div className="button-row">
        <button onClick={onClose}>Close</button>
      </div>
    </div>
  );
}

/**
 * The password is compared here only so a wrong one is caught before the owner
 * fills in a whole form. The main process checks it again before touching the
 * database, and that check is the one that counts.
 */
export function PasswordGate({
  action,
  expected,
  onPass,
  onCancel,
}: {
  action: OwnerAction;
  expected: string;
  onPass: (password: string) => void;
  onCancel: () => void;
}): JSX.Element {
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(null);

  function submit(): void {
    if (value === expected) {
      onPass(value);
    } else {
      setError('Incorrect password.');
    }
  }

  return (
    <div className="panel">
      <h3>Owner Password</h3>
      <p className="field-hint">
        {action === 'edit'
          ? 'Changing the details on this sale needs the Dashboard password.'
          : 'Deleting a customer needs the Dashboard password.'}
      </p>
      <Field label="Password">
        <input
          type="password"
          autoFocus
          value={value}
          onChange={(e) => {
            setValue(e.target.value);
            setError(null);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') submit();
          }}
        />
      </Field>
      <div className="button-row">
        <button className="primary" onClick={submit}>Continue</button>
        <button onClick={onCancel}>Cancel</button>
      </div>
      {error && <p className="error">{error}</p>}
    </div>
  );
}

/** The editable half of a person, with every empty box held as ''. */
interface PersonFields {
  name: string;
  fatherName: string;
  phone: string;
  address: string;
  cnic: string;
  notes: string;
}

function fieldsOf(person: PersonRow): PersonFields {
  return {
    name: person.name,
    fatherName: person.fatherName ?? '',
    phone: person.phone ?? '',
    address: person.address ?? '',
    cnic: person.cnic ?? '',
    notes: person.notes ?? '',
  };
}

/**
 * Compared after trimming, because that is the shape the boxes are saved in —
 * so trailing spaces alone are not a change worth a write.
 */
function isChanged(person: PersonRow, fields: PersonFields): boolean {
  const stored = fieldsOf(person);
  return (Object.keys(stored) as (keyof PersonFields)[]).some(
    (key) => stored[key].trim() !== fields[key].trim(),
  );
}

/**
 * The two names on a sale are edited on one form, so a visit that corrects
 * both takes one password and one Save. Each section carries the role in the
 * name a screen reader reads out, since "Name" alone would be two boxes.
 */
function PersonSection({
  role,
  fields,
  autoFocus,
  onChange,
}: {
  role: string;
  fields: PersonFields;
  autoFocus: boolean;
  onChange: (next: PersonFields) => void;
}): JSX.Element {
  function set(key: keyof PersonFields) {
    return (e: { target: { value: string } }) => onChange({ ...fields, [key]: e.target.value });
  }

  return (
    <div className="person-section">
      <div className="person-section-title">{role}</div>
      <div className="row">
        <Field label="Name">
          <input
            aria-label={`${role} Name`}
            autoFocus={autoFocus}
            value={fields.name}
            onChange={set('name')}
          />
        </Field>
        <Field label="Father Name">
          <input
            aria-label={`${role} Father Name`}
            value={fields.fatherName}
            onChange={set('fatherName')}
          />
        </Field>
      </div>
      <div className="row">
        <Field label="Phone">
          <input aria-label={`${role} Phone`} value={fields.phone} onChange={set('phone')} />
        </Field>
        <Field label="CNIC">
          <input aria-label={`${role} CNIC`} value={fields.cnic} onChange={set('cnic')} />
        </Field>
      </div>
      <Field label="Address">
        <input aria-label={`${role} Address`} value={fields.address} onChange={set('address')} />
      </Field>
      <Field label="Notes">
        <input aria-label={`${role} Notes`} value={fields.notes} onChange={set('notes')} />
      </Field>
    </div>
  );
}

export function EditPeopleForm({
  customer,
  guarantor,
  password,
  onSaved,
  onCancel,
}: {
  customer: PersonRow;
  /** Null on a sale nobody stood behind, and then only the customer is shown. */
  guarantor: PersonRow | null;
  password: string;
  onSaved: () => void;
  onCancel: () => void;
}): JSX.Element {
  const [customerFields, setCustomerFields] = useState(() => fieldsOf(customer));
  const [guarantorFields, setGuarantorFields] = useState<PersonFields | null>(() =>
    guarantor ? fieldsOf(guarantor) : null,
  );
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  function payload(fields: PersonFields) {
    return {
      name: fields.name.trim(),
      fatherName: blankToNull(fields.fatherName),
      phone: blankToNull(fields.phone),
      address: blankToNull(fields.address),
      cnic: blankToNull(fields.cnic),
      notes: blankToNull(fields.notes),
    };
  }

  async function submit(): Promise<void> {
    if (customerFields.name.trim() === '') {
      setError('Customer name cannot be empty.');
      return;
    }
    if (guarantorFields && guarantorFields.name.trim() === '') {
      setError('Guarantor name cannot be empty.');
      return;
    }

    setSaving(true);
    try {
      // Only the person actually edited is written. Should the second write
      // fail, the first one stands and the form stays open saying why, so the
      // owner can see what is left to do rather than losing both changes.
      if (isChanged(customer, customerFields)) {
        await api.updatePerson({ personId: customer.id, password, ...payload(customerFields) });
      }
      if (guarantor && guarantorFields && isChanged(guarantor, guarantorFields)) {
        await api.updatePerson({ personId: guarantor.id, password, ...payload(guarantorFields) });
      }
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setSaving(false);
    }
  }

  return (
    <div className="panel">
      <h3>Edit Details</h3>
      <PersonSection
        role="Customer"
        fields={customerFields}
        autoFocus
        onChange={setCustomerFields}
      />
      {guarantorFields && (
        <PersonSection
          role="Guarantor"
          fields={guarantorFields}
          autoFocus={false}
          onChange={setGuarantorFields}
        />
      )}
      <p className="field-hint">The CNIC photo is not changed here.</p>
      <div className="button-row">
        <button className="primary" disabled={saving} onClick={() => void submit()}>
          Save Changes
        </button>
        <button onClick={onCancel}>Cancel</button>
      </div>
      {error && <p className="error">{error}</p>}
    </div>
  );
}

/**
 * A delete here is not just the person — it takes their contracts and every
 * payment on them, the sale on screen included. The count and the money are
 * looked up first and spelled out, so the size of what is about to go is never
 * a surprise; until they are known there is nothing to press.
 */
export function DeleteConfirm({
  person,
  password,
  onDeleted,
  onCancel,
}: {
  person: PersonRow;
  password: string;
  onDeleted: () => void;
  onCancel: () => void;
}): JSX.Element {
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [erasure, setErasure] = useState<{ contracts: number; totalPaid: number } | null>(null);
  const [erasureError, setErasureError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    api
      .customerHistory({ personId: person.id })
      .then((history) => {
        if (live) setErasure({ contracts: history.contracts.length, totalPaid: history.totalPaid });
      })
      .catch((err: unknown) => {
        if (live) setErasureError(err instanceof Error ? err.message : String(err));
      });
    return () => {
      live = false;
    };
  }, [person.id]);

  async function submit(): Promise<void> {
    setDeleting(true);
    try {
      await api.deletePerson({ personId: person.id, password });
      onDeleted();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setDeleting(false);
    }
  }

  const erased =
    erasure === null || erasure.contracts === 0
      ? null
      : erasure.contracts === 1
        ? `Also erased: 1 contract and every payment recorded against it — Rs ${formatRupees(erasure.totalPaid)} received. The motorcycle goes back to available stock.`
        : `Also erased: ${erasure.contracts} contracts and every payment recorded against them — Rs ${formatRupees(erasure.totalPaid)} received. The motorcycles go back to available stock.`;

  return (
    <div className="panel">
      <h3>Delete Customer</h3>
      <p>{`This will permanently delete ${person.name} from your records, and cannot be undone.`}</p>
      {erased && <p className="error">{erased}</p>}
      <p className="field-hint">
        A contract where this person was only the guarantor belongs to another customer, so it is
        kept — only the guarantor link is removed.
      </p>
      {erasureError === null ? (
        <div className="button-row">
          <button
            className="danger"
            disabled={deleting || erasure === null}
            onClick={() => void submit()}
          >
            Delete Permanently
          </button>
          <button onClick={onCancel}>Cancel</button>
        </div>
      ) : (
        <>
          <p className="error">
            Could not check what this delete would take with it: {erasureError}
          </p>
          <div className="button-row">
            <button onClick={onCancel}>Cancel</button>
          </div>
        </>
      )}
      {error && <p className="error">{error}</p>}
    </div>
  );
}
