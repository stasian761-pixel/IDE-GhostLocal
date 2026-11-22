import { Bot, Code2, Quote, User, X } from 'lucide-react';
import type React from 'react';
import type { QuoteReference } from '../../stores/chatStore';

export interface QuotePreviewCardProps {
  quote: QuoteReference | null;
  onClear: () => void;
}

export const QuotePreviewCard: React.FC<QuotePreviewCardProps> = ({ quote, onClear }) => {
  if (!quote) return null;

  const renderAuthorBadge = () => {
    switch (quote.authorRole) {
      case 'user':
        return (
          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#5BF0B8]">
            <User className="h-3 w-3" />
            Вы
          </span>
        );
      case 'coder':
        return (
          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#F6AD55]">
            <Code2 className="h-3 w-3" />💻 Кодер
          </span>
        );
      case 'reviewer':
        return (
          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#38BDF8]">
            <Bot className="h-3 w-3" />🔍 Ревьюер
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#94A3B8]">
            <Bot className="h-3 w-3" />
            Ассистент
          </span>
        );
    }
  };

  return (
    <div
      aria-label="Выбранная цитата для ответа"
      className="mb-2 flex items-start justify-between gap-2.5 rounded-lg border border-[#9B77F5]/40 bg-[#141B24] p-2.5 text-xs text-[#E2E8F0] shadow-md animate-in fade-in slide-in-from-bottom-1 duration-150"
    >
      <div className="flex items-start gap-2 min-w-0 flex-1">
        <Quote className="h-3.5 w-3.5 text-[#9B77F5] shrink-0 mt-0.5" />
        <div className="flex flex-col gap-0.5 min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="text-[10px] uppercase font-bold tracking-wider text-[#9B77F5]">
              Цитата:
            </span>
            {renderAuthorBadge()}
          </div>
          <p className="truncate text-[11px] text-[#CBD5E1] font-mono leading-tight">
            "{quote.snippetText.trim()}"
          </p>
        </div>
      </div>

      <button
        type="button"
        onClick={onClear}
        aria-label="Сбросить цитату"
        title="Сбросить цитату"
        className="rounded p-1 text-[#94A3B8] hover:bg-[#1E293B] hover:text-white transition-colors cursor-pointer shrink-0"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
};
