/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DateInput } from './DateInput';

beforeEach(() => {
  cleanup();
});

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
