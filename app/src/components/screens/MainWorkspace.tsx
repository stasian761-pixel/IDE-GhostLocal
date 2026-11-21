import {
  ArrowLeft,
  Cpu,
  FileCode,
  FolderTree,
  GitGraph,
  History,
  MessageSquareCode,
  Play,
  Terminal,
} from 'lucide-react';
import type React from 'react';
import { useEffect, useState } from 'react';
import { useAppStore } from '../../stores/appStore';
import { StatusBarModelSwitcher } from '../layout/StatusBarModelSwitcher';
import { ModelRegistryManager } from '../settings/ModelRegistryManager';
import { PtyTerminal } from '../terminal/PtyTerminal';

export const MainWorkspace: React.FC = () => {
  const activeProjectId = useAppStore((state) => state.activeProjectId);
  const setActiveProject = useAppStore((state) => state.setActiveProject);
  const [isTerminalOpen, setIsTerminalOpen] = useState(true);
  const [isAutoTunerOpen, setIsAutoTunerOpen] = useState(false);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (
        e.ctrlKey &&
        (e.code === 'Backquote' || e.key === '`' || e.key === '~' || e.key === 'ё' || e.key === 'Ё')
      ) {
        e.preventDefault();
        setIsTerminalOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  return (
    <div className="flex h-full w-full flex-col bg-[var(--background)] text-[var(--foreground)]">
      {/* Workspace Sub-Toolbar */}
      <div className="flex h-8 w-full items-center justify-between border-b border-[var(--border)] bg-[var(--card)] px-3 text-xs">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setActiveProject(null)}
            aria-label="Закрыть проект и вернуться на экран приветствия"
            className="flex items-center gap-1 text-[var(--muted-foreground)] hover:text-[var(--foreground)] focus-visible:ring-1 focus-visible:ring-[var(--primary)] rounded px-1.5 py-0.5"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Закрыть проект</span>
          </button>
          <span className="text-[var(--border)]">|</span>
          <span className="font-semibold text-[var(--foreground)]">
            Проект: {activeProjectId || 'LocalGhost Core'}
          </span>
          <span className="rounded bg-[var(--muted)] px-1.5 py-0.2 text-[10px] text-[var(--primary)]">
            🌿 dev
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            aria-label="Запустить проект или отладчик"
            className="flex items-center gap-1 rounded bg-[var(--primary)] px-2 py-0.5 text-[11px] font-medium text-[var(--primary-foreground)] hover:bg-[var(--primary)]/90 focus-visible:ring-1 focus-visible:ring-[var(--primary)]"
          >
            <Play className="h-3 w-3 fill-current" />
            <span>Запустить (F5)</span>
          </button>
        </div>
      </div>

      {/* Main Split Layout */}
      <div className="flex flex-1 overflow-hidden">
        {/* Left Activity Bar */}
        <div className="flex w-10 flex-col items-center justify-between border-r border-[var(--border)] bg-[var(--card)] py-2 text-[var(--muted-foreground)]">
          <div className="flex flex-col gap-3">
            <button
              type="button"
              aria-label="Файловый проводник"
              className="flex h-7 w-7 items-center justify-center rounded text-[var(--primary)] bg-[var(--muted)] hover:text-[var(--foreground)]"
            >
              <FolderTree className="h-4 w-4" />
            </button>
            <button
              type="button"
              aria-label="AI Агент чат"
              className="flex h-7 w-7 items-center justify-center rounded hover:bg-[var(--muted)] hover:text-[var(--foreground)]"
            >
              <MessageSquareCode className="h-4 w-4" />
            </button>
            <button
              type="button"
              aria-label="История чекпоинтов"
              className="flex h-7 w-7 items-center justify-center rounded hover:bg-[var(--muted)] hover:text-[var(--foreground)]"
            >
              <History className="h-4 w-4" />
            </button>
            <button
              type="button"
              aria-label="Git репозиторий"
              className="flex h-7 w-7 items-center justify-center rounded hover:bg-[var(--muted)] hover:text-[var(--foreground)]"
            >
              <GitGraph className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setIsAutoTunerOpen(true)}
              aria-label="Авто-тюнер и менеджер моделей (SCR-05)"
              className="flex h-7 w-7 items-center justify-center rounded hover:bg-[var(--muted)] hover:text-[var(--foreground)]"
            >
              <Cpu className="h-4 w-4 text-[#5BF0B8]" />
            </button>
          </div>

          <div>
            <button
              type="button"
              onClick={() => setIsTerminalOpen((prev) => !prev)}
              aria-label="Встроенный терминал"
              className={`flex h-7 w-7 items-center justify-center rounded hover:bg-[var(--muted)] hover:text-[var(--foreground)] ${
                isTerminalOpen ? 'text-[var(--primary)] bg-[var(--muted)]' : ''
              }`}
            >
              <Terminal className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Central Workspace Area (Editor + Optional Terminal) */}
        <div className="flex flex-1 flex-col overflow-hidden">
          {/* Editor Area Placeholder */}
          <div className="flex flex-1 flex-col items-center justify-center bg-[var(--background)] p-8 text-center overflow-auto">
            <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-[var(--card)] border border-[var(--border)] text-[var(--primary)] shadow-lg">
              <FileCode className="h-8 w-8" />
            </div>
            <h2 className="mt-4 text-base font-semibold text-[var(--foreground)] font-[var(--font-display)]">
              Рабочая область Monaco Editor Core
            </h2>
            <p className="mt-1 max-w-md text-xs text-[var(--muted-foreground)]">
              Ядро Tauri v2 и IPC-мост успешно инициализированы. Win32 JobObject супервизор активен.
              Выберите файл в проводнике или нажмите Ctrl+P для быстрого открытия.
            </p>
            <div className="mt-4 flex items-center gap-2 text-xs">
              <kbd className="rounded border border-[var(--border)] bg-[var(--card)] px-2 py-0.5 font-mono text-[10px] text-[var(--muted-foreground)]">
                Ctrl+K
              </kbd>
              <span className="text-[var(--muted-foreground)]">Инлайн AI-ассистент</span>
              <span className="text-[var(--border)]">•</span>
              <kbd className="rounded border border-[var(--border)] bg-[var(--card)] px-2 py-0.5 font-mono text-[10px] text-[var(--muted-foreground)]">
                Ctrl+~
              </kbd>
              <span className="text-[var(--muted-foreground)]">Терминал ConPTY</span>
            </div>
          </div>

          {/* Bottom Docked Terminal Panel */}
          {isTerminalOpen && (
            <div className="h-64 border-t border-[var(--border)] bg-[var(--background)]">
              <PtyTerminal
                sessionId="workspace-main-term"
                onClose={() => setIsTerminalOpen(false)}
              />
            </div>
          )}
        </div>
      </div>

      {/* Workspace Bottom Status Bar */}
      <div className="flex h-6 w-full items-center justify-between border-t border-[var(--border)] bg-[var(--card)] px-3 text-[11px] text-[var(--muted-foreground)]">
        <div className="flex items-center gap-3">
          <span className="font-mono text-[var(--primary)]">🌿 dev</span>
          <span>•</span>
          <span>UTF-8</span>
          <span>•</span>
          <span>TypeScript / Rust</span>
        </div>
        <div className="flex items-center gap-3">
          <StatusBarModelSwitcher onOpenAutoTuner={() => setIsAutoTunerOpen(true)} />
          <span>•</span>
          <span className="text-[var(--accent)] font-medium">⚡ GPU 31.8 т/с</span>
          <span>•</span>
          <span>Ln 1, Col 1</span>
        </div>
      </div>

      {/* Modal SCR-05: Model Registry & Auto-Tuner */}
      {isAutoTunerOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-6 animate-in fade-in duration-150">
          <div className="w-full max-w-5xl max-h-[90vh] overflow-y-auto">
            <ModelRegistryManager onClose={() => setIsAutoTunerOpen(false)} />
          </div>
        </div>
      )}
    </div>
  );
};
