import { Code2, FileCode, Folder, X } from 'lucide-react';
import type React from 'react';
import type { ContextAttachment } from '../../stores/chatStore';

export interface ContextPillsBarProps {
  attachments: ContextAttachment[];
  onRemove: (id: string) => void;
  onClearAll?: () => void;
}

export const ContextPillsBar: React.FC<ContextPillsBarProps> = ({
  attachments,
  onRemove,
  onClearAll,
}) => {
  if (attachments.length === 0) return null;

  return (
    <div aria-label="Прикрепленный контекст задачи" className="flex flex-wrap items-center gap-1.5">
      {attachments.map((attachment) => {
        if (attachment.type === 'image') {
          return (
            <div
              key={attachment.id}
              title={attachment.name}
              className="group relative h-14 w-14 shrink-0 overflow-hidden rounded-lg border border-[#334155] bg-[#0E141C] shadow-sm"
            >
              {attachment.previewDataUrl ? (
                <img
                  src={attachment.previewDataUrl}
                  alt={attachment.name}
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center text-[10px] font-mono text-[#94A3B8] px-1 text-center">
                  IMG
                </div>
              )}
              <button
                type="button"
                onClick={() => onRemove(attachment.id)}
                aria-label={`Удалить ${attachment.name}`}
                className="absolute right-0.5 top-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-[#0E141C]/85 text-[#E2E8F0] hover:bg-rose-500 hover:text-white transition-colors cursor-pointer"
              >
                <X className="h-2.5 w-2.5" />
              </button>
            </div>
          );
        }

        const isFolder = attachment.type === 'folder';
        const isSnippet = attachment.type === 'code_snippet';

        let chipClasses = 'bg-[#38BDF8]/10 text-[#38BDF8] border-[#38BDF8]/30';
        let Icon = FileCode;

        if (isFolder) {
          chipClasses = 'bg-[#5BF0B8]/10 text-[#5BF0B8] border-[#5BF0B8]/30';
          Icon = Folder;
        } else if (isSnippet) {
          chipClasses = 'bg-[#F6AD55]/10 text-[#F6AD55] border-[#F6AD55]/30';
          Icon = Code2;
        }

        const label =
          isSnippet && attachment.lineRange
            ? `${attachment.name}#L${attachment.lineRange.start}-L${attachment.lineRange.end}`
            : isFolder
              ? `@folder/${attachment.name}`
              : `@file/${attachment.name}`;

        return (
          <span
            key={attachment.id}
            title={attachment.path}
            className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 font-mono text-[11px] shadow-sm transition-all ${chipClasses}`}
          >
            <Icon className="h-3 w-3 shrink-0" />
            <span className="truncate max-w-[160px]">{label}</span>
            <button
              type="button"
              onClick={() => onRemove(attachment.id)}
              aria-label={`Удалить ${attachment.name}`}
              className="ml-0.5 rounded p-0.5 opacity-70 hover:opacity-100 hover:text-rose-400 transition-opacity cursor-pointer"
            >
              <X className="h-2.5 w-2.5" />
            </button>
          </span>
        );
      })}

      {attachments.length > 2 && onClearAll && (
        <button
          type="button"
          onClick={onClearAll}
          className="text-[10px] text-[#94A3B8] hover:text-[#E2E8F0] underline ml-1 cursor-pointer"
        >
          Очистить все
        </button>
      )}
    </div>
  );
};
