import {
  ArrowDownToLine,
  ArrowUpFromLine,
  CloudUpload,
  GitBranch,
  Globe,
  Link2,
  Radio,
  ShieldCheck,
  X,
} from 'lucide-react';
import type React from 'react';
import { useEffect } from 'react';
import type { RemoteSyncConfirmation, RemoteSyncOperation } from '../../core/ipc/types';
import { useAppStore } from '../../stores/appStore';
import { useGitStore } from '../../stores/gitStore';
import { useWorkspaceStore } from '../../stores/workspaceStore';

function getSyncOperationMeta(op: RemoteSyncOperation | null): {
  title: string;
  isPushMode: boolean;
} {
  switch (op) {
    case 'push':
      return { title: 'Push (Отправка коммитов)', isPushMode: true };
    case 'push_all':
      return { title: 'Push All (Все ветки)', isPushMode: true };
    case 'pull':
      return { title: 'Pull (Получение изменений)', isPushMode: false };
    default:
      return { title: 'Fetch (Проверка обновлений)', isPushMode: false };
  }
}

interface SyncConsentHeaderProps {
  opTitle: string;
  isSyncing: boolean;
  onCancel: () => void;
}

const SyncConsentHeader: React.FC<SyncConsentHeaderProps> = ({ opTitle, isSyncing, onCancel }) => (
  <div className="flex items-start justify-between border-b border-[#222F3E] pb-3">
    <div className="flex items-center gap-3">
      <div className="p-2 rounded bg-[#5bf0b8]/15 text-[#5bf0b8]">
        <ShieldCheck className="w-5 h-5" />
      </div>
      <div>
        <div className="flex items-center gap-2 flex-wrap">
          <h2 className="text-sm font-semibold text-[#E2E8F0]">Шлюз сетевой синхронизации Git</h2>
          <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-[#5bf0b8]/20 text-[#5bf0b8] border border-[#5bf0b8]/30">
            {opTitle}
          </span>
        </div>
        <p className="text-[#94A3B8] text-[11px] mt-0.5">
          Режим 100% Offline-First. Разрешить однократное сетевое соединение?
        </p>
      </div>
    </div>
    <button
      type="button"
      onClick={onCancel}
      disabled={isSyncing}
      aria-label="Отменить сетевую синхронизацию"
      className="p-1 rounded text-[#94A3B8] hover:text-[#E2E8F0] hover:bg-[#1A2332] transition disabled:opacity-50 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#5bf0b8]"
    >
      <X className="w-4 h-4" />
    </button>
  </div>
);

interface PushScopeSelectorProps {
  currentOp: RemoteSyncOperation | null;
  disabled: boolean;
  onSelectOp: (op: 'push' | 'push_all') => void;
}

const PushScopeSelector: React.FC<PushScopeSelectorProps> = ({
  currentOp,
  disabled,
  onSelectOp,
}) => (
  <div
    role="group"
    aria-label="Режим отправки веток"
    className="grid grid-cols-2 gap-1.5 p-1 rounded-lg bg-[#0E141C] border border-[#222F3E]"
  >
    <button
      type="button"
      disabled={disabled}
      onClick={() => onSelectOp('push')}
      className={`py-1.5 px-2.5 rounded text-[11px] font-medium transition flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#5bf0b8] ${
        currentOp === 'push'
          ? 'bg-[#5bf0b8]/20 text-[#5bf0b8] border border-[#5bf0b8]/40 font-semibold'
          : 'text-[#94A3B8] hover:text-[#E2E8F0] hover:bg-[#1A2332]'
      }`}
    >
      <ArrowUpFromLine className="w-3.5 h-3.5" />
      <span>Текущая ветка (-u)</span>
    </button>
    <button
      type="button"
      disabled={disabled}
      onClick={() => onSelectOp('push_all')}
      className={`py-1.5 px-2.5 rounded text-[11px] font-medium transition flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#5bf0b8] ${
        currentOp === 'push_all'
          ? 'bg-[#5bf0b8]/20 text-[#5bf0b8] border border-[#5bf0b8]/40 font-semibold'
          : 'text-[#94A3B8] hover:text-[#E2E8F0] hover:bg-[#1A2332]'
      }`}
    >
      <CloudUpload className="w-3.5 h-3.5" />
      <span>Все локальные ветки</span>
    </button>
  </div>
);

const PushBranchesList: React.FC<{ branches: string[] }> = ({ branches }) => (
  <div className="flex flex-col gap-1 text-[11px]">
    <span className="text-[#64748B]">Отправляемые ветки ({branches.length}):</span>
    <div className="flex flex-wrap gap-1">
      {branches.map((branchName) => (
        <span
          key={branchName}
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#141B24] border border-[#222F3E] text-[#5bf0b8] font-mono text-[10px]"
        >
          <GitBranch className="w-2.5 h-2.5" />
          {branchName}
        </span>
      ))}
    </div>
  </div>
);

interface SyncDetailsCardProps {
  confirmation: RemoteSyncConfirmation;
  operation: RemoteSyncOperation | null;
  isPushMode: boolean;
}

const SyncPushMetrics: React.FC<{
  setsUpstream?: boolean;
  outgoingCommitsCount: number;
  payloadBytesEstimate: number;
  isPushMode: boolean;
}> = ({ setsUpstream, outgoingCommitsCount, payloadBytesEstimate, isPushMode }) => (
  <>
    {isPushMode && setsUpstream && (
      <div className="flex items-center justify-between text-[11px]">
        <span className="text-[#64748B]">Отслеживание ветки:</span>
        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#9B77F5]/15 text-[#9B77F5] text-[10px] font-semibold">
          <Link2 className="w-3 h-3" />
          Привязка upstream (-u)
        </span>
      </div>
    )}
    {isPushMode && (
      <div className="flex items-center justify-between text-[11px]">
        <span className="text-[#64748B]">Исходящих коммитов:</span>
        <span className="text-[#E2E8F0] font-mono">{outgoingCommitsCount}</span>
      </div>
    )}
    <div className="flex items-center justify-between text-[11px]">
      <span className="text-[#64748B]">Оценка объема трафика:</span>
      <span className="text-[#E2E8F0] font-mono">~{payloadBytesEstimate} байт</span>
    </div>
  </>
);

const SyncDetailsCard: React.FC<SyncDetailsCardProps> = ({
  confirmation,
  operation,
  isPushMode,
}) => {
  const isGithub = Boolean(
    confirmation.isGithub || confirmation.remoteUrl.toLowerCase().includes('github.com'),
  );
  const branches = confirmation.branchesToPush ?? [];

  return (
    <div className="p-3 rounded bg-[#0E141C] border border-[#222F3E] space-y-2">
      <div className="flex items-center justify-between text-[11px]">
        <span className="text-[#64748B] flex items-center gap-1.5">
          <Globe className="w-3.5 h-3.5 text-[#5bf0b8]" />
          Удаленный сервер:
        </span>
        <span className="flex items-center gap-1.5">
          {isGithub && (
            <span className="px-1.5 py-0.5 rounded bg-[#5bf0b8]/15 text-[#5bf0b8] text-[10px] font-semibold">
              GitHub
            </span>
          )}
          <span className="text-[#E2E8F0] font-mono font-semibold">{confirmation.remoteName}</span>
        </span>
      </div>
      <div className="flex items-center justify-between text-[11px]">
        <span className="text-[#64748B]">URL адрес:</span>
        <span
          className="text-[#94A3B8] font-mono text-[10px] max-w-[280px] truncate"
          title={confirmation.remoteUrl}
        >
          {confirmation.remoteUrl}
        </span>
      </div>
      {operation === 'push_all' && branches.length > 0 ? (
        <PushBranchesList branches={branches} />
      ) : (
        <div className="flex items-center justify-between text-[11px]">
          <span className="text-[#64748B]">Целевая ветка:</span>
          <span className="text-[#5bf0b8] font-mono">{confirmation.targetBranch}</span>
        </div>
      )}
      <SyncPushMetrics
        setsUpstream={confirmation.setsUpstream}
        outgoingCommitsCount={confirmation.outgoingCommitsCount}
        payloadBytesEstimate={confirmation.payloadBytesEstimate}
        isPushMode={isPushMode}
      />
    </div>
  );
};

interface SyncConsentFooterProps {
  isPushMode: boolean;
  isSyncing: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

const SyncConsentFooter: React.FC<SyncConsentFooterProps> = ({
  isPushMode,
  isSyncing,
  onCancel,
  onConfirm,
}) => {
  const OpIcon = isPushMode ? ArrowUpFromLine : ArrowDownToLine;
  return (
    <>
      <div className="p-2.5 rounded bg-[#5bf0b8]/10 border border-[#5bf0b8]/20 flex items-center gap-2 text-[11px] text-[#5bf0b8]">
        <Radio className="w-4 h-4 shrink-0 animate-pulse" />
        <span>
          Сетевой сокет будет закрыт немедленно (≤ 500 мс) после завершения передачи. Внешняя
          телеметрия полностью отключена.
        </span>
      </div>
      <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#222F3E]">
        <button
          type="button"
          onClick={onCancel}
          disabled={isSyncing}
          aria-label="Отменить операцию"
          className="px-3 py-1.5 rounded bg-[#1A2332] hover:bg-[#222F3E] text-[#94A3B8] hover:text-[#E2E8F0] transition disabled:opacity-50 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#5bf0b8]"
        >
          Отмена (0 байт)
        </button>
        <button
          type="button"
          onClick={onConfirm}
          disabled={isSyncing}
          aria-label="Подтвердить и разрешить однократную синхронизацию"
          className="px-4 py-1.5 rounded bg-[#5bf0b8] hover:bg-[#48d39f] text-[#0E141C] font-semibold transition flex items-center gap-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5bf0b8] disabled:opacity-50"
        >
          <OpIcon className="w-3.5 h-3.5" />
          <span>{isSyncing ? 'Синхронизация...' : 'Разрешить подключение'}</span>
        </button>
      </div>
    </>
  );
};

export const RemoteSyncConsentModal: React.FC = () => {
  const projectPath = useWorkspaceStore((state) => state.projectPath);
  const activeProjectPath = useAppStore((state) => state.activeProjectPath);
  const effectiveProjectPath = projectPath || activeProjectPath;

  const isSyncConfirmModalOpen = useGitStore((s) => s.isSyncConfirmModalOpen);
  const pendingSyncConfirmation = useGitStore((s) => s.pendingSyncConfirmation);
  const syncOperationType = useGitStore((s) => s.syncOperationType);
  const isSyncing = useGitStore((s) => s.isSyncing);
  const isLoading = useGitStore((s) => s.isLoading);
  const prepareRemoteSync = useGitStore((s) => s.prepareRemoteSync);
  const confirmAndExecuteSync = useGitStore((s) => s.confirmAndExecuteSync);
  const cancelRemoteSync = useGitStore((s) => s.cancelRemoteSync);

  useEffect(() => {
    if (!isSyncConfirmModalOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSyncing) {
        e.preventDefault();
        cancelRemoteSync();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isSyncConfirmModalOpen, isSyncing, cancelRemoteSync]);

  if (!isSyncConfirmModalOpen || !pendingSyncConfirmation) {
    return null;
  }

  const { title: opTitle, isPushMode } = getSyncOperationMeta(syncOperationType);

  return (
    <div
      className="fixed inset-0 z-50 bg-[#0E141C]/80 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={() => {
        if (!isSyncing) cancelRemoteSync();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && !isSyncing) cancelRemoteSync();
      }}
      role="presentation"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Подтверждение сетевой синхронизации Git"
        tabIndex={-1}
        className="bg-[#141B24] border border-[#5bf0b8]/40 rounded-lg max-w-lg w-full p-5 shadow-2xl flex flex-col gap-4 text-xs select-none"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.stopPropagation()}
      >
        <SyncConsentHeader opTitle={opTitle} isSyncing={isSyncing} onCancel={cancelRemoteSync} />
        {isPushMode && (
          <PushScopeSelector
            currentOp={syncOperationType}
            disabled={isSyncing || isLoading}
            onSelectOp={(op) => {
              if (op !== syncOperationType) {
                void prepareRemoteSync(op, effectiveProjectPath);
              }
            }}
          />
        )}
        <SyncDetailsCard
          confirmation={pendingSyncConfirmation}
          operation={syncOperationType}
          isPushMode={isPushMode}
        />
        <SyncConsentFooter
          isPushMode={isPushMode}
          isSyncing={isSyncing}
          onCancel={cancelRemoteSync}
          onConfirm={() => void confirmAndExecuteSync(effectiveProjectPath)}
        />
      </div>
    </div>
  );
};
