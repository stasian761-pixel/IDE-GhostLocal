import { CheckCircle2, Globe, KeyRound, Server, Sparkles, Trash2, X } from 'lucide-react';
import type React from 'react';
import { useEffect, useState } from 'react';
import type { GitRemoteItem } from '../../core/ipc/types';
import { useAppStore } from '../../stores/appStore';
import { useGitStore } from '../../stores/gitStore';
import { useWorkspaceStore } from '../../stores/workspaceStore';

const AddRemoteModalHeader: React.FC<{ onClose: () => void }> = ({ onClose }) => (
  <div className="flex items-center justify-between border-b border-[#222f3e] pb-3">
    <div className="flex items-center gap-2">
      <div className="p-1.5 rounded-lg bg-[#5bf0b8]/10 text-[#5bf0b8]">
        <Globe className="w-4 h-4" />
      </div>
      <div>
        <h3 className="font-semibold text-sm text-[#e2e8f0]">
          Настроить удаленный сервер (GitHub / Remote)
        </h3>
        <p className="text-[11px] text-[#94a3b8]">
          Подключение существующего репозитория GitHub или Git-сервера
        </p>
      </div>
    </div>
    <button
      type="button"
      onClick={onClose}
      aria-label="Закрыть"
      className="p-1 rounded text-[#94a3b8] hover:text-[#E2E8F0] hover:bg-[#1a2332] cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#5BF0B8]"
    >
      <X className="w-4 h-4" />
    </button>
  </div>
);

interface ConnectedRemoteCardProps {
  remote: GitRemoteItem;
  isLoading: boolean;
  onRemove: () => void;
}

