/**
 * @vitest-environment jsdom
 */
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { StatusPill } from './StatusPill';
import { Money } from './Money';

describe('StatusPill', () => {
  it('labels a paid installment', () => {
    render(<StatusPill status="paid" />);
    expect(screen.getByText('Paid')).toBeInTheDocument();
  });

  it('labels a partial installment', () => {
    render(<StatusPill status="partial" />);
    expect(screen.getByText('Partial')).toBeInTheDocument();
  });

  it('labels a due installment', () => {
    render(<StatusPill status="due" />);
    expect(screen.getByText('Due')).toBeInTheDocument();
  });

  it('labels an overdue installment', () => {
    render(<StatusPill status="overdue" />);
    expect(screen.getByText('Overdue')).toBeInTheDocument();
  });

  it('gives each status its own class so colour is consistent everywhere', () => {
    const { container } = render(<StatusPill status="overdue" />);
    expect(container.firstChild).toHaveClass('pill', 'pill-overdue');
  });
});

describe('Money', () => {
  it('formats with thousands separators and a rupee prefix', () => {
    render(<Money amount={145000} />);
    expect(screen.getByText('Rs 145,000')).toBeInTheDocument();
  });

  it('renders zero rather than blank', () => {
    render(<Money amount={0} />);
    expect(screen.getByText('Rs 0')).toBeInTheDocument();
  });
});
