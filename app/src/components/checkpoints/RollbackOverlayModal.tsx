import { Clock, History, RotateCcw, ShieldCheck, X } from 'lucide-react';
import type React from 'react';
import { useEffect } from 'react';
import { useCheckpointStore } from '../../stores/checkpointStore';

export interface RollbackOverlayModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const RollbackOverlayModal: React.FC<RollbackOverlayModalProps> = ({ isOpen, onClose }) => {
  const checkpoints = useCheckpointStore((state) => state.checkpoints) || [];
  const isLoading = useCheckpointStore((state) => state.isLoading);
  const isRollingBack = useCheckpointStore((state) => state.isRollingBack);
  const fetchCheckpoints = useCheckpointStore((state) => state.fetchCheckpoints);
  const triggerInstantRollback = useCheckpointStore((state) => state.triggerInstantRollback);

  useEffect(() => {
    if (isOpen) {
      fetchCheckpoints();
    }
  }, [isOpen, fetchCheckpoints]);

  if (!isOpen) {
    return null;
  }

  const handleRollback = async (checkpointId: string) => {
    const res = await triggerInstantRollback(checkpointId);
    if (res) {
      onClose();
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    }
  };

  const formatTrigger = (trigger: string) => {
    switch (trigger) {
      case 'ai_step':
        return '🤖 AI-генерация';
      case 'manual':
        return '👤 Ручной снимок';
      case 'rollback_safety':
        return '🛡️ Защитный снимок';
      case 'git_commit':
        return '🌿 Git коммит';
      case 'pre_build':
        return '⚙️ Перед сборкой';
      default:
        return trigger;
    }
  };

  return (
    <dialog
      open
      aria-modal="true"
      aria-labelledby="rollback-modal-title"
      onKeyDown={handleKeyDown}
      className="fixed inset-0 z-50 m-0 flex h-full w-full max-h-none max-w-none items-center justify-center bg-[#0E141C]/80 backdrop-blur-sm p-4 border-none animate-in fade-in duration-150"
    >
      <div className="relative flex flex-col w-full max-w-2xl max-h-[85vh] rounded-xl border border-[#2A374A] bg-[#141B24] p-6 shadow-2xl text-[#E2E8F0]">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#1E293B] pb-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#5BF0B8]/10 text-[#5BF0B8] border border-[#5BF0B8]/20">
              <History className="h-5 w-5" />
            </div>
            <div>
              <h2 id="rollback-modal-title" className="text-lg font-semibold text-[#F1F5F9]">
                История снимков и мгновенный откат
              </h2>
              <p className="text-xs text-[#94A3B8]">
                Атомарный откат через Win32 MoveFileExW (&lt;80 мс) с гарантией Safe Undo
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть окно отката"
            className="rounded-lg p-1.5 text-[#64748B] hover:bg-[#1E293B] hover:text-[#E2E8F0] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5BF0B8]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Checkpoint list */}
        <div className="flex-1 overflow-y-auto py-4 space-y-2.5">
          {isLoading && checkpoints.length === 0 ? (
            <div className="py-12 text-center text-sm text-[#64748B]">
              Загрузка чекпоинтов проекта...
            </div>
          ) : checkpoints.length === 0 ? (
            <div className="py-12 text-center text-sm text-[#64748B]">
              Снимки проекта пока не созданы.
            </div>
          ) : (
            checkpoints.map((cp) => {
              const isSafety = cp.triggerType === 'rollback_safety';
              return (
                <div
                  key={cp.id}
                  className={`flex items-center justify-between p-3.5 rounded-lg border transition-colors ${
                    isSafety
                      ? 'border-[#9B77F5]/30 bg-[#9B77F5]/5'
                      : 'border-[#1E293B] bg-[#0E141C] hover:border-[#2A374A]'
                  }`}
                >
                  <div className="flex flex-col gap-1 min-w-0 pr-3">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-medium text-[#F1F5F9] truncate">
                        {cp.message}
                      </span>
                      <span className="rounded bg-[#1E293B] px-2 py-0.5 text-[10px] text-[#94A3B8] shrink-0">
                        {formatTrigger(cp.triggerType)}
                      </span>
                    </div>
                    <div className="flex items-center gap-3 text-xs text-[#64748B]">
                      <span className="flex items-center gap-1 font-mono">
                        <Clock className="h-3 w-3" />
                        {new Date(cp.createdAt).toLocaleTimeString()}
                      </span>
                      <span>•</span>
                      <span>{cp.totalFiles} файл(ов)</span>
                      <span>•</span>
                      <span>{(cp.compressedSizeBytes / 1024).toFixed(1)} КБ Zstd</span>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleRollback(cp.id)}
                    disabled={isRollingBack}
                    className="inline-flex items-center gap-1.5 shrink-0 rounded-lg border border-[#5BF0B8]/40 bg-[#5BF0B8]/15 px-3 py-1.5 text-xs font-semibold text-[#5BF0B8] hover:bg-[#5BF0B8]/30 hover:border-[#5BF0B8] active:scale-[0.98] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5BF0B8] transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>Откатить</span>
                  </button>
                </div>
              );
            })
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-[#1E293B] pt-4 text-xs text-[#64748B]">
          <span className="flex items-center gap-1.5 text-[#5BF0B8]">
            <ShieldCheck className="h-4 w-4" />
            Safe Undo: снимок текущего состояния создается автоматически
          </span>
          <span className="font-mono bg-[#1E293B] px-2 py-1 rounded text-[#94A3B8]">
            Ctrl+Alt+Z
          </span>
        </div>
      </div>
    </dialog>
  );
};