const ConnectedRemoteCard: React.FC<ConnectedRemoteCardProps> = ({
  remote,
  isLoading,
  onRemove,
}) => (
  <div className="p-2.5 rounded-lg bg-[#0e141c] border border-[#5bf0b8]/30 flex items-center justify-between gap-2">
    <div className="min-w-0 flex-1">
      <div className="flex items-center gap-1.5">
        <CheckCircle2 className="w-3.5 h-3.5 text-[#5bf0b8] shrink-0" />
        <span className="font-mono font-semibold text-[#e2e8f0]">{remote.name}</span>
        <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-[#5bf0b8]/15 text-[#5bf0b8]">
          {remote.isGithub ? 'GitHub подключен' : 'Remote подключен'}
        </span>
      </div>
      <p className="text-[11px] text-[#94a3b8] font-mono truncate mt-1" title={remote.url}>
        {remote.url}
      </p>
    </div>
    <button
      type="button"
      disabled={isLoading}
      onClick={onRemove}
      aria-label={`Удалить remote ${remote.name}`}
      title="Отключить удаленный репозиторий"
      className="px-2 py-1 rounded bg-[#1a2332] hover:bg-[#4a1d24] text-[#94a3b8] hover:text-[#f87171] transition flex items-center gap-1 shrink-0 cursor-pointer disabled:opacity-50 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#f87171]"
    >
      <Trash2 className="w-3 h-3" />
      <span>Отключить</span>
    </button>
  </div>
);

const GcmSecurityBanner: React.FC = () => (
  <div className="p-2.5 rounded-lg bg-[#1a2332]/80 border border-[#222f3e] flex items-start gap-2 text-[11px] text-[#94a3b8] leading-relaxed">
    <KeyRound className="w-3.5 h-3.5 text-[#5bf0b8] shrink-0 mt-0.5" />
    <span>
      Авторизация в GitHub выполняется через системный Git Credential Manager в браузере Windows —
      IDE не запрашивает и не хранит ваши токены.
    </span>
  </div>
);

interface AddRemoteFormProps {
  remoteName: string;
  remoteUrl: string;
  isExisting: boolean;
  isLoading: boolean;
  validationError: string | null;
  storeError: string | null;
  onChangeName: (value: string) => void;
  onChangeUrl: (value: string) => void;
  onCancel: () => void;
  onSubmit: (e: React.FormEvent) => void;
}

const AddRemoteForm: React.FC<AddRemoteFormProps> = ({
  remoteName,
  remoteUrl,
  isExisting,
  isLoading,
  validationError,
  storeError,
  onChangeName,
  onChangeUrl,
  onCancel,
  onSubmit,
}) => (
  <form onSubmit={onSubmit} className="space-y-3">
    <div>
      <label htmlFor="remote-name" className="block text-[11px] font-medium text-[#94a3b8] mb-1">
        Имя remote (по умолчанию origin)
      </label>
      <div className="flex items-center gap-2">
        <Server className="w-3.5 h-3.5 text-[#64748b] shrink-0" />
        <input
          id="remote-name"
          type="text"
          value={remoteName}
          onChange={(e) => onChangeName(e.target.value)}
          placeholder="origin"
          className="w-full bg-[#0e141c] border border-[#222f3e] rounded px-2.5 py-1.5 text-xs text-[#e2e8f0] focus:outline-none focus:border-[#5bf0b8]"
        />
      </div>
    </div>
    <div>
      <label htmlFor="remote-url" className="block text-[11px] font-medium text-[#94a3b8] mb-1">
        URL репозитория GitHub / Git
      </label>
      <input
        id="remote-url"
        type="text"
        value={remoteUrl}
        onChange={(e) => onChangeUrl(e.target.value)}
        placeholder="https://github.com/user/project.git"
        className="w-full bg-[#0e141c] border border-[#222f3e] rounded px-2.5 py-1.5 text-xs text-[#e2e8f0] focus:outline-none focus:border-[#5bf0b8] font-mono"
      />
    </div>
    {validationError && <p className="text-[11px] text-[#f87171]">{validationError}</p>}
    {storeError && <p className="text-[11px] text-[#f87171]">{storeError}</p>}
    <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#222f3e]">
      <button
        type="button"
        onClick={onCancel}
        className="px-3 py-1.5 rounded-lg bg-[#1a2332] hover:bg-[#222f3e] text-[#e2e8f0] text-xs transition cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#5BF0B8]"
      >
        Отмена
      </button>
      <button
        type="submit"
        disabled={isLoading}
        className="px-3.5 py-1.5 rounded-lg bg-[#5bf0b8] hover:bg-[#48d39f] text-[#0e141c] font-semibold text-xs transition flex items-center gap-1.5 cursor-pointer disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5BF0B8]"
      >
        <Sparkles className="w-3.5 h-3.5" />
        <span>{isExisting ? 'Обновить URL' : 'Сохранить и продолжить'}</span>
      </button>
    </div>
  </form>
);

export const AddRemoteModal: React.FC = () => {
  const isAddRemoteModalOpen = useGitStore((s) => s.isAddRemoteModalOpen);
  const setAddRemoteModalOpen = useGitStore((s) => s.setAddRemoteModalOpen);
  const remotes = useGitStore((s) => s.remotes);
  const loadRemotes = useGitStore((s) => s.loadRemotes);
  const addRemote = useGitStore((s) => s.addRemote);
  const removeRemote = useGitStore((s) => s.removeRemote);
  const prepareRemoteSync = useGitStore((s) => s.prepareRemoteSync);
  const syncOperationType = useGitStore((s) => s.syncOperationType);
  const isLoading = useGitStore((s) => s.isLoading);
  const error = useGitStore((s) => s.error);

  const projectPath = useWorkspaceStore((s) => s.projectPath);
  const activeProjectPath = useAppStore((s) => s.activeProjectPath);
  const effectiveProjectPath = projectPath || activeProjectPath;

  const [remoteName, setRemoteName] = useState('origin');
  const [remoteUrl, setRemoteUrl] = useState('');
  const [hasEditedUrl, setHasEditedUrl] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);

  const targetName = remoteName.trim() || 'origin';
  const matchedRemote = remotes.find((r) => r.name === targetName) ?? null;

  const closeModal = () => {
    setHasEditedUrl(false);
    setValidationError(null);
    setAddRemoteModalOpen(false);
  };

  useEffect(() => {
    if (!isAddRemoteModalOpen) return;
    void loadRemotes(effectiveProjectPath);
  }, [isAddRemoteModalOpen, effectiveProjectPath, loadRemotes]);

  useEffect(() => {
    if (!isAddRemoteModalOpen || hasEditedUrl) return;
    setRemoteUrl(matchedRemote ? matchedRemote.url : '');
  }, [isAddRemoteModalOpen, matchedRemote, hasEditedUrl]);

  useEffect(() => {
    if (!isAddRemoteModalOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setHasEditedUrl(false);
        setValidationError(null);
        setAddRemoteModalOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isAddRemoteModalOpen, setAddRemoteModalOpen]);

  if (!isAddRemoteModalOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const url = remoteUrl.trim();
    if (!url) {
      setValidationError('Укажите URL удаленного репозитория');
      return;
    }
    setValidationError(null);
    const pendingOp = syncOperationType;
    const ok = await addRemote(targetName, url, effectiveProjectPath);
    if (ok && pendingOp) {
      void prepareRemoteSync(pendingOp, effectiveProjectPath);
    }
  };

  const handleRemove = async () => {
    if (!matchedRemote) return;
    const ok = await removeRemote(matchedRemote.name, effectiveProjectPath);
    if (ok) {
      setRemoteUrl('');
      setHasEditedUrl(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Настройка удаленного репозитория (Remote)"
      tabIndex={-1}
      onClick={(e) => {
        if (e.target === e.currentTarget) closeModal();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') closeModal();
      }}
      className="fixed inset-0 bg-[#0E141C]/80 backdrop-blur-xs flex items-center justify-center p-4 z-50 animate-in fade-in duration-150 select-none text-xs"
    >
      <div className="bg-[#141b24] border border-[#222f3e] rounded-xl max-w-md w-full p-5 shadow-2xl flex flex-col gap-3.5 text-[#e2e8f0]">
        <AddRemoteModalHeader onClose={closeModal} />
        {matchedRemote && (
          <ConnectedRemoteCard
            remote={matchedRemote}
            isLoading={isLoading}
            onRemove={handleRemove}
          />
        )}
        <GcmSecurityBanner />
        <AddRemoteForm
          remoteName={remoteName}
          remoteUrl={remoteUrl}
          isExisting={Boolean(matchedRemote)}
          isLoading={isLoading}
          validationError={validationError}
          storeError={error}
          onChangeName={(val) => {
            setRemoteName(val);
            setHasEditedUrl(false);
            setValidationError(null);
          }}
          onChangeUrl={(val) => {
            setRemoteUrl(val);
            setHasEditedUrl(true);
            setValidationError(null);
          }}
          onCancel={closeModal}
          onSubmit={handleSubmit}
        />
      </div>
    </div>
  );
};
