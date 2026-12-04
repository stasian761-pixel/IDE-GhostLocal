import { AlertCircle, Bug, Cpu, Layers, Play, ShieldCheck, Square, Variable } from 'lucide-react';
import type React from 'react';
import { memo, useEffect } from 'react';
import { useDebuggerStore } from '../../stores/debuggerStore';
import { BreakpointListPanel } from './BreakpointListPanel';
import { CallStackPanel } from './CallStackPanel';
import { ScopeVariablesTree } from './ScopeVariablesTree';
import { WatchExpressionsPanel } from './WatchExpressionsPanel';

interface DebugSidebarPanelProps {
  projectId: string;
}

interface SessionStatusCardProps {
  state: string;
  sessionName: string;
  memoryUsedBytes: number;
}

const SessionStatusCard: React.FC<SessionStatusCardProps> = memo(
  ({ state, sessionName, memoryUsedBytes }) => {
    const memoryMb = (memoryUsedBytes / (1024 * 1024)).toFixed(1);

    return (
      <div className="flex flex-col gap-2 p-3 rounded-lg bg-[#161F2E] border border-[#2D3F58]/60 text-xs">
        <div className="flex items-center justify-between">
          <span className="text-[#8A9EB5]">Статус сессии:</span>
          <span className="font-mono text-[#5BF0B8] font-semibold">{state}</span>
        </div>
        <div className="flex items-center justify-between">
          <span className="text-[#8A9EB5]">Профиль:</span>
          <span className="text-[#E3EDF7] truncate max-w-[140px]">{sessionName}</span>
        </div>
        <div className="flex items-center justify-between">
          <span className="text-[#8A9EB5] flex items-center gap-1">
            <Cpu className="w-3 h-3 text-[#9B77F5]" />
            RAM Sandbox:
          </span>
          <span className="font-mono text-[#9B77F5]">{memoryMb} МБ / 1024 МБ</span>
        </div>
      </div>
    );
  },
);

SessionStatusCard.displayName = 'SessionStatusCard';

