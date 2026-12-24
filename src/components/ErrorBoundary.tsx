import { Component, type ErrorInfo, type ReactNode } from "react";
import { Button } from "./ui/button";

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<Props, State> {
  override state: State = { hasError: false, message: "" };

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error.message || "Unexpected rendering error" };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error("ZipGrip ErrorBoundary caught error:", error, info.componentStack);
  }

  private handleReset = (): void => {
    this.setState({ hasError: false, message: "" });
  };

  override render(): ReactNode {
    if (this.state.hasError) {
      return (
        <div role="alert" className="mx-auto my-16 max-w-lg rounded-lg border border-line bg-cream p-8 text-center">
          <p className="text-xs font-bold uppercase tracking-widest text-gold-text">Something went wrong</p>
          <h1 className="mt-2 font-sans font-semibold text-3xl text-navy">We hit an unexpected snag.</h1>
          <p role="alert" className="mt-3 text-sm text-ink">{this.state.message}</p>
          <div className="mt-6 flex justify-center gap-3">
            <Button variant="primary" onClick={this.handleReset}>
              Try again
            </Button>
            <Button variant="outline" onClick={() => window.location.assign("/")}>
              Return home
            </Button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
