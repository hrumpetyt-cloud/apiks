import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface State {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, errorMessage: error.message || 'Unexpected rendering error.' };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#090909] text-white flex items-center justify-center p-6">
          <div className="max-w-lg w-full bg-[#141414] border border-[#FF3030]/50 rounded-xl p-6 space-y-4">
            <div className="flex items-center gap-3 text-[#FF3030]">
              <AlertTriangle className="w-6 h-6 shrink-0" />
              <h2 className="text-lg font-semibold">APIK&apos;s Runtime Recovery</h2>
            </div>
            <p className="text-sm text-neutral-300 leading-relaxed">
              A component encountered an unexpected error. Your local state and saved conversations remain intact.
            </p>
            <pre className="text-xs font-mono bg-black/70 border border-neutral-800 rounded-lg p-3 overflow-x-auto text-neutral-400">
              {this.state.errorMessage}
            </pre>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#FFD600] text-black font-semibold text-sm hover:bg-[#FFF59D] transition-colors"
            >
              <RotateCcw className="w-4 h-4" />
              Reload Platform
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
