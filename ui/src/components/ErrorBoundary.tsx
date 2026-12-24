import { Component, type ErrorInfo, type ReactNode } from "react";

/**
 * Catches what throws while painting what is inside, so that one part failing does not leave the
 * whole window black. `fallback` gets the error. It stays until the boundary is made again (a new
 * `key`) or goes away with its parent.
 */
export class ErrorBoundary extends Component<{ children: ReactNode; fallback: (error: Error) => ReactNode }, { error: Error | null }> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: unknown) {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    // On the console of the window only: it is for whoever is looking at it.
    console.error(error, info.componentStack);
  }

  render() {
    return this.state.error ? this.props.fallback(this.state.error) : this.props.children;
  }
}

/** What went wrong, short, for the person to read out; never more than a line or two. */
export const detail = (error: Error) => `${error.name}: ${error.message}`.slice(0, 300);
