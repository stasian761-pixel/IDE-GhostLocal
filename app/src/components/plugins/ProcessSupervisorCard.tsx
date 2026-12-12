import { Activity, Cpu, Loader2, RefreshCw, RotateCw, Square } from 'lucide-react';
import type React from 'react';
import { useShallow } from 'zustand/react/shallow';
import {
  AUX_JOB_MEMORY_LIMIT_MB,
  LSP_JOB_MEMORY_LIMIT_MB,
  type SupervisedProcessInfo,
  type SupervisedProcessStatus,
} from '../../core/ipc/mcpSupervisorTypes';
import { useMcpSupervisorStore } from '../../stores/mcpSupervisorStore';

const STATUS_META: Record<SupervisedProcessStatus, { label: string; className: string }> = {
  running: {
    label: 'Работает',
    className: 'bg-[var(--primary)]/15 text-[var(--primary)]',
  },
  crashed: {
    label: 'Сбой',
    className: 'bg-[var(--destructive)]/15 text-[var(--destructive)]',
  },
  crashLoopBlocked: {
    label: 'Заблокирован (Crash Loop)',
    className: 'bg-[var(--destructive)]/20 text-[var(--destructive)] font-semibold',
  },
  stopped: {
    label: 'Остановлен',
    className: 'bg-[var(--muted)] text-[var(--muted-foreground)]',
  },
};

function getPoolLabel(processType: SupervisedProcessInfo['processType']): string {
  if (processType === 'lsp') {
    return `Job_Workers_LSP ${LSP_JOB_MEMORY_LIMIT_MB} МБ`;
  }
  return `Job_Workers_Aux ${AUX_JOB_MEMORY_LIMIT_MB} МБ`;
}

const ProcessRow: React.FC<{
  proc: SupervisedProcessInfo;
  isBusy: boolean;
  onRestart: (pid: number) => void;
  onKill: (pid: number) => void;
}> = ({ proc, isBusy, onRestart, onKill }) => {
  const statusInfo = STATUS_META[proc.status] ?? STATUS_META.stopped;
  const isRestartBlocked = isBusy || proc.status === 'crashLoopBlocked';
  const isKillDisabled = isBusy || proc.status === 'stopped';

  return (
    <tr className="border-t border-[var(--border)] text-xs text-[var(--foreground)]">
      <td className="px-3 py-2.5 font-medium">
        <div>{proc.name}</div>
        <div className="font-mono text-[10px] uppercase text-[var(--muted-foreground)]">
          {proc.processType}
        </div>
      </td>
      <td className="px-3 py-2.5 text-[11px] text-[var(--muted-foreground)]">
        {getPoolLabel(proc.processType)}
      </td>
      <td className="px-3 py-2.5 font-mono text-[11px]">{proc.pid}</td>
      <td className="px-3 py-2.5 font-mono text-[11px]">
        {proc.memoryRssMb.toFixed(1)} / {proc.memoryLimitMb} МБ
      </td>
      <td className="px-3 py-2.5 font-mono text-[11px]">{proc.cpuPercent.toFixed(1)}%</td>
      <td className="px-3 py-2.5 font-mono text-[11px]">{proc.restartCount}</td>
      <td className="px-3 py-2.5">
        <span className={`inline-block rounded-md px-2 py-0.5 text-[11px] ${statusInfo.className}`}>
          {statusInfo.label}
        </span>
      </td>
      <td className="px-3 py-2.5">
        <div className="flex items-center justify-end gap-1.5">
          <button
            type="button"
            disabled={isRestartBlocked}
            onClick={() => onRestart(proc.pid)}
            aria-label={`Перезапустить процесс ${proc.name}`}
            className="inline-flex items-center gap-1 rounded-md border border-[var(--border)] bg-[var(--background)] px-2 py-1 text-[11px] text-[var(--foreground)] hover:bg-[var(--muted)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] disabled:opacity-50"
          >
            <RotateCw className="h-3 w-3" />
            <span>Перезапустить</span>
          </button>
          <button
            type="button"
            disabled={isKillDisabled}
            onClick={() => onKill(proc.pid)}
            aria-label={`Завершить процесс ${proc.name}`}
            className="inline-flex items-center gap-1 rounded-md border border-[var(--destructive)]/40 bg-[var(--destructive)]/10 px-2 py-1 text-[11px] text-[var(--destructive)] hover:bg-[var(--destructive)]/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--destructive)] disabled:opacity-50"
          >
            <Square className="h-3 w-3" />
            <span>Завершить</span>
          </button>
        </div>
      </td>
    </tr>
  );
};

