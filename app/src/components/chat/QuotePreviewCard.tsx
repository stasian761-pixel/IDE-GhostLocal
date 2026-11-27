import { X } from 'lucide-react';
import type React from 'react';
import { useState } from 'react';
import type { QuoteReference } from '../../stores/chatStore';

export interface QuotePreviewCardProps {
  quote: QuoteReference | string | null;
  onClear: () => void;
  className?: string;
  testId?: string;
}

export const QuotePreviewCard: React.FC<QuotePreviewCardProps> = ({
  quote,
  onClear,
  className = '',
  testId = 'quote-preview-card',
}) => {
  const [isHovered, setIsHovered] = useState(false);

  if (!quote) return null;

  const snippet = typeof quote === 'string' ? quote.trim() : quote.snippetText.trim();
  const authorRole = typeof quote === 'string' ? undefined : quote.authorRole;

  return (
    <div
      data-testid={testId}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      className={`relative inline-flex items-center gap-1.5 rounded-full border border-[#334155]/70 bg-[#1A2332] px-2.5 py-0.5 text-xs text-[#E2E8F0] shadow-sm select-none transition-all hover:border-[#5BF0B8]/60 ${className}`}
    >
      <span className="font-serif text-[#5BF0B8] font-bold text-sm leading-none select-none">
        “
      </span>
      <span title={snippet} className="truncate font-mono text-[11px] text-[#CBD5E1] max-w-[150px]">
        {snippet}
      </span>

      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onClear();
        }}
        aria-label="Сбросить цитату (Удалить цитату)"
        title="Сбросить цитату"
        className="ml-0.5 rounded-full p-0.5 text-[#94A3B8] hover:bg-white/10 hover:text-[#F87171] transition-colors cursor-pointer shrink-0"
      >
        <X className="h-3 w-3" />
      </button>

      {/* Floating Popover on Hover (Screenshot 4 Reference) */}
      {isHovered && (
        <div
          role="tooltip"
          aria-label="Полный контекст цитаты"
          className="absolute bottom-full left-0 mb-2 w-80 max-h-60 overflow-y-auto rounded-xl border border-[#334155] bg-[#141B24] p-3 text-xs text-[#E2E8F0] shadow-2xl z-50 animate-in fade-in zoom-in-95 duration-150 backdrop-blur-md cursor-default pointer-events-auto"
        >
          <div className="flex items-center justify-between text-[10px] font-semibold text-[#5BF0B8] uppercase tracking-wider mb-1.5 pb-1 border-b border-[#1E293B]">
            <span className="flex items-center gap-1 font-serif text-sm">
              “ <span className="font-sans font-semibold text-[10px]">Контекст цитаты</span>
            </span>
            {authorRole && (
              <span className="text-[10px] text-[#94A3B8] font-mono">@{authorRole}</span>
            )}
          </div>
          <div className="whitespace-pre-wrap font-mono text-[11px] leading-relaxed text-[#CBD5E1]">
            {snippet}
          </div>
        </div>
      )}
    </div>
  );
};
