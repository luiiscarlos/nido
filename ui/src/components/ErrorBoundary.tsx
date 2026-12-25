import { Component, type ErrorInfo, type ReactNode } from "react";

/**
 * Catches what throws while painting what is inside, so that one part failing does not leave the
 * whole window black. `fallback` gets the error. It stays until the boundary is made again (a new
 * `key`) or goes away with its parent.
 */
export class ErrorBoundary extends Component<{ children: ReactNode; fallback: (error: Error, where: string) => ReactNode }, { error: Error | null; where: string }> {
  state: { error: Error | null; where: string } = { error: null, where: "" };

  static getDerivedStateFromError(error: unknown) {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    // On the console of the window only: it is for whoever is looking at it.
    console.error(error, info.componentStack);
    // The innermost components, by name: where it failed, with nothing of what it was showing.
    const names = (info.componentStack ?? "").split("\n").map((l) => /^\s*at (\w+)/.exec(l)?.[1]).filter(Boolean);
    this.setState({ where: names.slice(0, 5).join(" ‹ ") });
  }

  render() {
    return this.state.error ? this.props.fallback(this.state.error, this.state.where) : this.props.children;
  }
}

/** What went wrong, short, for the person to read out: only the kind of error, because a message can
 * carry what was being shown (mail text). The whole error is on the console. */
export const detail = (error: Error) => error.name.slice(0, 60);
