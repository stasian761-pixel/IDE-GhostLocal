import { AlertTriangle, CheckCircle2, Pause, Play, RefreshCw, Trash2, XCircle } from 'lucide-react';
import type React from 'react';
import type {
  ChunkState,
  DownloadStatus,
  DownloadTaskState,
  HashProgressPayload,
} from '../../core/ipc/downloadTypes';
import {
  computeChunkPercent,
  computeDownloadPercent,
  formatEta,
  formatSpeedMb,
} from '../../stores/downloadStore';
import { Sha256VerificationBanner } from './Sha256VerificationBanner';
import { formatFileSize } from './modelHubFormatters';

export interface ActiveDownloadCardProps {
  task: DownloadTaskState;
  hashProgress: HashProgressPayload | null;
  isBusy: boolean;
  onPause: (taskId: string) => void;
  onResume: (taskId: string) => void;
  onCancel: (taskId: string, deletePartFile: boolean) => void;
  onRetryCorrupted?: (task: DownloadTaskState) => void;
}

const STATUS_BADGE_MAP: Record<DownloadStatus, { label: string; toneClass: string }> = {
  pending: {
    label: 'В очереди',
    toneClass: 'border-[var(--border)] bg-[var(--muted)] text-[var(--muted-foreground)]',
  },
  allocatingDisk: {
    label: 'Выделение диска',
    toneClass: 'border-[var(--accent)]/40 bg-[var(--accent)]/15 text-[var(--accent)]',
  },
  downloading: {
    label: 'Загрузка (4 потока)',
    toneClass: 'border-[var(--primary)]/50 bg-[var(--primary)]/15 text-[var(--primary)]',
  },
  paused: {
    label: 'На паузе',
    toneClass: 'border-[var(--border)] bg-[var(--muted)] text-[var(--foreground)]',
  },
  verifyingHash: {
    label: 'Проверка SHA-256',
    toneClass: 'border-[var(--accent)]/50 bg-[var(--accent)]/15 text-[var(--accent)]',
  },
  completed: {
    label: 'Завершено',
    toneClass: 'border-[var(--primary)]/50 bg-[var(--primary)]/15 text-[var(--primary)]',
  },
  failed: {
    label: 'Ошибка',
    toneClass:
      'border-[var(--destructive)]/50 bg-[var(--destructive)]/15 text-[var(--destructive)]',
  },
  cancelled: {
    label: 'Отменено',
    toneClass: 'border-[var(--border)] bg-[var(--muted)]/60 text-[var(--muted-foreground)]',
  },
};

const CHUNK_BAR_TONES = [
  'bg-[var(--primary)]',
  'bg-[var(--accent)]',
  'bg-[var(--primary)]/80',
  'bg-[var(--accent)]/80',
];

const DownloadOverallProgress: React.FC<{ task: DownloadTaskState; percent: number }> = ({
  task,
  percent,
}) => (
  <div className="space-y-1.5">
    <div className="flex items-center justify-between text-xs">
      <span className="font-mono text-[var(--foreground)]">
        {formatFileSize(task.downloadedBytes)} / {formatFileSize(task.totalBytes)}
      </span>
      <span className="font-mono text-[var(--muted-foreground)]">
        {formatSpeedMb(task.speedBytesPerSec)} • ETA: {formatEta(task.etaSeconds)} • {percent}%
      </span>
    </div>
    <div
      role="progressbar"
      tabIndex={0}
      aria-label={`Общий прогресс загрузки ${task.fileName}`}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
      className="h-2.5 w-full overflow-hidden rounded-full bg-[var(--muted)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
    >
      <div
        className="h-full rounded-full bg-[var(--primary)] transition-all duration-150"
        style={{ width: `${percent}%` }}
      />
    </div>
  </div>
);

const ChunkSegmentsBar: React.FC<{ chunks: ChunkState[] }> = ({ chunks }) => {
  if (chunks.length === 0) {
    return null;
  }
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-[10px] text-[var(--muted-foreground)]">
        <span>Сегменты HTTP-Range ({chunks.length})</span>
        <span>
          {chunks.filter((c) => c.isCompleted).length}/{chunks.length} готово
        </span>
      </div>
      <div
        className="grid gap-1.5"
        style={{ gridTemplateColumns: `repeat(${chunks.length}, 1fr)` }}
      >
        {chunks.map((chunk) => {
          const pct = computeChunkPercent(chunk);
          const tone = chunk.isCompleted
            ? 'bg-[var(--primary)]'
            : CHUNK_BAR_TONES[chunk.chunkIndex % CHUNK_BAR_TONES.length];
          return (
            <div
              key={chunk.chunkIndex}
              title={`Поток ${chunk.chunkIndex + 1}: ${pct}%`}
              aria-label={`Сегмент ${chunk.chunkIndex + 1}: ${pct}%`}
              className="h-2 overflow-hidden rounded-sm border border-[var(--border)] bg-[var(--muted)]"
            >
              <div
                className={`h-full transition-all duration-150 ${tone}`}
                style={{ width: `${pct}%` }}
              />
            </div>
          );
        })}
      </div>
    </div>
  );
};

