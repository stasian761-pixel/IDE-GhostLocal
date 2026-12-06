import { AlertTriangle, CloudDownload, Play, RotateCcw, Trash2, X } from 'lucide-react';
import type React from 'react';
import { useCallback, useMemo } from 'react';
import { useShallow } from 'zustand/react/shallow';
import type { DownloadStatus, DownloadTaskState } from '../../core/ipc/downloadTypes';
import {
  computeDownloadPercent,
  selectRecoverableDownloads,
  useDownloadStore,
} from '../../stores/downloadStore';
import { useModelHubStore } from '../../stores/modelHubStore';
import { ActiveDownloadCard } from './ActiveDownloadCard';

const STATUS_SORT_ORDER: Record<DownloadStatus, number> = {
  downloading: 0,
  verifyingHash: 1,
  allocatingDisk: 2,
  pending: 3,
  paused: 4,
  failed: 5,
  completed: 6,
  cancelled: 7,
};

const RecoveryTaskRow: React.FC<{
  task: DownloadTaskState;
  isBusy: boolean;
  onResume: (taskId: string) => void;
  onDiscard: (taskId: string) => void;
}> = ({ task, isBusy, onResume, onDiscard }) => {
  const percent = computeDownloadPercent(task.downloadedBytes, task.totalBytes);
  return (
    <div className="flex flex-col gap-2 rounded-lg border border-[var(--border)] bg-[var(--card)]/90 p-3 sm:flex-row sm:items-center sm:justify-between">
      <p className="text-xs text-[var(--foreground)]">
        Найдена незавершённая загрузка <strong className="font-mono">{task.fileName}</strong>{' '}
        (скачано {percent}%). Возобновить?
      </p>
      <div className="flex shrink-0 items-center gap-2">
        <button
          type="button"
          onClick={() => onResume(task.taskId)}
          disabled={isBusy}
          aria-label={`Возобновить незавершённую загрузку ${task.fileName}`}
          className="inline-flex items-center gap-1 rounded-lg bg-[var(--primary)] px-3 py-1.5 text-xs font-semibold text-[var(--primary-foreground)] hover:opacity-90 focus-visible:ring-2 focus-visible:ring-[var(--primary)] disabled:opacity-50"
        >
          <Play className="h-3 w-3" aria-hidden="true" />
          <span>Возобновить</span>
        </button>
        <button
          type="button"
          onClick={() => onDiscard(task.taskId)}
          disabled={isBusy}
          aria-label={`Удалить .part для ${task.fileName}`}
          className="inline-flex items-center gap-1 rounded-lg border border-[var(--destructive)]/40 bg-[var(--destructive)]/10 px-3 py-1.5 text-xs font-medium text-[var(--destructive)] hover:bg-[var(--destructive)]/20 focus-visible:ring-2 focus-visible:ring-[var(--destructive)] disabled:opacity-50"
        >
          <Trash2 className="h-3 w-3" aria-hidden="true" />
          <span>Удалить .part</span>
        </button>
      </div>
    </div>
  );
};

const RecoveryBanner: React.FC<{
  tasks: DownloadTaskState[];
  busyTaskIds: Record<string, boolean>;
  onResume: (taskId: string) => void;
  onDiscard: (taskId: string) => void;
}> = ({ tasks, busyTaskIds, onResume, onDiscard }) => {
  if (tasks.length === 0) {
    return null;
  }
  return (
    <section
      aria-label="Восстановление незавершённых загрузок"
      className="space-y-2.5 rounded-xl border border-[var(--primary)]/40 bg-[var(--primary)]/10 p-4"
    >
      <div className="flex items-center gap-2 text-xs font-semibold text-[var(--primary)]">
        <RotateCcw className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span>Восстановление прерванных загрузок</span>
      </div>
      <div className="space-y-2">
        {tasks.map((task) => (
          <RecoveryTaskRow
            key={task.taskId}
            task={task}
            isBusy={Boolean(busyTaskIds[task.taskId])}
            onResume={onResume}
            onDiscard={onDiscard}
          />
        ))}
      </div>
    </section>
  );
};

const DownloadErrorBanner: React.FC<{ error: string; onClear: () => void }> = ({
  error,
  onClear,
}) => (
  <div
    role="alert"
    className="flex items-center justify-between gap-2 rounded-lg border border-[var(--destructive)]/40 bg-[var(--destructive)]/10 px-4 py-2.5 text-xs text-[var(--destructive)]"
  >
    <div className="flex items-center gap-2">
      <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
      <span>{error}</span>
    </div>
    <button
      type="button"
      onClick={onClear}
      aria-label="Скрыть ошибку загрузки"
      className="rounded p-1 hover:bg-[var(--destructive)]/20 focus-visible:ring-2 focus-visible:ring-[var(--destructive)]"
    >
      <X className="h-3.5 w-3.5" aria-hidden="true" />
    </button>
  </div>
);

