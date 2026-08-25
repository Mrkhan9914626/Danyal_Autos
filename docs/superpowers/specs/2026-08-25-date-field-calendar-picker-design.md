# Date Field Calendar Picker — Design

**Date:** 2026-08-25
**Status:** Approved

---

## 1. Context and shape

Every date the app collects — Sale Date, First Due Date, Acquired On, two Date Received fields,
two New Due Date fields, Hide Until, the Daily Activity date, and the per-installment inline due
date edit in Account — is today a plain text `<input>` with a placeholder showing the expected
`YYYY-MM-DD` shape (e.g. `2026-08-24`). There is no calendar; the date must be typed by hand.

The owner wants a calendar available everywhere a date is set, without losing the ability to type
a date by hand — both input methods should work side by side on the same field.

Decisions taken during design:

| Decision | Choice | Reason |
| --- | --- | --- |
| Mechanism | Native `<input type="date">`, hidden, opened via `showPicker()` from a button next to the existing text field | This is an Electron app — the bundled Chromium's native date picker is free, accessible, and needs no new dependency or custom day-grid component to build and maintain. |
| Manual typing | Unchanged | The existing visible text `<input>` keeps its current `aria-label`, `value`, and `placeholder` behavior exactly as today. |
| Scope | All 10 date-setting spots in the app | The owner asked for it "whenever I have to set a date in anywhere" — no field is exempted. |
| Restrictions | None | The calendar only fills in whatever date is clicked, the same as typing it; no min/max per field. Existing validation (if any) still runs the same way after. |
| Icon | 📅 emoji on a plain button | The app uses no icon library or SVGs anywhere today; an emoji matches that existing plainness rather than introducing one. |

---

## 2. Component

New `src/renderer/components/DateInput.tsx`, a drop-in replacement for the raw `<input>` used at
each date-setting call site:

```
<DateInput aria-label="Sale Date" value={saleDate} onChange={setSaleDate} placeholder="2026-08-05" />
```

Renders:

- The same manual-entry text input as today, carrying the given `aria-label`, `value`, and
  `placeholder`. This is the only element with that `aria-label`, so every existing
  `screen.getByLabelText('Sale Date')`-style test query keeps resolving to it unchanged.
- A small 📅 `<button type="button">` next to it, labelled `${ariaLabel} — pick a date` (e.g.
  `Sale Date — pick a date`), derived from the field's own `aria-label` so it stays unique when
  two `DateInput`s render on the same screen (e.g. Sale Date and First Due Date both appear on
  the New Sale screen).
- A native `<input type="date">`, visually hidden (kept in the DOM and rendered, not
  `display:none`, so `showPicker()` remains callable) and excluded from the tab order and
  accessibility tree (`tabIndex={-1}`, `aria-hidden="true"`).

Behavior:

- Clicking 📅 calls `showPicker()` on the hidden date input. Chromium opens its native calendar
  anchored to that hidden input's position (which sits directly under the button).
- Picking a day fires the hidden input's `onChange`, which calls the same `onChange(value)` the
  text field uses — both paths write the identical `YYYY-MM-DD` string into the same piece of
  state.
- `showPicker` is called through an optional-chained access (`inputEl?.showPicker?.()`) — jsdom
  (the test environment) does not implement it, and this keeps the button harmless there instead
  of throwing.

Props: `aria-label: string`, `value: string`, `onChange: (value: string) => void`,
`placeholder?: string`. The `onChange` signature is a value, not a `ChangeEvent` — every call
site changes from `onChange={(e) => setX(e.target.value)}` to `onChange={setX}`.

---

## 3. Styling

New rules in `styles.css`:

- `.date-input` — flex row wrapper; the text input grows (`flex: 1 1 auto`), the button stays a
  fixed ~34px square matching the existing input height, bordered the same as other inputs
  (`var(--line)`).
- The hidden native date input is absolutely positioned to fill `.date-input` (`inset: 0`),
  `opacity: 0`, `pointer-events: none` (so only the 📅 button can trigger it, not stray clicks on
  the wrapper).

`DateInput` renders bare (no `Field` wrapper) so it fits both usages already in the codebase: most
call sites wrap it in `<Field label="..." hint="...">`, exactly as the raw `<input>` is wrapped
today; the one exception — the per-installment inline due-date edit in `Account.tsx`'s
installment table — uses it bare inside a table cell, same as today.

---

## 4. Call sites (all 10)

| File | Field |
| --- | --- |
| `NewSale.tsx` | Sale Date |
| `NewSale.tsx` | First Due Date |
| `Stock.tsx` | Acquired On |
| `RecordPayment.tsx` | Date Received |
| `Collections.tsx` | Date Received (payment) |
| `Collections.tsx` | New Due Date |
| `Collections.tsx` | Hide Until |
| `Account.tsx` | New Due Date (extend installment) |
| `Account.tsx` | Due date for installment *N* (inline table edit) |
| `DailyActivity.tsx` | Date |

Each changes only its input tag (`<input .../>` → `<DateInput .../>`) and its `onChange` from
`(e) => setX(e.target.value)` to `setX`. No other logic, validation, or state shape changes.

---

## 5. Testing

- **`DateInput.test.tsx`** (new) — renders the text input with the given `aria-label` and
  `value`; typing calls `onChange` with the typed string; renders the 📅 button; clicking it
  does not throw even though `showPicker` is undefined in jsdom; the hidden date input's
  `onChange` calls the same `onChange` prop with its value.
- **Existing screen tests** — unchanged. Each currently does `screen.getByLabelText('Sale Date')`,
  `userEvent.type(...)`, or asserts `.toHaveValue(...)` against the visible text input, whose
  contract does not change.
