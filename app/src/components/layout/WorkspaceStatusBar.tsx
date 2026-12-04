import { Cpu, GitBranch, Play, ShieldCheck, Terminal as TerminalIcon } from 'lucide-react';
import type React from 'react';
import { useEffect } from 'react';
import { useGitStore } from '../../stores/gitStore';
import { useTelemetryStore } from '../../stores/telemetryStore';
import { useTerminalStore } from '../../stores/terminalStore';
import { StatusBarModelSwitcher } from './StatusBarModelSwitcher';

export interface WorkspaceStatusBarProps {
  onOpenAutoTuner?: () => void;
  onGitClick?: () => void;
  className?: string;
}

export const WorkspaceStatusBar: React.FC<WorkspaceStatusBarProps> = ({
  onOpenAutoTuner,
  onGitClick,
  className = '',
}) => {
  const {
    vramUsedMb,
    vramTotalMb,
    isVramWarning,
    isVramCritical,
    tokensPerSecEma,
    isGenerating,
    shieldOk,
    cursorLine,
    cursorColumn,
    activeLanguage,
    fetchTelemetry,
  } = useTelemetryStore();

  const isRepo = useGitStore((state) => state.isRepo);
  const storeBranch = useGitStore((state) => state.currentBranch);
  const storeDirtyCount = useGitStore((state) => state.dirtyCount);
  const gitBranch = isRepo ? storeBranch : null;
  const gitDirtyCount = isRepo ? storeDirtyCount : 0;

  const isTerminalOpen = useTerminalStore((state) => state.isOpen);
  const activeSessionId = useTerminalStore((state) => state.activeSessionId);
  const toggleTerminal = useTerminalStore((state) => state.toggleTerminal);

  useEffect(() => {
    void fetchTelemetry();
    const interval = setInterval(() => {
      void fetchTelemetry();
    }, 3000);
    return () => clearInterval(interval);
  }, [fetchTelemetry]);

  // VRAM color calculation
  const vramUsedGb = (vramUsedMb / 1024).toFixed(1);
  const vramTotalGb = (vramTotalMb / 1024).toFixed(1);
  const vramColorClass = isVramCritical
    ? 'text-rose-400 font-semibold animate-pulse'
    : isVramWarning
      ? 'text-amber-400 font-medium'
      : 'text-[#5BF0B8]';

  return (
    <footer
      aria-label="Строка состояния рабочего пространства"
      className={`h-[26px] min-h-[26px] max-h-[26px] border-t border-[#1E293B] bg-[#0E141C] text-[11px] font-mono text-slate-400 px-3 flex items-center justify-between select-none z-30 ${className}`}
    >
      {/* Left Segment: Git & Offline Shield */}
      <div className="flex items-center gap-3 shrink-0">
        {/* Git Branch Widget */}
        <button
          type="button"
          onClick={onGitClick}
          aria-label={`Git ветка: ${gitBranch || 'нет репозитория'}, изменений: ${gitDirtyCount}`}
          className="flex items-center gap-1.5 text-slate-300 hover:text-white transition-colors focus:outline-none focus-visible:ring-1 focus-visible:ring-[#5BF0B8] rounded px-1 -mx-1"
        >
          <GitBranch className="h-3 w-3 text-slate-400" />
          <span>{gitBranch ? gitBranch : 'Git: —'}</span>
          {gitDirtyCount > 0 && (
            <span className="rounded bg-slate-800 px-1 py-0.2 text-[10px] text-amber-400">
              +{gitDirtyCount}
            </span>
          )}
        </button>

        <span className="text-slate-700">•</span>

        {/* Air-Gapped Network Shield Widget */}
        <div
          aria-label="Сетевой щит: 100% Offline-First, внешняя телеметрия заблокирована"
          className="flex items-center gap-1 text-[#5BF0B8]"
        >
          <ShieldCheck className="h-3 w-3" />
          <span>{shieldOk ? '100% Local (0 B/s)' : 'Shield Alert'}</span>
        </div>
      </div>

      {/* Center Segment: Cursor Position & Language */}
      <div className="flex items-center gap-3 text-slate-500 shrink min-w-0 overflow-hidden">
        <span aria-label={`Строка ${cursorLine}, колонка ${cursorColumn}`} className="shrink-0">
          Стр {cursorLine}, Кол {cursorColumn}
        </span>
        <span className="text-slate-700 shrink-0">•</span>
        <span className="shrink-0">UTF-8</span>
        <span className="text-slate-700 shrink-0">•</span>
        <span className="text-slate-400 font-medium truncate">{activeLanguage}</span>
      </div>

      {/* Right Segment: VRAM, Speed, Model Switcher, Terminal */}
      <div className="flex items-center gap-3 shrink-0">
        {/* VRAM Meter */}
        <button
          type="button"
          onClick={onOpenAutoTuner}
          aria-label={`Использование видеопамяти: ${vramUsedGb} из ${vramTotalGb} ГБ`}
          className={`flex items-center gap-1 px-1 -mx-1 rounded transition-colors focus:outline-none focus-visible:ring-1 focus-visible:ring-[#5BF0B8] ${vramColorClass}`}
        >
          <Cpu className="h-3 w-3" />
          <span>
            VRAM: {vramUsedGb} / {vramTotalGb} ГБ
          </span>
        </button>

        <span className="text-slate-700">•</span>

        {/* Inference Speed */}
        <div
          aria-label={`Скорость локальной генерации: ${
            isGenerating ? `${tokensPerSecEma.toFixed(1)} т/с` : 'готов к работе'
          }`}
          className="flex items-center gap-1 text-[#9B77F5] font-medium"
        >
          <span>
            ⚡ {isGenerating || tokensPerSecEma > 0 ? `${tokensPerSecEma.toFixed(1)} т/с` : 'Готов'}
          </span>
        </div>

        <span className="text-slate-700">•</span>

        {/* Model Switcher Component */}
        <StatusBarModelSwitcher onOpenAutoTuner={onOpenAutoTuner} />

        <span className="text-slate-700">•</span>

        {/* Toggle Terminal Button */}
        <button
          type="button"
          onClick={toggleTerminal}
          aria-label="Переключить панель терминала (Ctrl+`)"
          className={`flex items-center gap-1 px-1.5 py-0.5 rounded transition-colors focus:outline-none focus-visible:ring-1 focus-visible:ring-[#5BF0B8] ${
            isTerminalOpen && activeSessionId !== 'debug-repl'
              ? 'bg-[#1E293B] text-[#5BF0B8]'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <TerminalIcon className="h-3 w-3" />
          <span>Терминал</span>
        </button>

        <span className="text-slate-700">•</span>

        {/* Toggle REPL Button */}
        <button
          type="button"
          onClick={() => {
            const term = useTerminalStore.getState();
            if (term.isOpen && term.activeSessionId === 'debug-repl') {
              term.closeTerminal();
            } else {
              term.openTerminal();
              term.setActiveSession('debug-repl');
            }
          }}
          aria-label="Открыть консоль Debug REPL"
          className={`flex items-center gap-1 px-1.5 py-0.5 rounded transition-colors focus:outline-none focus-visible:ring-1 focus-visible:ring-[#5BF0B8] ${
            isTerminalOpen && activeSessionId === 'debug-repl'
              ? 'bg-[#1E293B] text-[#5BF0B8]'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <Play className="h-3 w-3 text-[#5BF0B8]" />
          <span>REPL</span>
        </button>
      </div>
    </footer>
  );
};
