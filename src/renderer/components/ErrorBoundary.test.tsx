/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import type { JSX } from 'react';
import { ErrorBoundary } from './ErrorBoundary';

/** React writes every caught error to the console; silence it so runs stay readable. */
let consoleError: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  cleanup();
  consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  consoleError.mockRestore();
});

function Boom({ throws }: { throws: boolean }): JSX.Element {
  if (throws) throw new Error('Cannot read properties of null (reading "name")');
  return <p>Stock list</p>;
}

describe('ErrorBoundary', () => {
  it('shows its children while nothing is wrong', () => {
    render(
      <ErrorBoundary where="Stock">
        <Boom throws={false} />
      </ErrorBoundary>,
    );
    expect(screen.getByText('Stock list')).toBeInTheDocument();
  });

  it('names the screen that failed instead of leaving the window blank', () => {
    render(
      <ErrorBoundary where="Stock">
        <Boom throws />
      </ErrorBoundary>,
    );
    expect(screen.getByText('Stock could not be opened')).toBeInTheDocument();
  });

  it('falls back to a general heading when the screen is not named', () => {
    render(
      <ErrorBoundary>
        <Boom throws />
      </ErrorBoundary>,
    );
    expect(screen.getByText('This screen could not be opened')).toBeInTheDocument();
  });

  it('tells the owner their records are not the problem', () => {
    render(
      <ErrorBoundary where="Stock">
        <Boom throws />
      </ErrorBoundary>,
    );
    expect(screen.getByText(/not a problem with your records/)).toBeInTheDocument();
  });

  it('keeps the reason on screen so staff can read it out', async () => {
    render(
      <ErrorBoundary where="Stock">
        <Boom throws />
      </ErrorBoundary>,
    );
    await userEvent.click(screen.getByText('What went wrong'));
    expect(
      screen.getByText('Cannot read properties of null (reading "name")'),
    ).toBeInTheDocument();
  });

  it('Try Again re-renders the screen, so a passing fault clears without a restart', async () => {
    function Flaky(): JSX.Element {
      const [broken, setBroken] = useState(true);
      return (
        <>
          <button onClick={() => setBroken(false)}>Fix it</button>
          <ErrorBoundary where="Stock" onRetry={() => setBroken(false)}>
            <Boom throws={broken} />
          </ErrorBoundary>
        </>
      );
    }

    render(<Flaky />);
    expect(screen.getByText('Stock could not be opened')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Try Again' }));
    expect(screen.getByText('Stock list')).toBeInTheDocument();
  });

  it('offers a reload for a fault that will not clear on its own', () => {
    render(
      <ErrorBoundary where="Stock">
        <Boom throws />
      </ErrorBoundary>,
    );
    expect(screen.getByRole('button', { name: 'Reload the App' })).toBeInTheDocument();
  });

  it('recovers on its own when the boundary is remounted for another screen', () => {
    const { rerender } = render(
      <ErrorBoundary key="stock" where="Stock">
        <Boom throws />
      </ErrorBoundary>,
    );
    expect(screen.getByText('Stock could not be opened')).toBeInTheDocument();

    rerender(
      <ErrorBoundary key="dashboard" where="Dashboard">
        <Boom throws={false} />
      </ErrorBoundary>,
    );
    expect(screen.getByText('Stock list')).toBeInTheDocument();
  });
});
