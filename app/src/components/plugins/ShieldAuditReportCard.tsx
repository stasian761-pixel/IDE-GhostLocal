import {
  AlertTriangle,
  Cpu,
  FileCode2,
  FolderLock,
  Loader2,
  Network,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import type React from 'react';
import { useState } from 'react';
import type { ExtensionAuditResult, ShieldAuditVerdict } from '../../core/ipc/pluginTypes';

interface ShieldAuditReportCardProps {
  auditResult: ExtensionAuditResult;
  isInstalling: boolean;
  onInstall: (createCheckpoint: boolean) => void;
  onCancel: () => void;
}

interface VerdictBadgeMeta {
  label: string;
  description: string;
  containerClass: string;
  icon: React.ComponentType<{ className?: string }>;
}

function getVerdictMeta(verdict: ShieldAuditVerdict): VerdictBadgeMeta {
  if (verdict.verdictCode === 'BLOCKED' || !verdict.isClean) {
    return {
      label: 'BLOCKED — Установка запрещена',
      description:
        'Обнаружены запрещённые сетевые сокеты или телеметрия. Air-Gapped Shield блокирует установку.',
      containerClass:
        'border-[var(--destructive)]/50 bg-[var(--destructive)]/10 text-[var(--destructive)]',
      icon: ShieldAlert,
    };
  }
  if (verdict.verdictCode === 'WARNING') {
    return {
      label: 'WARNING — Требуется проверка',
      description:
        'Пакет не содержит сетевых сокетов, но включает нативные модули или предупреждения.',
      containerClass: 'border-[var(--accent)]/50 bg-[var(--accent)]/10 text-[var(--accent)]',
      icon: AlertTriangle,
    };
  }
  return {
    label: 'CLEAN — Air-Gapped Shield Verified',
    description:
      'Сетевые вызовы и внешняя телеметрия не обнаружены. Пакет безопасен для оффлайн-IDE.',
    containerClass: 'border-[var(--primary)]/50 bg-[var(--primary)]/10 text-[var(--primary)]',
    icon: ShieldCheck,
  };
}

const AuditFindingsSection: React.FC<{ verdict: ShieldAuditVerdict }> = ({ verdict }) => (
  <div className="space-y-3 rounded-xl border border-[var(--border)] bg-[var(--card)] p-4 text-xs">
    <div className="flex items-center justify-between">
      <span className="flex items-center gap-2 text-[var(--muted-foreground)]">
        <Network className="h-3.5 w-3.5" />
        Сетевые сокеты / телеметрия
      </span>
      <span
        className={
          verdict.hasNetworkSockets
            ? 'font-semibold text-[var(--destructive)]'
            : 'font-medium text-[var(--primary)]'
        }
      >
        {verdict.hasNetworkSockets
          ? `Обнаружено (${verdict.detectedSocketPatterns.length})`
          : 'Не обнаружено'}
      </span>
    </div>

    {verdict.detectedSocketPatterns.length > 0 && (
      <ul className="space-y-1 rounded-lg border border-[var(--destructive)]/30 bg-[var(--destructive)]/5 p-2.5 font-[var(--font-mono)] text-[11px] text-[var(--destructive)]">
        {verdict.detectedSocketPatterns.map((pattern) => (
          <li key={pattern} className="truncate">
            • {pattern}
          </li>
        ))}
      </ul>
    )}

    <div className="flex items-center justify-between">
      <span className="flex items-center gap-2 text-[var(--muted-foreground)]">
        <FolderLock className="h-3.5 w-3.5" />
        Доступ за пределы песочницы ФС
      </span>
      <span
        className={
          verdict.requestsFilesystemOutsideSandbox
            ? 'font-semibold text-[var(--destructive)]'
            : 'font-medium text-[var(--primary)]'
        }
      >
        {verdict.requestsFilesystemOutsideSandbox ? 'Запрашивается' : 'Изолировано'}
      </span>
    </div>

    <div className="flex items-center justify-between">
      <span className="flex items-center gap-2 text-[var(--muted-foreground)]">
        <Cpu className="h-3.5 w-3.5" />
        Нативные бинарники (.dll / .node / .exe)
      </span>
      <span
        className={
          verdict.containsNativeBinaries
            ? 'font-semibold text-[var(--accent)]'
            : 'font-medium text-[var(--primary)]'
        }
      >
        {verdict.containsNativeBinaries
          ? `Найдено (${verdict.detectedBinaries.length})`
          : 'Отсутствуют'}
      </span>
    </div>

    {verdict.detectedBinaries.length > 0 && (
      <ul className="space-y-1 rounded-lg border border-[var(--accent)]/30 bg-[var(--accent)]/5 p-2.5 font-[var(--font-mono)] text-[11px] text-[var(--foreground)]">
        {verdict.detectedBinaries.map((bin) => (
          <li key={bin} className="truncate">
            • {bin}
          </li>
        ))}
      </ul>
    )}
  </div>
);

export const ShieldAuditReportCard: React.FC<ShieldAuditReportCardProps> = ({
  auditResult,
  isInstalling,
  onInstall,
  onCancel,
}) => {
  const [createCheckpoint, setCreateCheckpoint] = useState(true);
  const { metadata, verdict } = auditResult;
  const isBlocked = verdict.verdictCode === 'BLOCKED' || !verdict.isClean;
  const badge = getVerdictMeta(verdict);
  const VerdictIcon = badge.icon;

  return (
    <section
      aria-label="Отчёт аудита Air-Gapped Shield"
      className="flex h-full flex-col justify-between gap-4"
    >
      <div className="space-y-4 overflow-y-auto pr-1">
        <div className={`rounded-xl border p-4 ${badge.containerClass}`}>
          <div className="flex items-center gap-2.5">
            <VerdictIcon className="h-5 w-5 shrink-0" />
            <h3 className="text-sm font-semibold">{badge.label}</h3>
          </div>
          <p className="mt-1.5 text-xs text-[var(--foreground)]/90">{badge.description}</p>
        </div>

        <div className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h4 className="text-sm font-semibold text-[var(--foreground)]">
                {metadata.displayName}
              </h4>
              <p className="text-xs text-[var(--muted-foreground)]">
                {metadata.identifier} • v{metadata.version} • {metadata.author}
              </p>
            </div>
            <span className="inline-flex items-center gap-1 rounded bg-[var(--muted)] px-2 py-0.5 text-[10px] text-[var(--muted-foreground)]">
              <FileCode2 className="h-3 w-3" />
              {verdict.scannedFilesCount} файлов за {verdict.auditElapsedMs} мс
            </span>
          </div>
          {metadata.description && (
            <p className="mt-2 text-xs text-[var(--foreground)]/85">{metadata.description}</p>
          )}
          <div className="mt-3 rounded-lg bg-[var(--background)] px-3 py-2 text-[11px]">
            <span className="text-[var(--muted-foreground)]">SHA-256: </span>
            <code className="break-all font-[var(--font-mono)] text-[var(--foreground)]">
              {metadata.packageSha256}
            </code>
          </div>
        </div>

        <AuditFindingsSection verdict={verdict} />
      </div>

      <div className="space-y-3 border-t border-[var(--border)] pt-3">
        <label className="flex cursor-pointer items-center gap-2 text-xs text-[var(--foreground)]">
          <input
            type="checkbox"
            checked={createCheckpoint}
            disabled={isBlocked || isInstalling}
            onChange={(e) => setCreateCheckpoint(e.target.checked)}
            className="h-4 w-4 rounded border-[var(--border)] accent-[var(--primary)] focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
          />
          <span>Создать защитный снимок Sentinel (CP-Pre_Install)</span>
        </label>

        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            disabled={isInstalling}
            className="rounded-lg border border-[var(--border)] bg-[var(--card)] px-3.5 py-2 text-xs font-medium text-[var(--foreground)] hover:bg-[var(--muted)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] disabled:opacity-50"
          >
            Отмена
          </button>
          <button
            type="button"
            onClick={() => onInstall(createCheckpoint)}
            disabled={isBlocked || isInstalling}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--primary)] px-4 py-2 text-xs font-semibold text-[var(--primary-foreground)] hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] disabled:cursor-not-allowed disabled:opacity-45"
          >
            {isInstalling && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            <span>Установить</span>
          </button>
        </div>
      </div>
    </section>
  );
};
