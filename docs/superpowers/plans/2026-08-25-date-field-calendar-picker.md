# Date Field Calendar Picker Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a calendar picker to every date field in the app, without removing the ability to type a date by hand into the same field.

**Architecture:** One new component, `DateInput`, wraps the existing manual-entry text `<input>` with a 📅 button and a visually-hidden native `<input type="date">`. The button calls the hidden input's `showPicker()`, which opens Chromium's native calendar; picking a day and typing both write into the same `onChange(value: string)` callback. Every screen that currently renders a raw `<input>` for a date swaps it for `<DateInput>` with no other logic changes.

**Tech Stack:** React 18, TypeScript, Vitest + @testing-library/react + @testing-library/user-event (already in use throughout `src/renderer`). No new dependencies.

**Spec:** `docs/superpowers/specs/2026-08-25-date-field-calendar-picker-design.md`

## Global Constraints

- Mechanism is a native `<input type="date">`, hidden, opened via `showPicker()` — no new dependency, no custom day-grid component.
- The visible manual-entry text `<input>` keeps its exact current contract: same `aria-label`, `value`, `placeholder`. No existing screen test should need to change.
- `DateInput`'s `onChange` prop signature is `(value: string) => void` (a value, not a `ChangeEvent`) — every call site changes `onChange={(e) => setX(e.target.value)}` to `onChange={setX}`.
- The calendar button's `aria-label` is `${ariaLabel} — pick a date` (e.g. `Sale Date — pick a date`), so it stays unique when two `DateInput`s render on the same screen.
- `showPicker` is invoked through optional chaining (`ref.current?.showPicker?.()`) — jsdom (the test environment) does not implement it, and this keeps it a no-op there instead of throwing.
- Icon is the 📅 emoji on a plain `<button type="button">` — the app uses no icon library or SVGs anywhere else.
- No min/max date restrictions on the calendar — it fills in whatever date is clicked, exactly like typing it.
- All 10 date-setting spots in the app get the calendar (list is in Task 2 onward).

---

### Task 1: `DateInput` component

**Files:**
- Create: `src/renderer/components/DateInput.tsx`
- Create: `src/renderer/components/DateInput.test.tsx`
- Modify: `src/renderer/styles.css`

**Interfaces:**
- Produces: `DateInput({ 'aria-label': string, value: string, onChange: (value: string) => void, placeholder?: string }): JSX.Element`, exported from `src/renderer/components/DateInput.tsx`. Every later task imports this.

- [ ] **Step 1: Write the failing test**

Create `src/renderer/components/DateInput.test.tsx`:

