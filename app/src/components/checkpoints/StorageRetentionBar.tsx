import { AlertTriangle, CheckCircle2, Database, Sparkles } from 'lucide-react';
import type React from 'react';
import { useTimelineStore } from '../../stores/timelineStore';

export const StorageRetentionBar: React.FC = () => {
  const storageStats = useTimelineStore((state) => state.storageStats);
  const isPruning = useTimelineStore((state) => state.isPruning);
  const runManualPrune = useTimelineStore((state) => state.runManualPrune);

  if (!storageStats) {
    return null;
  }

  const formatMb = (bytes: number) => {
    return (bytes / (1024 * 1024)).toFixed(1);
  };

  const usedBytes = storageStats.databaseFileSizeBytes;
  const quotaBytes = storageStats.quotaLimitBytes || 1024 * 1024 * 1024;
  const percentUsed = Math.min(100, Math.round((usedBytes / quotaBytes) * 100));

  const getHealthBadge = () => {
    switch (storageStats.storageHealth) {
      case 'critical':
        return (
          <span className="inline-flex items-center gap-1 rounded bg-rose-500/15 px-2 py-0.5 text-xs font-semibold text-rose-400 border border-rose-500/30">
            <AlertTriangle className="h-3 w-3" />
            Квота исчерпана ({percentUsed}%)
          </span>
        );
      case 'warning':
        return (
          <span className="inline-flex items-center gap-1 rounded bg-amber-500/15 px-2 py-0.5 text-xs font-semibold text-amber-400 border border-amber-500/30">
            <AlertTriangle className="h-3 w-3" />
            Внимание ({percentUsed}%)
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center gap-1 rounded bg-[#5BF0B8]/15 px-2 py-0.5 text-xs font-semibold text-[#5BF0B8] border border-[#5BF0B8]/30">
            <CheckCircle2 className="h-3 w-3" />
            Норма ({percentUsed}%)
          </span>
        );
    }
  };

  const getProgressBarColor = () => {
    if (storageStats.storageHealth === 'critical') return 'bg-rose-500';
    if (storageStats.storageHealth === 'warning') return 'bg-amber-500';
    return 'bg-[#5BF0B8]';
  };

  return (
    <div className="flex flex-col gap-2 border-t border-slate-800 bg-[#0e141c] p-3 text-xs text-slate-300">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Database className="h-4 w-4 text-slate-400" />
          <span className="font-medium text-slate-200">
            Занято: {formatMb(usedBytes)} МБ / {formatMb(quotaBytes)} МБ
          </span>
          {getHealthBadge()}
        </div>

        <div className="flex items-center gap-3">
          <span className="text-slate-400">
            Всего: <strong className="text-slate-200">{storageStats.totalCheckpointsCount}</strong>
          </span>
          <span className="text-slate-400">
            📌 Закреплено:{' '}
            <strong className="text-amber-400">{storageStats.totalPinnedCount}</strong>
          </span>

          <button
            type="button"
            disabled={isPruning}
            onClick={() => runManualPrune()}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-[#16202e] px-2.5 py-1 text-xs font-medium text-slate-300 transition-colors hover:border-[#5BF0B8]/50 hover:text-[#5BF0B8] disabled:opacity-50"
          >
            <Sparkles className={`h-3 w-3 ${isPruning ? 'animate-spin text-[#5BF0B8]' : ''}`} />
            {isPruning ? 'Очистка...' : 'Очистить сейчас'}
          </button>
        </div>
      </div>

      <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
        <div
          className={`h-full transition-all duration-300 ${getProgressBarColor()}`}
          style={{ width: `${percentUsed}%` }}
        />
      </div>
    </div>
  );
};