const DownloadsEmptyState: React.FC<{ onOpenCatalog: () => void }> = ({ onOpenCatalog }) => (
  <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-[var(--border)] bg-[var(--card)]/60 py-14 text-center">
    <CloudDownload className="h-9 w-9 text-[var(--muted-foreground)]" aria-hidden="true" />
    <p className="text-sm font-medium text-[var(--foreground)]">Нет активных загрузок</p>
    <p className="max-w-md text-xs text-[var(--muted-foreground)]">
      Выберите локальную модель GGUF в каталоге и подтвердите доступ через Air-Gapped Shield, чтобы
      запустить 4-поточную загрузку с проверкой SHA-256.
    </p>
    <button
      type="button"
      onClick={onOpenCatalog}
      className="rounded-lg bg-[var(--primary)] px-3.5 py-1.5 text-xs font-semibold text-[var(--primary-foreground)] hover:opacity-90 focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
    >
      Перейти в каталог моделей
    </button>
  </div>
);

export const DownloadsTab: React.FC = () => {
  const { tasks, hashProgress, isLoadingTasks, busyTaskIds, error } = useDownloadStore(
    useShallow((s) => ({
      tasks: s.tasks,
      hashProgress: s.hashProgress,
      isLoadingTasks: s.isLoadingTasks,
      busyTaskIds: s.busyTaskIds,
      error: s.error,
    })),
  );
  const pauseDownload = useDownloadStore((s) => s.pauseDownload);
  const resumeDownload = useDownloadStore((s) => s.resumeDownload);
  const cancelDownload = useDownloadStore((s) => s.cancelDownload);
  const clearHistory = useDownloadStore((s) => s.clearHistory);
  const clearError = useDownloadStore((s) => s.clearError);
  const setActiveTab = useModelHubStore((s) => s.setActiveTab);

  const recoverableTasks = useMemo(() => selectRecoverableDownloads(tasks), [tasks]);
  const sortedTasks = useMemo(
    () =>
      Object.values(tasks).sort(
        (a, b) => STATUS_SORT_ORDER[a.status] - STATUS_SORT_ORDER[b.status],
      ),
    [tasks],
  );
  const hasClearableHistory = useMemo(
    () =>
      sortedTasks.some(
        (t) => t.status === 'completed' || t.status === 'cancelled' || t.status === 'failed',
      ),
    [sortedTasks],
  );

  const handleRetryCorrupted = useCallback(
    async (task: DownloadTaskState) => {
      const cancelled = await cancelDownload(task.taskId, true);
      if (!cancelled) {
        return;
      }
      const catalogModel = useModelHubStore.getState().models.find((m) => m.id === task.modelId);
      if (catalogModel) {
        await useModelHubStore.getState().requestModelConsent(catalogModel);
      }
    },
    [cancelDownload],
  );

  return (
    <div className="space-y-4">
      {error && <DownloadErrorBanner error={error} onClear={clearError} />}
      <RecoveryBanner
        tasks={recoverableTasks}
        busyTaskIds={busyTaskIds}
        onResume={(id) => void resumeDownload(id)}
        onDiscard={(id) => void cancelDownload(id, true)}
      />
      {isLoadingTasks && sortedTasks.length === 0 ? (
        <div className="space-y-3" aria-busy="true" aria-label="Загрузка списка задач скачивания">
          {[1, 2].map((idx) => (
            <div
              key={idx}
              className="h-36 animate-pulse rounded-xl border border-[var(--border)] bg-[var(--muted)]/40"
            />
          ))}
        </div>
      ) : sortedTasks.length === 0 ? (
        <DownloadsEmptyState onOpenCatalog={() => setActiveTab('catalog')} />
      ) : (
        <div className="space-y-3">
          {hasClearableHistory && (
            <div className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border)] bg-[var(--card)]/70 px-3.5 py-2">
              <span className="text-xs text-[var(--muted-foreground)]">
                Задачи в очереди: {sortedTasks.length}
              </span>
              <button
                type="button"
                onClick={() => void clearHistory()}
                aria-label="Очистить завершённые и отменённые загрузки"
                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--destructive)]/40 bg-[var(--destructive)]/10 px-3 py-1 text-xs font-medium text-[var(--destructive)] hover:bg-[var(--destructive)]/20 focus-visible:ring-2 focus-visible:ring-[var(--destructive)]"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Очистить очередь</span>
              </button>
            </div>
          )}
          {sortedTasks.map((task) => (
            <ActiveDownloadCard
              key={task.taskId}
              task={task}
              hashProgress={hashProgress[task.taskId] ?? null}
              isBusy={Boolean(busyTaskIds[task.taskId])}
              onPause={(id) => void pauseDownload(id)}
              onResume={(id) => void resumeDownload(id)}
              onCancel={(id, del) => void cancelDownload(id, del)}
              onRetryCorrupted={(t) => void handleRetryCorrupted(t)}
            />
          ))}
        </div>
      )}
    </div>
  );
};
