import { Component } from 'react';

/**
 * Top-level React Error Boundary so runtime or chunk-load errors
 * show a clean recovery UI instead of a blank white screen.
 */
export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  componentDidCatch(error, info) {
    console.error('UI ErrorBoundary caught:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen flex-col items-center justify-center bg-[#FFFFFF] px-4 text-center text-[#202923]">
          <div className="max-w-md rounded-2xl border border-[#E4EAE6] bg-[#F1F7F4] p-8 shadow-sm">
            <h1 className="font-display text-2xl font-bold text-[#075E4B]">Something went wrong</h1>
            <p className="mt-2 text-sm text-[#65716A]">
              The page failed to render properly. Reloading usually fixes this immediately.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="btn-primary mt-6"
            >
              Reload Page
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
