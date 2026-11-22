import { AlertTriangle, FileCode, History, RotateCcw, X } from 'lucide-react';
import type React from 'react';
import { useEffect } from 'react';
import { useCheckpointStore } from '../../stores/checkpointStore';
import { useTimelineStore } from '../../stores/timelineStore';
import { StorageRetentionBar } from './StorageRetentionBar';
import { TimelineSearchToolbar } from './TimelineSearchToolbar';
import { TimelineVirtualList } from './TimelineVirtualList';

export interface CheckpointHistoryModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const CheckpointHistoryModal: React.FC<CheckpointHistoryModalProps> = ({
  isOpen,
  onClose,
}) => {
  const checkpoints = useTimelineStore((state) => state.checkpoints);
  const selectedCheckpointId = useTimelineStore((state) => state.selectedCheckpointId);
  const isLoading = useTimelineStore((state) => state.isLoading);
  const hasMore = useTimelineStore((state) => state.hasMore);
  const error = useTimelineStore((state) => state.error);
  const clearError = useTimelineStore((state) => state.clearError);
  const fetchPage = useTimelineStore((state) => state.fetchPage);
  const selectCheckpoint = useTimelineStore((state) => state.selectCheckpoint);
  const togglePin = useTimelineStore((state) => state.togglePin);
  const deleteCheckpoint = useTimelineStore((state) => state.deleteCheckpoint);
  const refreshStats = useTimelineStore((state) => state.refreshStats);

  const triggerInstantRollback = useCheckpointStore((state) => state.triggerInstantRollback);
  const loadCheckpointDetails = useCheckpointStore((state) => state.loadCheckpointDetails);
  const activeCheckpoint = useCheckpointStore((state) => state.activeCheckpoint);

  useEffect(() => {
    if (isOpen) {
      fetchPage(true);
      refreshStats();
    }
  }, [isOpen, fetchPage, refreshStats]);

  useEffect(() => {
    if (selectedCheckpointId) {
      loadCheckpointDetails(selectedCheckpointId);
    }
  }, [selectedCheckpointId, loadCheckpointDetails]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) {
    return null;
  }

  const handleRollback = async (id: string) => {
    onClose();
    await triggerInstantRollback(id);
  };

  const handleDelete = async (id: string) => {
    await deleteCheckpoint(id);
  };

  return (
    <dialog
      open
      aria-modal="true"
      aria-labelledby="checkpoint-history-title"
      className="fixed inset-0 z-50 flex h-full w-full items-center justify-center bg-black/60 backdrop-blur-sm p-4 m-0 border-0"
    >
      <div className="flex h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-slate-700 bg-[#0e141c] shadow-2xl text-slate-200">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800 bg-[#141b24] px-4 py-3">
          <div className="flex items-center gap-2">
            <History className="h-5 w-5 text-[#5BF0B8]" />
            <h2 id="checkpoint-history-title" className="text-sm font-semibold text-slate-100">
              Хронологический таймлайн чекпоинтов
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть окно истории"
            className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-200 transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Search & Filter Toolbar */}
        <TimelineSearchToolbar />

        {/* Global Error Banner */}
        {error && (
          <div className="flex items-center justify-between border-b border-rose-500/30 bg-rose-500/10 px-4 py-2 text-xs text-rose-300">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0 text-rose-400" />
              <span>{error}</span>
            </div>
            <button
              type="button"
              onClick={clearError}
              className="rounded p-0.5 text-rose-400 hover:bg-rose-500/20 hover:text-rose-200 transition-colors"
              aria-label="Закрыть уведомление об ошибке"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* Content Area */}
        <div className="flex flex-1 min-h-0 overflow-hidden">
          {/* Main List */}
          <div className="flex flex-1 flex-col min-w-0 border-r border-slate-800">
            <TimelineVirtualList
              checkpoints={checkpoints}
              selectedCheckpointId={selectedCheckpointId}
              isLoading={isLoading}
              hasMore={hasMore}
              error={error}
              onSelect={selectCheckpoint}
              onTogglePin={togglePin}
              onRollback={handleRollback}
              onDelete={handleDelete}
              onLoadMore={() => fetchPage(false)}
              onRetry={() => fetchPage(true)}
            />
          </div>

          {/* Details Pane (when item is selected) */}
          {selectedCheckpointId && (
            <div className="w-80 flex flex-col bg-[#111924] p-3 overflow-y-auto">
              <div className="flex items-center justify-between pb-2 border-b border-slate-800">
                <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Детали снимка
                </span>
                <button
                  type="button"
                  onClick={() => selectCheckpoint(null)}
                  className="text-slate-500 hover:text-slate-300"
                  aria-label="Закрыть панель деталей"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>

              {activeCheckpoint ? (
                <div className="flex flex-col gap-3 pt-3 text-xs">
                  <div>
                    <span className="text-slate-400">Сообщение:</span>
                    <p className="font-medium text-slate-200 mt-0.5">{activeCheckpoint.message}</p>
                  </div>

                  <div>
                    <span className="text-slate-400">Триггер:</span>
                    <p className="font-mono text-[#5BF0B8] mt-0.5">
                      {activeCheckpoint.triggerType}
                    </p>
                  </div>

                  <div>
                    <span className="text-slate-400">Изменено файлов:</span>
                    <p className="font-medium text-slate-200 mt-0.5">
                      {activeCheckpoint.totalFiles}
                    </p>
                  </div>

                  <div className="flex-1 flex flex-col gap-1.5 min-h-0">
                    <span className="text-slate-400">Список файлов:</span>
                    <div className="max-h-48 overflow-y-auto rounded border border-slate-800 bg-[#0e141c] p-2 space-y-1 font-mono text-[11px]">
                      {activeCheckpoint.files.map((f) => (
                        <div
                          key={f.id}
                          className="flex items-center gap-1.5 truncate text-slate-300"
                        >
                          <FileCode className="h-3 w-3 text-slate-400 shrink-0" />
                          <span className="truncate" title={f.filePath}>
                            {f.filePath}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleRollback(selectedCheckpointId)}
                    className="mt-2 inline-flex items-center justify-center gap-2 rounded-lg bg-[#5BF0B8] px-3 py-2 text-xs font-medium text-[#0e141c] transition-colors hover:bg-[#4ae0a8]"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Откатить проект к этому состоянию
                  </button>
                </div>
              ) : (
                <div className="flex flex-1 items-center justify-center text-xs text-slate-500">
                  Загрузка сведений...
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer Retention Bar */}
        <StorageRetentionBar />
      </div>
    </dialog>
  );
};
