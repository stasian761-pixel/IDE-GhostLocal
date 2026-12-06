import {
  CheckCircle2,
  Circle,
  Clock,
  Database,
  FolderOpen,
  GitCommitHorizontal,
  Loader2,
  Rocket,
  RotateCcw,
  ShieldCheck,
} from 'lucide-react';
import type React from 'react';
import type {
  DeploymentProgressPayload,
  DeploymentResultSummary,
} from '../../core/ipc/projectWizardTypes';

const DEPLOYMENT_STAGES: ReadonlyArray<{ step: number; label: string }> = [
  { step: 1, label: 'Распаковка tar.zst' },
  { step: 2, label: 'AI-артефакты' },
  { step: 3, label: 'Git Init' },
  { step: 4, label: 'Чекпоинт CP-000' },
  { step: 5, label: 'Первичный RAG' },
];

export interface DeploymentStepViewProps {
  isDeploying: boolean;
  progress: DeploymentProgressPayload | null;
  summary: DeploymentResultSummary | null;
  onStartDeployment: () => void;
  onCancelDeployment: () => void;
  onOpenProject: (summary: DeploymentResultSummary) => void;
}

const DeploymentSuccessCard: React.FC<{
  summary: DeploymentResultSummary;
  onOpenProject: (summary: DeploymentResultSummary) => void;
}> = ({ summary, onOpenProject }) => {
  const shortHash = summary.gitCommitHash ? summary.gitCommitHash.slice(0, 8) : 'Отключён';
  const checkpointLabel = summary.checkpointId || 'Отключён';

  return (
    <div className="flex flex-col gap-4 rounded-xl border border-[var(--primary)]/50 bg-[var(--primary)]/10 p-5">
      <div className="flex items-start gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--primary)] text-[var(--primary-foreground)]">
          <CheckCircle2 className="h-5 w-5" />
        </div>
        <div>
          <h3 className="text-sm font-semibold text-[var(--foreground)]">
            Проект успешно развёрнут!
          </h3>
          <p className="mt-0.5 text-xs font-mono text-[var(--muted-foreground)]">
            {summary.projectPath}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        <div className="rounded-lg border border-[var(--border)] bg-[var(--card)] p-2.5 text-xs">
          <div className="flex items-center gap-1 text-[10px] text-[var(--muted-foreground)]">
            <GitCommitHorizontal className="h-3 w-3 text-[var(--primary)]" />
            <span>Git коммит</span>
          </div>
          <div className="mt-1 font-mono font-semibold text-[var(--foreground)]">{shortHash}</div>
        </div>

        <div className="rounded-lg border border-[var(--border)] bg-[var(--card)] p-2.5 text-xs">
          <div className="flex items-center gap-1 text-[10px] text-[var(--muted-foreground)]">
            <ShieldCheck className="h-3 w-3 text-[var(--primary)]" />
            <span>Чекпоинт</span>
          </div>
          <div className="mt-1 font-mono font-semibold text-[var(--foreground)]">
            {checkpointLabel}
          </div>
        </div>

        <div className="rounded-lg border border-[var(--border)] bg-[var(--card)] p-2.5 text-xs">
          <div className="flex items-center gap-1 text-[10px] text-[var(--muted-foreground)]">
            <Database className="h-3 w-3 text-[var(--accent)]" />
            <span>RAG индекс</span>
          </div>
          <div className="mt-1 font-semibold text-[var(--foreground)]">
            {summary.indexedFilesCount} файлов
          </div>
        </div>

        <div className="rounded-lg border border-[var(--border)] bg-[var(--card)] p-2.5 text-xs">
          <div className="flex items-center gap-1 text-[10px] text-[var(--muted-foreground)]">
            <Clock className="h-3 w-3 text-[var(--primary)]" />
            <span>Время</span>
          </div>
          <div className="mt-1 font-semibold text-[var(--foreground)]">
            {summary.elapsedTotalMs} мс
          </div>
        </div>
      </div>

      <div className="flex justify-end">
        <button
          type="button"
          onClick={() => onOpenProject(summary)}
          className="inline-flex items-center gap-2 rounded-lg bg-[var(--primary)] px-4 py-2 text-xs font-semibold text-[var(--primary-foreground)] hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] cursor-pointer"
        >
          <FolderOpen className="h-4 w-4" />
          <span>Открыть проект в редакторе</span>
        </button>
      </div>
    </div>
  );
};

