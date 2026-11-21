import { AlertTriangle, RefreshCw } from 'lucide-react';
import { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
  fallbackTitle?: string;
}

interface State {
  hasError: boolean;
  error: Error | null;
}

export class ErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('LocalGhost ErrorBoundary caught an error:', error, errorInfo);
  }

  handleReset = () => {
    this.setState({ hasError: false, error: null });
    window.location.reload();
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex h-full w-full flex-col items-center justify-center bg-[var(--background)] p-8 text-center text-[var(--foreground)]">
          <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-rose-500/10 border border-rose-500/20 text-rose-400 shadow-xl mb-4">
            <AlertTriangle className="h-8 w-8" />
          </div>
          <h2 className="text-base font-semibold text-rose-300 font-[var(--font-display)]">
            {this.props.fallbackTitle || 'Произошла непредвиденная ошибка интерфейса'}
          </h2>
          <p className="mt-2 max-w-lg text-xs text-slate-400 font-mono bg-slate-900/60 p-3 rounded border border-slate-800 break-words">
            {this.state.error?.message || 'Неизвестная ошибка'}
          </p>
          <button
            type="button"
            onClick={this.handleReset}
            className="mt-4 flex items-center gap-2 rounded bg-[var(--primary)] px-4 py-2 text-xs font-medium text-[var(--primary-foreground)] hover:bg-[var(--primary)]/90 transition-colors shadow-lg"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Перезагрузить интерфейс</span>
          </button>
        </div>
      );
    }

    return this.props.children;
  }
}
