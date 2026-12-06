import { History, Loader2, Package, RotateCcw, ShieldCheck, Trash2 } from 'lucide-react';
import type React from 'react';
import type { ExtensionCheckpointDto, ExtensionPackageMetadata } from '../../core/ipc/pluginTypes';

interface PluginDetailPanelProps {
  extension: ExtensionPackageMetadata | null;
  checkpoints: ExtensionCheckpointDto[];
  isRollingBack: boolean;
  onToggleEnabled: (id: string, enabled: boolean) => void;
  onUninstall: (id: string) => void;
  onRollbackCheckpoint: (checkpointId: string) => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} Б`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} КБ`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(2)} МБ`;
}

const SentinelCheckpointsSection: React.FC<{
  checkpoints: ExtensionCheckpointDto[];
  isRollingBack: boolean;
  onRollbackCheckpoint: (checkpointId: string) => void;
}> = ({ checkpoints, isRollingBack, onRollbackCheckpoint }) => (
  <div className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-4">
    <div className="mb-3 flex items-center justify-between gap-2">
      <div className="flex items-center gap-2">
        <History className="h-4 w-4 text-[var(--accent)]" />
        <h4 className="text-xs font-semibold text-[var(--foreground)]">
          Снимки Sentinel расширений ({checkpoints.length})
        </h4>
      </div>
      <span className="text-[10px] text-[var(--muted-foreground)]">
        Мгновенный откат: Ctrl+Alt+Z
      </span>
    </div>

    {checkpoints.length === 0 ? (
      <p className="text-xs text-[var(--muted-foreground)]">
        Защитные снимки Sentinel пока не созданы. Они создаются автоматически перед установкой или
        удалением .vsix.
      </p>
    ) : (
      <ul className="space-y-2">
        {checkpoints.slice(0, 5).map((cp, index) => (
          <li
            key={cp.checkpointId}
            className="flex items-center justify-between gap-3 rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-xs"
          >
            <div className="min-w-0">
              <p className="truncate font-medium text-[var(--foreground)]">{cp.reason}</p>
              <p className="truncate text-[10px] text-[var(--muted-foreground)]">
                {cp.checkpointId} • Расширений: {cp.extensionCount} •{' '}
                {formatBytes(cp.compressedSizeBytes)}
              </p>
            </div>
            <button
              type="button"
              disabled={isRollingBack}
              onClick={() => onRollbackCheckpoint(cp.checkpointId)}
              aria-label={`Откатить снимок ${cp.checkpointId}`}
              className="inline-flex shrink-0 items-center gap-1 rounded-md border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 text-[11px] font-medium text-[var(--foreground)] hover:bg-[var(--muted)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] disabled:opacity-50"
            >
              {isRollingBack ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <RotateCcw className="h-3 w-3 text-[var(--accent)]" />
              )}
              <span>{index === 0 ? 'Откатить (Ctrl+Alt+Z)' : 'Откатить'}</span>
            </button>
          </li>
        ))}
      </ul>
    )}
  </div>
);

export const PluginDetailPanel: React.FC<PluginDetailPanelProps> = ({
  extension,
  checkpoints,
  isRollingBack,
  onToggleEnabled,
  onUninstall,
  onRollbackCheckpoint,
}) => {
  if (!extension) {
    return (
      <div className="flex h-full flex-col justify-between gap-4 overflow-y-auto">
        <div className="flex flex-1 flex-col items-center justify-center rounded-xl border border-dashed border-[var(--border)] bg-[var(--card)]/40 p-6 text-center">
          <Package className="mb-3 h-8 w-8 text-[var(--muted-foreground)]" />
          <p className="text-sm font-medium text-[var(--foreground)]">
            Выберите расширение для просмотра
          </p>
          <p className="mt-1 max-w-sm text-xs text-[var(--muted-foreground)]">
            Нажмите на установленное расширение слева или перетащите локальный файл .vsix для
            проверки через Air-Gapped Shield.
          </p>
        </div>

        <SentinelCheckpointsSection
          checkpoints={checkpoints}
          isRollingBack={isRollingBack}
          onRollbackCheckpoint={onRollbackCheckpoint}
        />
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col gap-4 overflow-y-auto pr-1">
      <div className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-base font-semibold text-[var(--foreground)]">
                {extension.displayName}
              </h3>
              <span className="rounded bg-[var(--muted)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--muted-foreground)]">
                v{extension.version}
              </span>
              {extension.isShieldVerified && (
                <span className="inline-flex items-center gap-1 rounded-full border border-[var(--primary)]/40 bg-[var(--primary)]/10 px-2 py-0.5 text-[10px] font-semibold text-[var(--primary)]">
                  <ShieldCheck className="h-3 w-3" />
                  <span>🛡️ Shield Verified</span>
                </span>
              )}
            </div>
            <p className="mt-1 text-xs text-[var(--muted-foreground)]">
              {extension.identifier} • Автор: {extension.author} • Категория: {extension.category}
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              role="switch"
              aria-checked={extension.isEnabled}
              aria-label={
                extension.isEnabled
                  ? `Отключить расширение ${extension.displayName}`
                  : `Включить расширение ${extension.displayName}`
              }
              onClick={() => onToggleEnabled(extension.id, !extension.isEnabled)}
              className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] ${
                extension.isEnabled
                  ? 'border-[var(--primary)]/50 bg-[var(--primary)]/15 text-[var(--primary)]'
                  : 'border-[var(--border)] bg-[var(--muted)] text-[var(--muted-foreground)]'
              }`}
            >
              {extension.isEnabled ? 'Включено' : 'Отключено'}
            </button>

            <button
              type="button"
              onClick={() => onUninstall(extension.id)}
              aria-label={`Удалить расширение ${extension.displayName}`}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--destructive)]/40 bg-[var(--destructive)]/10 px-3 py-1.5 text-xs font-medium text-[var(--destructive)] hover:bg-[var(--destructive)]/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--destructive)]"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Удалить</span>
            </button>
          </div>
        </div>

        <p className="mt-3 text-xs leading-relaxed text-[var(--foreground)]/90">
          {extension.description || 'Описание отсутствует в манифесте пакета.'}
        </p>

        <dl className="mt-4 grid grid-cols-1 gap-2 rounded-lg bg-[var(--background)] p-3 text-[11px] sm:grid-cols-2">
          <div>
            <dt className="text-[var(--muted-foreground)]">Размер пакета</dt>
            <dd className="font-medium text-[var(--foreground)]">
              {formatBytes(extension.fileSizeBytes)}
            </dd>
          </div>
          <div>
            <dt className="text-[var(--muted-foreground)]">Путь установки</dt>
            <dd className="truncate font-[var(--font-mono)] text-[var(--foreground)]">
              {extension.installPath}
            </dd>
          </div>
          <div className="sm:col-span-2">
            <dt className="text-[var(--muted-foreground)]">Контрольная сумма SHA-256</dt>
            <dd className="break-all font-[var(--font-mono)] text-[var(--foreground)]">
              {extension.packageSha256}
            </dd>
          </div>
        </dl>
      </div>

      <SentinelCheckpointsSection
        checkpoints={checkpoints}
        isRollingBack={isRollingBack}
        onRollbackCheckpoint={onRollbackCheckpoint}
      />
    </div>
  );
};