const ChecksumMismatchAlert: React.FC<{
  task: DownloadTaskState;
  isBusy: boolean;
  onRetry: () => void;
}> = ({ task, isBusy, onRetry }) => (
  <div
    role="alert"
    className="space-y-2 rounded-lg border border-[var(--destructive)]/50 bg-[var(--destructive)]/10 p-3 text-xs text-[var(--destructive)]"
  >
    <div className="flex items-start gap-2">
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <div className="space-y-1">
        <p className="font-semibold">
          CHECKSUM_MISMATCH: контрольная сумма SHA-256 не совпала. Файл может быть повреждён.
        </p>
        {task.errorMessage && <p className="text-[11px] opacity-90">{task.errorMessage}</p>}
        <p className="font-mono text-[10px] break-all">
          Ожидалось: {task.expectedSha256}
          {task.actualSha256 ? ` • Получено: ${task.actualSha256}` : ''}
        </p>
      </div>
    </div>
    <button
      type="button"
      onClick={onRetry}
      disabled={isBusy}
      aria-label={`Удалить повреждённый файл ${task.fileName} и перекачать`}
      className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--destructive)] px-3 py-1.5 text-xs font-semibold text-[var(--destructive-foreground)] hover:opacity-90 focus-visible:ring-2 focus-visible:ring-[var(--destructive)] disabled:opacity-50"
    >
      <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
      <span>Удалить повреждённый файл и перекачать</span>
    </button>
  </div>
);

const DownloadCardActions: React.FC<{
  task: DownloadTaskState;
  isBusy: boolean;
  isChecksumMismatch: boolean;
  onPause: (taskId: string) => void;
  onResume: (taskId: string) => void;
  onCancel: (taskId: string, deletePartFile: boolean) => void;
}> = ({ task, isBusy, isChecksumMismatch, onPause, onResume, onCancel }) => {
  const canPause =
    task.status === 'pending' || task.status === 'allocatingDisk' || task.status === 'downloading';
  const canResume = task.status === 'paused' || (task.status === 'failed' && !isChecksumMismatch);
  const canCancel = task.status !== 'completed' && task.status !== 'cancelled';

  if (!canPause && !canResume && !canCancel) {
    return null;
  }

  return (
    <div className="flex flex-wrap items-center gap-2 border-t border-[var(--border)] pt-3">
      {canPause && (
        <button
          type="button"
          onClick={() => onPause(task.taskId)}
          disabled={isBusy}
          aria-label={`Приостановить загрузку ${task.fileName}`}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--muted)] px-3 py-1.5 text-xs font-medium text-[var(--foreground)] hover:opacity-90 focus-visible:ring-2 focus-visible:ring-[var(--primary)] disabled:opacity-50"
        >
          <Pause className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Пауза</span>
        </button>
      )}
      {canResume && (
        <button
          type="button"
          onClick={() => onResume(task.taskId)}
          disabled={isBusy}
          aria-label={`Возобновить загрузку ${task.fileName}`}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--primary)] px-3 py-1.5 text-xs font-semibold text-[var(--primary-foreground)] hover:opacity-90 focus-visible:ring-2 focus-visible:ring-[var(--primary)] disabled:opacity-50"
        >
          <Play className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Возобновить</span>
        </button>
      )}
      {canCancel && (
        <button
          type="button"
          onClick={() => onCancel(task.taskId, true)}
          disabled={isBusy}
          aria-label={`Отменить загрузку ${task.fileName} и удалить .part`}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--destructive)]/40 bg-[var(--destructive)]/10 px-3 py-1.5 text-xs font-medium text-[var(--destructive)] hover:bg-[var(--destructive)]/20 focus-visible:ring-2 focus-visible:ring-[var(--destructive)] disabled:opacity-50"
        >
          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Отмена (удалить .part)</span>
        </button>
      )}
    </div>
  );
};

export const ActiveDownloadCard: React.FC<ActiveDownloadCardProps> = ({
  task,
  hashProgress,
  isBusy,
  onPause,
  onResume,
  onCancel,
  onRetryCorrupted,
}) => {
  const percent = computeDownloadPercent(task.downloadedBytes, task.totalBytes);
  const badge = STATUS_BADGE_MAP[task.status];
  const isChecksumMismatch =
    task.status === 'failed' &&
    Boolean(task.errorMessage?.toUpperCase().includes('CHECKSUM_MISMATCH'));
  const showGenericError =
    task.status === 'failed' && !isChecksumMismatch && Boolean(task.errorMessage);

  return (
    <article className="space-y-3 rounded-xl border border-[var(--border)] bg-[var(--card)] p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="truncate text-sm font-semibold text-[var(--foreground)]">
            {task.fileName}
          </h3>
          <p className="truncate font-mono text-[11px] text-[var(--muted-foreground)]">
            {task.modelId}
          </p>
        </div>
        <span
          className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-0.5 text-[10px] font-semibold ${badge.toneClass}`}
        >
          {task.status === 'completed' && <CheckCircle2 className="h-3 w-3" aria-hidden="true" />}
          {task.status === 'failed' && <XCircle className="h-3 w-3" aria-hidden="true" />}
          {badge.label}
        </span>
      </div>

      <DownloadOverallProgress task={task} percent={percent} />
      <ChunkSegmentsBar chunks={task.chunks} />

      {task.status === 'verifyingHash' && (
        <Sha256VerificationBanner
          expectedSha256={task.expectedSha256}
          actualSha256={task.actualSha256}
          progress={hashProgress}
        />
      )}
      {isChecksumMismatch && (
        <ChecksumMismatchAlert
          task={task}
          isBusy={isBusy}
          onRetry={() => (onRetryCorrupted ? onRetryCorrupted(task) : onCancel(task.taskId, true))}
        />
      )}
      {showGenericError && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-[var(--destructive)]/40 bg-[var(--destructive)]/10 p-2.5 text-xs text-[var(--destructive)]"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{task.errorMessage}</span>
        </div>
      )}

      <DownloadCardActions
        task={task}
        isBusy={isBusy}
        isChecksumMismatch={isChecksumMismatch}
        onPause={onPause}
        onResume={onResume}
        onCancel={onCancel}
      />
    </article>
  );
};