export const DeploymentStepView: React.FC<DeploymentStepViewProps> = ({
  isDeploying,
  progress,
  summary,
  onStartDeployment,
  onCancelDeployment,
  onOpenProject,
}) => {
  if (summary && !isDeploying) {
    return <DeploymentSuccessCard summary={summary} onOpenProject={onOpenProject} />;
  }

  const percentage = Math.min(100, Math.max(0, progress?.percentage ?? 0));
  const currentStep = progress?.currentStep ?? 0;

  return (
    <div className="flex h-full flex-col gap-5">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-[var(--foreground)]">
            {isDeploying ? 'Развертывание проекта...' : 'Готово к развертыванию проекта'}
          </h3>
          <p className="text-xs text-[var(--muted-foreground)]">
            Транзакционный конвейер из 5 этапов с гарантированным Clean Rollback при отмене.
          </p>
        </div>

        {isDeploying ? (
          <button
            type="button"
            onClick={onCancelDeployment}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--destructive)]/60 bg-[var(--destructive)]/10 px-3 py-1.5 text-xs font-medium text-[var(--destructive)] hover:bg-[var(--destructive)]/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--destructive)] cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Отменить (Clean Rollback)</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={onStartDeployment}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--primary)] px-4 py-2 text-xs font-semibold text-[var(--primary-foreground)] hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] cursor-pointer"
          >
            <Rocket className="h-3.5 w-3.5" />
            <span>Запустить развертывание</span>
          </button>
        )}
      </div>

      <div className="space-y-2 rounded-xl border border-[var(--border)] bg-[var(--card)] p-4">
        <div className="flex items-center justify-between text-xs">
          <span className="font-medium text-[var(--foreground)]">
            {progress?.stepName ?? 'Ожидание запуска'}
          </span>
          <span className="font-mono text-[var(--primary)]">
            {percentage}%{progress?.speedInfo ? ` • ${progress.speedInfo}` : ''}
          </span>
        </div>
        <div
          role="progressbar"
          tabIndex={0}
          aria-label="Прогресс развертывания проекта"
          aria-valuenow={percentage}
          aria-valuemin={0}
          aria-valuemax={100}
          className="h-2.5 w-full overflow-hidden rounded-full bg-[var(--muted)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
        >
          <div
            className="h-full rounded-full bg-[var(--primary)] transition-all duration-200"
            style={{ width: `${percentage}%` }}
          />
        </div>
      </div>

      <ol className="space-y-2" aria-label="Этапы развертывания проекта">
        {DEPLOYMENT_STAGES.map((stage) => {
          const isDone = currentStep > stage.step || percentage === 100;
          const isActive = isDeploying && currentStep === stage.step && percentage < 100;
          return (
            <li
              key={stage.step}
              className={`flex items-center justify-between rounded-lg border px-3.5 py-2.5 text-xs ${
                isActive
                  ? 'border-[var(--primary)]/60 bg-[var(--primary)]/10 text-[var(--foreground)]'
                  : 'border-[var(--border)] bg-[var(--card)] text-[var(--muted-foreground)]'
              }`}
            >
              <div className="flex items-center gap-2.5">
                {isDone ? (
                  <CheckCircle2 className="h-4 w-4 text-[var(--primary)]" />
                ) : isActive ? (
                  <Loader2 className="h-4 w-4 animate-spin text-[var(--primary)]" />
                ) : (
                  <Circle className="h-4 w-4 opacity-40" />
                )}
                <span className={isDone || isActive ? 'font-medium text-[var(--foreground)]' : ''}>
                  {stage.step}. {stage.label}
                </span>
              </div>
              <span className="text-[10px]">
                {isDone ? 'Готово' : isActive ? 'Выполняется...' : 'Ожидание'}
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
};