export const DebugSidebarPanel: React.FC<DebugSidebarPanelProps> = ({ projectId }) => {
  const sessionStatus = useDebuggerStore((s) => s.sessionStatus);
  const launchConfigs = useDebuggerStore((s) => s.launchConfigs);
  const activeConfigId = useDebuggerStore((s) => s.activeConfigId);
  const isLoading = useDebuggerStore((s) => s.isLoading);
  const error = useDebuggerStore((s) => s.error);
  const startSession = useDebuggerStore((s) => s.startSession);
  const stopSession = useDebuggerStore((s) => s.stopSession);
  const loadLaunchConfigs = useDebuggerStore((s) => s.loadLaunchConfigs);
  const loadBreakpoints = useDebuggerStore((s) => s.loadBreakpoints);
  const loadWatchExpressions = useDebuggerStore((s) => s.loadWatchExpressions);
  const setActiveConfigId = useDebuggerStore((s) => s.setActiveConfigId);
  const clearError = useDebuggerStore((s) => s.clearError);

  useEffect(() => {
    loadLaunchConfigs(projectId);
    loadBreakpoints(projectId);
    loadWatchExpressions(projectId);
  }, [projectId, loadLaunchConfigs, loadBreakpoints, loadWatchExpressions]);

  return (
    <aside
      aria-label="Панель отладчика"
      className="flex flex-col h-full bg-[#0E141C] text-[#E3EDF7] p-3 gap-3 border-r border-[#2D3F58] overflow-y-auto w-full select-none"
    >
      <div className="flex items-center justify-between pb-2 border-b border-[#2D3F58]">
        <div className="flex items-center gap-2">
          <Bug className="w-4 h-4 text-[#5BF0B8]" />
          <h2 className="text-xs font-bold uppercase tracking-wider text-[#E3EDF7]">
            Отладка и запуск
          </h2>
        </div>
        <div className="flex items-center gap-1 text-[11px] text-[#5BF0B8] bg-[#5BF0B8]/10 px-2 py-0.5 rounded border border-[#5BF0B8]/20">
          <ShieldCheck className="w-3 h-3" />
          <span>127.0.0.1</span>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2 p-2.5 rounded-lg bg-[#F87171]/10 border border-[#F87171]/30 text-xs text-[#F87171]"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <div className="flex-1 text-[11px] leading-relaxed">{error}</div>
          <button
            type="button"
            onClick={clearError}
            className="text-[#F87171] hover:underline text-[10px]"
          >
            Закрыть
          </button>
        </div>
      )}

      {/* Launch Configuration Picker */}
      <div className="flex flex-col gap-1">
        <label htmlFor="launch-config-select" className="text-[11px] text-[#8A9EB5] font-medium">
          Профиль запуска (launch.json)
        </label>
        <select
          id="launch-config-select"
          value={activeConfigId || ''}
          onChange={(e) => setActiveConfigId(e.target.value)}
          disabled={sessionStatus.isActive || isLoading}
          className="bg-[#161F2E] border border-[#2D3F58] rounded-lg px-2.5 py-1.5 text-xs text-[#E3EDF7] focus:outline-none focus:border-[#5BF0B8] transition-colors disabled:opacity-50"
        >
          {launchConfigs.map((cfg) => (
            <option key={cfg.id} value={cfg.id}>
              {cfg.name} ({cfg.adapterType})
            </option>
          ))}
        </select>
      </div>

      {/* Start / Stop Debugger Button */}
      <div>
        {sessionStatus.isActive ? (
          <button
            type="button"
            onClick={() => stopSession(projectId)}
            disabled={isLoading}
            className="w-full flex items-center justify-center gap-2 py-2 px-3 rounded-lg bg-[#F87171]/20 hover:bg-[#F87171]/30 border border-[#F87171]/40 text-[#F87171] text-xs font-semibold focus-visible:ring-2 focus-visible:ring-[#F87171] transition-all"
          >
            <Square className="w-4 h-4 fill-current" />
            Остановить сессию (Shift+F5)
          </button>
        ) : (
          <button
            type="button"
            onClick={() => startSession(projectId)}
            disabled={isLoading || !activeConfigId}
            className="w-full flex items-center justify-center gap-2 py-2 px-3 rounded-lg bg-[#5BF0B8] hover:bg-[#4AE3A8] text-[#0E141C] text-xs font-semibold disabled:opacity-50 disabled:hover:bg-[#5BF0B8] focus-visible:ring-2 focus-visible:ring-[#5BF0B8] transition-all shadow-lg shadow-[#5BF0B8]/10"
          >
            <Play className="w-4 h-4 fill-current" />
            Запустить отладку (F5)
          </button>
        )}
      </div>

      {/* Live Session Status Card */}
      {sessionStatus.isActive && (
        <SessionStatusCard
          state={sessionStatus.state}
          sessionName={sessionStatus.sessionName}
          memoryUsedBytes={sessionStatus.memoryUsedBytes}
        />
      )}

      {/* Scope Variables Tree Section (TASK-032 / FEAT-SCR10-019) */}
      <div className="pt-2 border-t border-[#2D3F58]">
        <div className="flex items-center gap-1.5 pb-1 px-1">
          <Variable className="w-3.5 h-3.5 text-[#5BF0B8]" />
          <span className="text-xs font-semibold uppercase tracking-wider text-[#8A9EB5]">
            Переменные (Scope)
          </span>
        </div>
        <ScopeVariablesTree projectId={projectId} />
      </div>

      {/* Watch Expressions Section (TASK-032 / FEAT-SCR10-019) */}
      <div className="pt-2 border-t border-[#2D3F58]">
        <WatchExpressionsPanel projectId={projectId} />
      </div>

      {/* Call Stack Section (TASK-032 / FEAT-SCR10-020) */}
      <div className="pt-2 border-t border-[#2D3F58]">
        <div className="flex items-center gap-1.5 pb-1 px-1">
          <Layers className="w-3.5 h-3.5 text-[#9B77F5]" />
          <span className="text-xs font-semibold uppercase tracking-wider text-[#8A9EB5]">
            Стек вызовов (Call Stack)
          </span>
        </div>
        <CallStackPanel projectId={projectId} />
      </div>

      {/* Breakpoints Panel Section */}
      <div className="pt-2 border-t border-[#2D3F58]">
        <BreakpointListPanel projectId={projectId} />
      </div>
    </aside>
  );
};
