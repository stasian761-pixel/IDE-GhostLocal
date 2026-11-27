import { Check, Copy, X } from 'lucide-react';
import type React from 'react';
import { useEffect, useState } from 'react';
import { useCustomizationsStore } from '../../stores/customizationsStore';
import { MarkdownViewer } from './MarkdownViewer';

export const CustomizationFileViewerModal: React.FC = () => {
  const activeFile = useCustomizationsStore((state) => state.activeFile);
  const closeFileViewer = useCustomizationsStore((state) => state.closeFileViewer);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && activeFile) {
        closeFileViewer();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeFile, closeFileViewer]);

  if (!activeFile) return null;

  const handleCopyPath = () => {
    navigator.clipboard.writeText(activeFile.path);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <dialog
      open
      aria-modal="true"
      aria-labelledby="customization-viewer-title"
      className="fixed inset-0 z-60 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4 w-full h-full border-none m-0"
    >
      <div className="w-full max-w-4xl max-h-[85vh] rounded-2xl border border-[#1E293B] bg-[#0E141C] text-[#E2E8F0] shadow-2xl flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        {/* Top Header Bar */}
        <div className="flex items-center justify-between border-b border-[#1E293B] bg-[#141B24] px-5 py-3">
          <div className="flex items-center gap-2 overflow-hidden">
            <h1
              id="customization-viewer-title"
              className="text-sm font-semibold text-[#E2E8F0] truncate font-mono"
            >
              {activeFile.title || activeFile.path}
            </h1>
          </div>
          <button
            type="button"
            onClick={closeFileViewer}
            aria-label="Закрыть просмотр файла"
            className="rounded-lg p-1 text-[#94A3B8] hover:bg-[#1E293B] hover:text-[#E2E8F0] transition-colors cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Secondary Path & Copy Bar (matches Screenshot 3) */}
        <div className="flex items-center gap-2 border-b border-[#1E293B]/60 bg-[#0E141C] px-5 py-2 text-xs text-[#94A3B8]">
          <span className="font-mono text-[11px] truncate select-all">{activeFile.path}</span>
          <button
            type="button"
            onClick={handleCopyPath}
            aria-label="Скопировать путь к файлу"
            title="Скопировать путь к файлу"
            className="flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] text-[#64748B] hover:text-[#5BF0B8] hover:bg-[#1E293B] transition-colors cursor-pointer shrink-0"
          >
            {copied ? (
              <>
                <Check className="h-3 w-3 text-[#5BF0B8]" />
                <span className="text-[#5BF0B8]">Скопировано</span>
              </>
            ) : (
              <>
                <Copy className="h-3 w-3" />
                <span>Копировать</span>
              </>
            )}
          </button>
        </div>

        {/* Scrollable Markdown Document Content */}
        <div className="flex-1 overflow-y-auto px-6 py-4 text-xs select-text">
          <MarkdownViewer content={activeFile.content} />
        </div>
      </div>
    </dialog>
  );
};
