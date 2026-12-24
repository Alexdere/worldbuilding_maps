import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

// Tier 1 Google Maps Platform quota & auth failure guard (module root)
(window as unknown as { gm_authFailure?: () => void }).gm_authFailure = () => {
  window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
};

const origConsoleError = console.error;
console.error = (...args: unknown[]) => {
  origConsoleError.apply(console, args);
  const msg = args.map((a) => String(a)).join(' ');
  if (msg.includes('OverQuotaMapError') || msg.includes('QuotaExceededError')) {
    window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
  }
};

class StudioErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { error: Error | null }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error) {
    console.error('[StudioErrorBoundary]', error);
  }

  render() {
    if (this.state.error) {
      return (
        <div className="flex min-h-screen flex-col items-center justify-center bg-[#141210] p-6 text-[#ebe3d5]">
          <div className="max-w-lg rounded-2xl border border-[#c99f57]/35 bg-[#1b1916] p-6 shadow-2xl">
            <h1 className="font-serif text-lg font-semibold text-[#f3dfb6]">
              Thrace Situation Studio — Recovery Panel
            </h1>
            <p className="mt-2 text-xs text-[#cfc6b6]">
              An unexpected error interrupted rendering. You can reload or reset cached local settings safely.
            </p>
            <pre className="mt-3 max-h-40 overflow-auto rounded-xl bg-black/40 p-3 font-mono text-[11px] text-rose-300">
              {this.state.error.message}
            </pre>
            <div className="mt-4 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="rounded-xl bg-[#c99f57] px-3.5 py-1.5 text-xs font-semibold text-[#141210]"
              >
                Reload Studio
              </button>
              <button
                type="button"
                onClick={() => {
                  try {
                    localStorage.clear();
                  } catch {
                    // ignore
                  }
                  window.location.reload();
                }}
                className="rounded-xl border border-white/15 px-3.5 py-1.5 text-xs font-medium text-[#ebe3d5]"
              >
                Clear Local Prefs &amp; Reload
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

createRoot(document.getElementById('root')!).render(
  <StudioErrorBoundary>
    <App />
  </StudioErrorBoundary>
);
