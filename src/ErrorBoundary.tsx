import { Component } from "react";
import type { ErrorInfo, ReactNode } from "react";

interface ErrorBoundaryProps {
  children: ReactNode;
  /** Clears whatever might have caused the failure; the page reloads afterwards. */
  onReset: () => Promise<void>;
}

/** Keeps a failure from leaving a blank popup: says what happened and offers a clean start. */
export class ErrorBoundary extends Component<ErrorBoundaryProps, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown, info: ErrorInfo) {
    console.error("Letterglance could not open", error, info.componentStack);
  }

  private reset = () => {
    this.props.onReset()
      .catch((error: unknown) => console.error("Letterglance could not reset", error))
      .finally(() => location.reload());
  };

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="crash" role="alert">
        <p className="crash-title">Letterglance couldn't open</p>
        <p className="crash-copy">Clearing its cached mail usually fixes this. Your accounts and settings stay as they are.</p>
        <button type="button" className="crash-btn" onClick={this.reset}>Clear cache and reopen</button>
      </div>
    );
  }
}