export const ProcessSupervisorCard: React.FC = () => {
  const { processes, isLoading, isBusy } = useMcpSupervisorStore(
    useShallow((s) => ({
      processes: s.processes,
      isLoading: s.isLoading,
      isBusy: s.isBusy,
    })),
  );
  const loadProcesses = useMcpSupervisorStore((s) => s.loadProcesses);
  const restartProcess = useMcpSupervisorStore((s) => s.restartProcess);
  const killProcess = useMcpSupervisorStore((s) => s.killProcess);

  return (
    <div className="flex h-full flex-col gap-4 overflow-y-auto p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-[var(--foreground)]">
            Супервизор процессов LSP / DAP / MCP (Win32 JobObject)
          </h3>
          <p className="text-xs text-[var(--muted-foreground)]">
            Изоляция памяти и защита от процессов-зомби (Circuit Breaker: 3 сбоя за 60 с).
          </p>
        </div>

        <button
          type="button"
          disabled={isLoading || isBusy}
          onClick={() => void loadProcesses()}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--card)] px-3 text-xs font-medium text-[var(--foreground)] hover:bg-[var(--muted)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} />
          <span>Обновить</span>
        </button>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="flex items-center gap-3 rounded-xl border border-[var(--border)] bg-[var(--card)] p-3">
          <Cpu className="h-4 w-4 text-[var(--primary)]" />
          <div className="text-xs">
            <div className="font-semibold text-[var(--foreground)]">
              Job_Workers_LSP {LSP_JOB_MEMORY_LIMIT_MB} МБ
            </div>
            <div className="text-[11px] text-[var(--muted-foreground)]">
              Языковые серверы (rust-analyzer, tsserver, pyright)
            </div>
          </div>
        </div>

        <div className="flex items-center gap-3 rounded-xl border border-[var(--border)] bg-[var(--card)] p-3">
          <Activity className="h-4 w-4 text-[var(--accent)]" />
          <div className="text-xs">
            <div className="font-semibold text-[var(--foreground)]">
              Job_Workers_Aux {AUX_JOB_MEMORY_LIMIT_MB} МБ
            </div>
            <div className="text-[11px] text-[var(--muted-foreground)]">
              Отладчики DAP и локальные Stdio MCP-воркеры
            </div>
          </div>
        </div>
      </div>

      {isLoading ? (
        <div
          role="status"
          className="flex flex-1 items-center justify-center gap-2 text-xs text-[var(--muted-foreground)]"
        >
          <Loader2 className="h-4 w-4 animate-spin text-[var(--primary)]" />
          <span>Сбор телеметрии процессов Win32 JobObject...</span>
        </div>
      ) : processes.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center rounded-xl border border-dashed border-[var(--border)] p-8 text-center text-xs text-[var(--muted-foreground)]">
          <Activity className="mb-2 h-6 w-6 opacity-60" />
          <p className="font-medium text-[var(--foreground)]">Активных рабочих процессов нет</p>
          <p className="mt-1">
            LSP, DAP и Stdio MCP процессы появятся здесь автоматически после запуска.
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-[var(--border)] bg-[var(--card)]">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="bg-[var(--background)]/60 text-[11px] text-[var(--muted-foreground)]">
                <th className="px-3 py-2 font-medium">Процесс</th>
                <th className="px-3 py-2 font-medium">Пул JobObject</th>
                <th className="px-3 py-2 font-medium">PID</th>
                <th className="px-3 py-2 font-medium">Память RSS / Лимит</th>
                <th className="px-3 py-2 font-medium">CPU</th>
                <th className="px-3 py-2 font-medium">Рестарты</th>
                <th className="px-3 py-2 font-medium">Статус</th>
                <th className="px-3 py-2 text-right font-medium">Действия</th>
              </tr>
            </thead>
            <tbody>
              {processes.map((proc) => (
                <ProcessRow
                  key={proc.pid}
                  proc={proc}
                  isBusy={isBusy}
                  onRestart={(pid) => void restartProcess(pid)}
                  onKill={(pid) => void killProcess(pid)}
                />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