```tsx
/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DateInput } from './DateInput';

describe('DateInput', () => {
  it('renders the manual text field with the given label and value', () => {
    render(<DateInput aria-label="Sale Date" value="2026-08-24" onChange={vi.fn()} />);
    expect(screen.getByLabelText('Sale Date')).toHaveValue('2026-08-24');
  });

  it('calls onChange with what was typed', async () => {
    const onChange = vi.fn();
    render(<DateInput aria-label="Sale Date" value="" onChange={onChange} />);

    await userEvent.type(screen.getByLabelText('Sale Date'), '2');

    expect(onChange).toHaveBeenCalledWith('2');
  });

  it('shows a placeholder when given one', () => {
    render(<DateInput aria-label="Sale Date" value="" onChange={vi.fn()} placeholder="2026-08-05" />);
    expect(screen.getByLabelText('Sale Date')).toHaveAttribute('placeholder', '2026-08-05');
  });

  it('offers a calendar button, unique from the text field label, that does not throw without native picker support', async () => {
    render(<DateInput aria-label="Sale Date" value="2026-08-24" onChange={vi.fn()} />);

    await userEvent.click(screen.getByLabelText('Sale Date — pick a date'));
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run src/renderer/components/DateInput.test.tsx`
Expected: FAIL — `Failed to resolve import "./DateInput"` (the component doesn't exist yet).

- [ ] **Step 3: Implement the component**

Create `src/renderer/components/DateInput.tsx`:

```tsx
import type { JSX } from 'react';
import { useRef } from 'react';

export function DateInput({
  'aria-label': ariaLabel,
  value,
  onChange,
  placeholder,
}: {
  'aria-label': string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
}): JSX.Element {
  const nativeRef = useRef<HTMLInputElement>(null);

  return (
    <span className="date-input">
      <input
        aria-label={ariaLabel}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
      />
      <button
        type="button"
        aria-label={`${ariaLabel} — pick a date`}
        className="date-input-button"
        onClick={() => nativeRef.current?.showPicker?.()}
      >
        📅
      </button>
      <input
        ref={nativeRef}
        type="date"
        className="date-input-native"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        tabIndex={-1}
        aria-hidden="true"
      />
    </span>
  );
}
```

- [ ] **Step 4: Add styling**

In `src/renderer/styles.css`, add after the existing `input, select, textarea { ... }` block (currently around line 49-52):

```css
.date-input { position: relative; display: flex; gap: 6px; }
.date-input input:not([type="date"]) { flex: 1 1 auto; min-width: 0; }
.date-input-button {
  flex: 0 0 34px; padding: 0; border: 1px solid var(--line); border-radius: 6px;
  background: #fff; font-size: 15px; cursor: pointer;
}
.date-input-native { position: absolute; inset: 0; opacity: 0; pointer-events: none; }
```

- [ ] **Step 5: Run the test to verify it passes**

Run: `npx vitest run src/renderer/components/DateInput.test.tsx`
Expected: PASS (4 tests)

- [ ] **Step 6: Commit**

```bash
git add src/renderer/components/DateInput.tsx src/renderer/components/DateInput.test.tsx src/renderer/styles.css
git commit -m "feat: add DateInput component with calendar picker"
```

---

### Task 2: Wire `DateInput` into the Stock screen

**Files:**
- Modify: `src/renderer/screens/Stock.tsx:157` (Acquired On)

**Interfaces:**
- Consumes: `DateInput` from Task 1 (`import { DateInput } from '../components/DateInput';`).

- [ ] **Step 1: Add the import**

In `src/renderer/screens/Stock.tsx`, add alongside the other component imports (near the top, after `import { Field } from '../components/Field';`):

```tsx
import { DateInput } from '../components/DateInput';
```

- [ ] **Step 2: Swap the Acquired On field**

Replace:

```tsx
            <Field label="Acquired On">
              <input aria-label="Acquired On" value={form.acquiredOn} onChange={(e) => set('acquiredOn', e.target.value)} placeholder="2026-08-01" />
            </Field>
```

with:

```tsx
            <Field label="Acquired On">
              <DateInput aria-label="Acquired On" value={form.acquiredOn} onChange={(v) => set('acquiredOn', v)} placeholder="2026-08-01" />
            </Field>
```

- [ ] **Step 3: Run the screen's tests**

Run: `npx vitest run src/renderer/screens/Stock.test.tsx`
Expected: PASS — no assertions change, since `DateInput`'s visible text input keeps the same `aria-label`, `value`, and `placeholder`.

- [ ] **Step 4: Commit**

```bash
git add src/renderer/screens/Stock.tsx
git commit -m "feat: add calendar picker to Acquired On in Stock"
```

---

### Task 3: Wire `DateInput` into the New Sale screen

**Files:**
- Modify: `src/renderer/screens/NewSale.tsx:185` (Sale Date), `:223` (First Due Date)

**Interfaces:**
- Consumes: `DateInput` from Task 1.

- [ ] **Step 1: Add the import**

In `src/renderer/screens/NewSale.tsx`, add alongside the other component imports:

```tsx
import { DateInput } from '../components/DateInput';
```

- [ ] **Step 2: Swap the Sale Date field**

Replace:

```tsx
          <Field label="Sale Date">
            <input aria-label="Sale Date" value={saleDate} onChange={(e) => setSaleDate(e.target.value)} placeholder="2026-08-05" />
          </Field>
```

with:

```tsx
          <Field label="Sale Date">
            <DateInput aria-label="Sale Date" value={saleDate} onChange={setSaleDate} placeholder="2026-08-05" />
          </Field>
```

- [ ] **Step 3: Swap the First Due Date field**

Replace:

```tsx
              <Field label="First Due Date">
                <input aria-label="First Due Date" value={firstDueDate} onChange={(e) => setFirstDueDate(e.target.value)} placeholder="2026-09-05" />
              </Field>
```

with:

```tsx
              <Field label="First Due Date">
                <DateInput aria-label="First Due Date" value={firstDueDate} onChange={setFirstDueDate} placeholder="2026-09-05" />
              </Field>
```

- [ ] **Step 4: Run the screen's tests**

Run: `npx vitest run src/renderer/screens/NewSale.test.tsx`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/renderer/screens/NewSale.tsx
git commit -m "feat: add calendar picker to Sale Date and First Due Date in New Sale"
```

---

### Task 4: Wire `DateInput` into the Record Payment screen

**Files:**
- Modify: `src/renderer/screens/RecordPayment.tsx:131` (Date Received)

**Interfaces:**
- Consumes: `DateInput` from Task 1.

- [ ] **Step 1: Add the import**

In `src/renderer/screens/RecordPayment.tsx`, add alongside the other component imports:

```tsx
import { DateInput } from '../components/DateInput';
```

- [ ] **Step 2: Swap the Date Received field**

Replace:

```tsx
          <Field label="Date Received" hint="Backdate this if you're logging a payment after the fact.">
            <input aria-label="Date Received" value={paidOn} onChange={(e) => setPaidOn(e.target.value)} placeholder="2026-08-24" />
          </Field>
```

with:

```tsx
          <Field label="Date Received" hint="Backdate this if you're logging a payment after the fact.">
            <DateInput aria-label="Date Received" value={paidOn} onChange={setPaidOn} placeholder="2026-08-24" />
          </Field>
```

- [ ] **Step 3: Run the screen's tests**

Run: `npx vitest run src/renderer/screens/RecordPayment.test.tsx`
Expected: PASS

- [ ] **Step 4: Commit**

```bash
git add src/renderer/screens/RecordPayment.tsx
git commit -m "feat: add calendar picker to Date Received in Record Payment"
```

---

### Task 5: Wire `DateInput` into the Collections screen

**Files:**
- Modify: `src/renderer/screens/Collections.tsx:185` (Date Received / payment dialog), `:278` (New Due Date), `:325` (Hide Until)

**Interfaces:**
- Consumes: `DateInput` from Task 1.

- [ ] **Step 1: Add the import**

In `src/renderer/screens/Collections.tsx`, add alongside the other component imports:

```tsx
import { DateInput } from '../components/DateInput';
```

- [ ] **Step 2: Swap the payment dialog's Date Received field**

Replace:

```tsx
              <Field label="Date Received" hint="Backdate this if you're logging it after the fact.">
                <input
                  aria-label="Payment Date"
                  value={payDate}
                  onChange={(e) => setPayDate(e.target.value)}
                  placeholder="2026-08-24"
                />
              </Field>
```

with:

```tsx
              <Field label="Date Received" hint="Backdate this if you're logging it after the fact.">
                <DateInput
                  aria-label="Payment Date"
                  value={payDate}
                  onChange={setPayDate}
                  placeholder="2026-08-24"
                />
              </Field>
```

- [ ] **Step 3: Swap the extend dialog's New Due Date field**

Replace:

```tsx
            <Field label="New Due Date">
              <input
                aria-label="New Due Date"
                value={newDueDate}
                onChange={(e) => setNewDueDate(e.target.value)}
                placeholder="2026-12-20"
              />
            </Field>
```

with:

```tsx
            <Field label="New Due Date">
              <DateInput
                aria-label="New Due Date"
                value={newDueDate}
                onChange={setNewDueDate}
                placeholder="2026-12-20"
              />
            </Field>
```

- [ ] **Step 4: Swap the dismiss dialog's Hide Until field**

Replace:

```tsx
            <Field label="Hide Until">
              <input
                aria-label="Hide Until"
                value={hideUntil}
                onChange={(e) => setHideUntil(e.target.value)}
                placeholder="2026-12-31"
              />
            </Field>
```

with:

```tsx
            <Field label="Hide Until">
              <DateInput
                aria-label="Hide Until"
                value={hideUntil}
                onChange={setHideUntil}
                placeholder="2026-12-31"
              />
            </Field>
```

- [ ] **Step 5: Run the screen's tests**

Run: `npx vitest run src/renderer/screens/Collections.test.tsx`
Expected: PASS

- [ ] **Step 6: Commit**

```bash
git add src/renderer/screens/Collections.tsx
git commit -m "feat: add calendar picker to date fields in Collections"
```

---

### Task 6: Wire `DateInput` into the Account screen

**Files:**
- Modify: `src/renderer/screens/Account.tsx:209` (inline per-installment due date edit), `:302` (New Due Date, extend dialog)

**Interfaces:**
- Consumes: `DateInput` from Task 1.

- [ ] **Step 1: Add the import**

In `src/renderer/screens/Account.tsx`, add alongside the other component imports:

```tsx
import { DateInput } from '../components/DateInput';
```

- [ ] **Step 2: Swap the inline per-installment due date edit**

Replace:

```tsx
                    {editing === row.id ? (
                      <input
                        aria-label={`Due date for installment ${row.number}`}
                        value={draftDate}
                        onChange={(e) => setDraftDate(e.target.value)}
                      />
                    ) : (
```

with:

```tsx
                    {editing === row.id ? (
                      <DateInput
                        aria-label={`Due date for installment ${row.number}`}
                        value={draftDate}
                        onChange={setDraftDate}
                      />
                    ) : (
```

- [ ] **Step 3: Swap the extend dialog's New Due Date field**

Replace:

```tsx
            <Field label="New Due Date">
              <input
                aria-label="New Due Date"
                value={newDueDate}
                onChange={(e) => setNewDueDate(e.target.value)}
                placeholder="2027-01-05"
              />
            </Field>
```

with:

```tsx
            <Field label="New Due Date">
              <DateInput
                aria-label="New Due Date"
                value={newDueDate}
                onChange={setNewDueDate}
                placeholder="2027-01-05"
              />
            </Field>
```

- [ ] **Step 4: Run the screen's tests**

Run: `npx vitest run src/renderer/screens/Account.test.tsx`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/renderer/screens/Account.tsx
git commit -m "feat: add calendar picker to due date fields in Account"
```

---

### Task 7: Wire `DateInput` into the Daily Activity screen

**Files:**
- Modify: `src/renderer/screens/DailyActivity.tsx:36` (Date)

**Interfaces:**
- Consumes: `DateInput` from Task 1.

- [ ] **Step 1: Add the import**

In `src/renderer/screens/DailyActivity.tsx`, add alongside the other component imports:

```tsx
import { DateInput } from '../components/DateInput';
```

- [ ] **Step 2: Swap the Date field**

Replace:

```tsx
        <Field label="Date">
          <input aria-label="Date" value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
```

with:

```tsx
        <Field label="Date">
          <DateInput aria-label="Date" value={date} onChange={setDate} />
        </Field>
```

- [ ] **Step 3: Run the screen's tests**

Run: `npx vitest run src/renderer/screens/DailyActivity.test.tsx`
Expected: PASS

- [ ] **Step 4: Commit**

```bash
git add src/renderer/screens/DailyActivity.tsx
git commit -m "feat: add calendar picker to Date in Daily Activity"
```

---

### Task 8: Full regression pass

**Files:** none (verification only)

**Interfaces:** none

- [ ] **Step 1: Run the entire renderer test suite**

Run: `npx vitest run src/renderer`
Expected: PASS — every screen test file passes unchanged, plus the 4 new `DateInput` tests from Task 1.

- [ ] **Step 2: Run the full project test suite**

Run: `npx vitest run`
Expected: PASS — confirms nothing in `src/main` was affected (this feature is renderer-only).

- [ ] **Step 3: Manually verify one field in the running app**

Run: `npm run dev`
Open New Sale, confirm the Sale Date field shows the manual text box plus a 📅 button, that clicking 📅 opens a calendar, that picking a day fills the text box, and that typing a date by hand still works.

No commit for this task — it's a verification checkpoint, not a code change.
