import { Component } from 'react';
import type { ErrorInfo, JSX, ReactNode } from 'react';

/**
 * Without a boundary, one thrown error while a screen draws itself unmounts the
 * whole React tree: the window goes white, the menu goes with it, and quitting
 * the app is the only way back. Catching it keeps the menu alive so staff can
 * move to another screen and carry on, and puts the reason somewhere they can
 * read it out over the phone.
 *
 * This catches faults *while drawing*. A rejected `api` call is a different
 * thing and each screen still reports its own.
 */
interface Props {
  children: ReactNode;
  /** The screen being drawn, so the message can name it. */
  where?: string | undefined;
  /**
   * Lets the parent clear whatever state caused the fault before the retry.
   * Without one, Try Again simply draws the same screen again — worth offering
   * anyway, since a fault that came from a half-loaded record clears on a
   * second read.
   */
  onRetry?: (() => void) | undefined;
}

interface State {
  error: Error | null;
}

export class ErrorBoundary extends Component<Props, State> {
  override state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    // The renderer keeps no log of its own, so this is the only trace. React
    // reports caught errors here too; the extra line names the screen.
    console.error(`Screen "${this.props.where ?? 'unknown'}" failed to draw`, error, info);
  }

  private retry = (): void => {
    this.props.onRetry?.();
    this.setState({ error: null });
  };

  override render(): ReactNode {
    const { error } = this.state;
    if (!error) return this.props.children;

    const { where } = this.props;

    return (
      <div className="panel">
        <h2>{where ? `${where} could not be opened` : 'This screen could not be opened'}</h2>
        <p>
          This is the screen failing to draw, not a problem with your records. Anything typed
          into a form on it has been lost.
        </p>
        <p className="empty">
          Pick another screen from the menu to carry on, or try this one again.
        </p>

        <div className="button-row">
          <button className="primary" onClick={this.retry}>
            Try Again
          </button>
          <button className="btn-outline" onClick={() => window.location.reload()}>
            Reload the App
          </button>
        </div>

        <details className="boundary-detail">
          <summary>What went wrong</summary>
          <p className="error">{error.message}</p>
        </details>
      </div>
    );
  }
}
