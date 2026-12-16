import { FitAddon } from '@xterm/addon-fit';
import { Terminal } from '@xterm/xterm';
import '@xterm/xterm/css/xterm.css';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { AlertCircle, RefreshCw, TerminalSquare, Trash2, X } from 'lucide-react';
import type React from 'react';
import { useEffect, useRef, useState } from 'react';

export interface PtyTerminalProps {
  sessionId: string;
  cwd?: string;
  onClose?: () => void;
  className?: string;
}

export const PtyTerminal: React.FC<PtyTerminalProps> = ({
  sessionId,
  cwd,
  onClose,
  className = '',
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const termRef = useRef<Terminal | null>(null);
  const fitAddonRef = useRef<FitAddon | null>(null);
  const [isReady, setIsReady] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [activeShell, setActiveShell] = useState<string>('ConPTY');
  const [initCounter, setInitCounter] = useState(0);

  useEffect(() => {
    if (!containerRef.current) return;
    void initCounter;

    let isDisposed = false;
    let unlistenFn: (() => void) | undefined;
    let resizeObserver: ResizeObserver | null = null;

    setErrorMessage(null);
    setIsReady(false);

    // 1. Instantiate xterm instance
    const term = new Terminal({
      cursorBlink: true,
      fontSize: 13,
      fontFamily: 'JetBrains Mono, Cascadia Code, Consolas, monospace',
      theme: {
        background: '#0E141C',
        foreground: '#E2E8F0',
        cursor: '#5BF0B8',
        selectionBackground: '#2B3B52',
        black: '#131B24',
        red: '#F87171',
        green: '#5BF0B8',
        yellow: '#FBBF24',
        blue: '#60A5FA',
        magenta: '#C084FC',
        cyan: '#38BDF8',
        white: '#F1F5F9',
      },
      convertEol: true,
      allowTransparency: true,
    });

    const fitAddon = new FitAddon();
    term.loadAddon(fitAddon);

    // 2. Open xterm in container
    term.open(containerRef.current);
    try {
      fitAddon.fit();
    } catch {
      // safe fallback
    }

    termRef.current = term;
    fitAddonRef.current = fitAddon;

    // 3. Immediately bind input listener synchronously
    const onDataDisposable = term.onData((data) => {
      invoke('cmd_terminal_write', { sessionId, data }).catch((err) => {
        console.error('cmd_terminal_write error:', err);
      });
    });

    // 4. Focus terminal
    term.focus?.();

    // 5. Connect Tauri event listener and spawn backend PTY
    const setupBackend = async () => {
      try {
        const unlisten = await listen<string>(`pty-output-${sessionId}`, (event) => {
          if (!isDisposed && termRef.current) {
            termRef.current.write(event.payload);
          }
        });
        if (isDisposed) {
          unlisten();
          return;
        }
        unlistenFn = unlisten;

        const cols = term.cols || 80;
        const rows = term.rows || 24;

        await invoke('cmd_terminal_spawn', {
          sessionId,
          workingDir: cwd,
          cols,
          rows,
        });

        if (!isDisposed) {
          setIsReady(true);
          setActiveShell('ConPTY (UTF-8)');
          term.focus();
        }
      } catch (err) {
        if (!isDisposed) {
          setErrorMessage(
            err instanceof Error
              ? err.message
              : typeof err === 'string'
                ? err
                : 'Ошибка запуска ConPTY',
          );
        }
      }
    };

    void setupBackend();

    // 6. Safe resize observer (rAF-debounced to avoid IPC flood during drag resize)
    let resizeRafId: number | null = null;
    if (typeof ResizeObserver !== 'undefined' && containerRef.current) {
      resizeObserver = new ResizeObserver(() => {
        if (resizeRafId !== null) {
          cancelAnimationFrame(resizeRafId);
        }
        resizeRafId = requestAnimationFrame(() => {
          resizeRafId = null;
          if (isDisposed || !fitAddonRef.current || !termRef.current) return;
          try {
            fitAddonRef.current.fit();
            const cols = termRef.current.cols;
            const rows = termRef.current.rows;
            if (cols > 0 && rows > 0) {
              invoke('cmd_terminal_resize', { sessionId, cols, rows }).catch(() => {});
            }
          } catch {
            // safe resize
          }
        });
      });
      resizeObserver.observe(containerRef.current);
    }

    // Cleanup
    return () => {
      isDisposed = true;
      if (resizeRafId !== null) {
        cancelAnimationFrame(resizeRafId);
      }
      resizeObserver?.disconnect();
      onDataDisposable.dispose();
      unlistenFn?.();
      invoke('cmd_terminal_close', { sessionId }).catch(() => {});
      term.dispose();
      termRef.current = null;
      fitAddonRef.current = null;
    };
  }, [sessionId, cwd, initCounter]);

  const handleClear = () => {
    termRef.current?.clear?.();
    termRef.current?.focus?.();
  };

  const handleRestart = () => {
    setInitCounter((c) => c + 1);
  };

  const handleFocus = () => {
    termRef.current?.focus?.();
  };

  return (
    <section
      className={`flex flex-col h-full w-full bg-[#0E141C] border border-[#1E293B] rounded-lg overflow-hidden shadow-xl ${className}`}
      data-testid="pty-terminal-panel"
      aria-label="Встроенный терминал"
      onClick={handleFocus}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          handleFocus();
        }
      }}
    >
      {/* Terminal Toolbar */}
      <div className="flex items-center justify-between px-3 py-1.5 bg-[#131B24] border-b border-[#1E293B] select-none text-xs">
        <div className="flex items-center gap-2">
          <TerminalSquare className="w-4 h-4 text-[#5BF0B8]" />
          <span className="font-mono font-medium text-slate-300">Терминал</span>
          <span
            className={`w-2 h-2 rounded-full ${
              isReady ? 'bg-[#5BF0B8]' : 'bg-amber-400 animate-pulse'
            }`}
            title={isReady ? 'Сессия активна (готов к вводу)' : 'Инициализация сессии...'}
          />
          <span className="px-1.5 py-0.5 rounded bg-[#1E293B] text-[10px] text-slate-400 font-mono">
            {activeShell}
          </span>
          {cwd && (
            <span className="text-slate-500 truncate max-w-xs text-[11px]" title={cwd}>
              {cwd}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={handleClear}
            className="p-1 rounded text-slate-400 hover:text-slate-200 hover:bg-[#1E293B] transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#5BF0B8]"
            title="Очистить терминал"
            aria-label="Очистить терминал"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={handleRestart}
            className="p-1 rounded text-slate-400 hover:text-slate-200 hover:bg-[#1E293B] transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#5BF0B8]"
            title="Перезапустить сессию"
            aria-label="Перезапустить сессию"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="p-1 rounded text-slate-400 hover:text-rose-400 hover:bg-[#1E293B] transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-rose-400"
              title="Закрыть панель"
              aria-label="Закрыть панель"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Terminal Viewport */}
      <div className="relative flex-1 w-full h-full p-1 overflow-hidden bg-[#0E141C] cursor-text">
        {errorMessage ? (
          <div className="flex flex-col items-center justify-center h-full p-4 text-center">
            <AlertCircle className="w-8 h-8 text-rose-400 mb-2" />
            <p className="text-sm text-rose-300 font-medium">Не удалось запустить терминал</p>
            <p className="text-xs text-slate-400 mt-1 max-w-md font-mono">{errorMessage}</p>
            <button
              type="button"
              onClick={handleRestart}
              className="mt-3 px-3 py-1.5 bg-[#1E293B] hover:bg-[#2B3B52] text-xs text-slate-200 rounded border border-slate-700 transition-colors"
            >
              Попробовать снова
            </button>
          </div>
        ) : (
          <div ref={containerRef} className="w-full h-full" data-testid="xterm-container" />
        )}
      </div>
    </section>
  );
};
