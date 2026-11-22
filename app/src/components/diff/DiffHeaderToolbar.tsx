import { Check, Columns, FileCode, ListFilter, Rows, Sparkles, X } from 'lucide-react';
import type React from 'react';
import { useDiffViewerStore } from '../../stores/diffViewerStore';

export const DiffHeaderToolbar: React.FC = () => {
  const files = useDiffViewerStore((state) => state.files);
  const activeFileIndex = useDiffViewerStore((state) => state.activeFileIndex);
  const renderSideBySide = useDiffViewerStore((state) => state.renderSideBySide);
  const isLoading = useDiffViewerStore((state) => state.isLoading);
  const promptSummary = useDiffViewerStore((state) => state.promptSummary);

  const setActiveFileIndex = useDiffViewerStore((state) => state.setActiveFileIndex);
  const toggleRenderSideBySide = useDiffViewerStore((state) => state.toggleRenderSideBySide);
  const applyCurrentFile = useDiffViewerStore((state) => state.applyCurrentFile);
  const applyAllFiles = useDiffViewerStore((state) => state.applyAllFiles);
  const closeDiff = useDiffViewerStore((state) => state.closeDiff);

  const currentFile = files[activeFileIndex];
  if (!currentFile) return null;

  const totalHunks = currentFile.calculation?.hunks.length ?? 0;
  const acceptedCount = currentFile.acceptedHunkIds.length;
  const isPartiallyAccepted = totalHunks > 0 && acceptedCount > 0 && acceptedCount < totalHunks;

  const additions = currentFile.calculation?.totalAdditions ?? 0;
  const deletions = currentFile.calculation?.totalDeletions ?? 0;

  return (
    <header
      aria-label="Панель управления инспектором различий"
      className="flex h-11 w-full items-center justify-between border-b border-[#1E293B] bg-[#141B24] px-3 select-none text-xs"
    >
      {/* Left side: File tabs or active file info */}
      <div className="flex items-center gap-2 overflow-x-auto py-1">
        <div className="flex items-center gap-1.5 px-2 py-1 rounded bg-[#0E141C] border border-[#1E293B] text-[#5BF0B8] font-mono text-[11px]">
          <FileCode className="h-3.5 w-3.5" />
          <span className="font-semibold">{currentFile.fileName}</span>
        </div>

        {/* Multi-file selector if more than 1 file */}
        {files.length > 1 && (
          <div
            className="flex items-center gap-1 ml-1"
            role="tablist"
            aria-label="Файлы в сессии сравнения"
          >
            {files.map((file, idx) => (
              <button
                key={file.filePath}
                type="button"
                role="tab"
                aria-selected={idx === activeFileIndex}
                onClick={() => setActiveFileIndex(idx)}
                className={`px-2 py-1 rounded text-[11px] transition-colors ${
                  idx === activeFileIndex
                    ? 'bg-[#1E293B] text-[#E2E8F0] font-medium'
                    : 'text-[#94A3B8] hover:bg-[#1E293B]/60 hover:text-[#CBD5E1]'
                }`}
              >
                [{idx + 1}/{files.length}] {file.fileName}
              </button>
            ))}
          </div>
        )}

        {/* Diff Stats Badge */}
        <div className="flex items-center gap-1.5 ml-2 font-mono text-[11px]">
          <span
            className="flex items-center gap-0.5 rounded px-1.5 py-0.5 bg-[#123B2E] text-[#5BF0B8] font-medium"
            title="Добавлено строк"
          >
            +{additions}
          </span>
          <span
            className="flex items-center gap-0.5 rounded px-1.5 py-0.5 bg-[#4A1D24] text-[#F87171] font-medium"
            title="Удалено строк"
          >
            -{deletions}
          </span>
          {totalHunks > 0 && (
            <span
              className="rounded px-1.5 py-0.5 bg-[#1E293B] text-[#94A3B8]"
              title="Принято чанков"
            >
              {acceptedCount}/{totalHunks} чанков
            </span>
          )}
        </div>

        {promptSummary && (
          <div
            className="hidden md:flex items-center gap-1 text-[11px] text-[#94A3B8] max-w-xs truncate ml-2"
            title={promptSummary}
          >
            <Sparkles className="h-3 w-3 text-[#9B77F5] shrink-0" />
            <span className="truncate">{promptSummary}</span>
          </div>
        )}
      </div>

      {/* Right side: View modes & Action buttons */}
      <div className="flex items-center gap-2 shrink-0">
        {/* Toggle Side-by-Side vs Inline */}
        <button
          type="button"
          onClick={toggleRenderSideBySide}
          aria-label={
            renderSideBySide ? 'Переключить в режим Inline' : 'Переключить в режим Side-by-Side'
          }
          title={
            renderSideBySide ? 'Режим: Две панели (Side-by-Side)' : 'Режим: Одна колонка (Inline)'
          }
          className="flex h-7 items-center gap-1.5 rounded border border-[#1E293B] bg-[#0E141C] px-2 text-[11px] text-[#94A3B8] hover:border-[#334155] hover:text-[#E2E8F0] transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#5BF0B8]"
        >
          {renderSideBySide ? (
            <>
              <Columns className="h-3.5 w-3.5 text-[#5BF0B8]" />
              <span className="hidden sm:inline">2 панели</span>
            </>
          ) : (
            <>
              <Rows className="h-3.5 w-3.5 text-[#9B77F5]" />
              <span className="hidden sm:inline">Inline</span>
            </>
          )}
        </button>

        {/* Apply Selected Hunks (visible if partially cherry-picked) */}
        {isPartiallyAccepted && (
          <button
            type="button"
            disabled={isLoading}
            onClick={() => applyCurrentFile()}
            aria-label="Принять только выбранные чанки"
            className="flex h-7 items-center gap-1.5 rounded border border-[#5BF0B8]/40 bg-[#123B2E] px-2.5 text-[11px] font-medium text-[#5BF0B8] hover:bg-[#154637] transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#5BF0B8]"
          >
            <ListFilter className="h-3.5 w-3.5" />
            <span>Принять выбранное ({acceptedCount})</span>
          </button>
        )}

        {/* Apply All Files button if multiple files */}
        {files.length > 1 && (
          <button
            type="button"
            disabled={isLoading}
            onClick={() => applyAllFiles()}
            aria-label="Принять все изменения во всех файлах"
            className="flex h-7 items-center gap-1.5 rounded border border-[#1E293B] bg-[#1E293B] px-2.5 text-[11px] font-medium text-[#E2E8F0] hover:bg-[#283548] transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#5BF0B8]"
          >
            <span>Принять все ({files.length} файлов)</span>
          </button>
        )}

        {/* Primary Accept Button (Ctrl+Enter) */}
        <button
          type="button"
          disabled={isLoading}
          onClick={() => applyCurrentFile()}
          aria-label="Принять диффы файла (Ctrl+Enter)"
          className="flex h-7 items-center gap-1.5 rounded bg-[#5BF0B8] px-3 text-[11px] font-semibold text-[#0E141C] hover:bg-[#6EF3C2] transition-colors shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5BF0B8]"
        >
          <Check className="h-3.5 w-3.5 stroke-[2.5]" />
          <span>Принять</span>
          <kbd className="hidden sm:inline rounded bg-[#0E141C]/20 px-1 py-0.2 font-mono text-[9px]">
            Ctrl+↵
          </kbd>
        </button>

        {/* Reject / Close Button (Esc) */}
        <button
          type="button"
          disabled={isLoading}
          onClick={closeDiff}
          aria-label="Отклонить изменения и закрыть инспектор (Esc)"
          className="flex h-7 items-center gap-1 rounded border border-[#1E293B] bg-[#0E141C] px-2 text-[11px] text-[#94A3B8] hover:bg-[#4A1D24]/40 hover:text-[#F87171] hover:border-[#F87171]/40 transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#F87171]"
        >
          <X className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Отклонить</span>
          <kbd className="hidden sm:inline rounded bg-[#141B24] px-1 py-0.2 font-mono text-[9px] text-[#64748B]">
            Esc
          </kbd>
        </button>
      </div>
    </header>
  );
};
