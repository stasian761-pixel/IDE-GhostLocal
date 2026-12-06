import { Code2, Sparkles, Terminal } from 'lucide-react';
import type React from 'react';
import { useEffect, useRef } from 'react';
import type { CustomizationItem } from '../../stores/customizationsStore';

interface SlashCommandAutocompleteProps {
  query: string;
  items: CustomizationItem[];
  selectedIndex: number;
  onSelect: (item: CustomizationItem) => void;
  onClose: () => void;
}

export const SlashCommandAutocomplete: React.FC<SlashCommandAutocompleteProps> = ({
  query,
  items,
  selectedIndex,
  onSelect,
}) => {
  const listRef = useRef<HTMLDivElement>(null);

  // Auto-scroll to selected index
  useEffect(() => {
    if (listRef.current) {
      const activeEl = listRef.current.children[selectedIndex] as HTMLElement;
      if (activeEl && typeof activeEl.scrollIntoView === 'function') {
        activeEl.scrollIntoView({ block: 'nearest' });
      }
    }
  }, [selectedIndex]);

  if (items.length === 0) {
    return (
      <div className="absolute bottom-full left-0 right-0 mb-2 rounded-xl border border-[#1E293B] bg-[#141B24] p-3 text-xs text-[#94A3B8] shadow-2xl z-50">
        <div className="flex items-center gap-2 text-[#E2E8F0]">
          <Sparkles className="h-4 w-4 text-[#94A3B8]" />
          <span>
            Команда <span className="font-mono text-[#F87171]">/{query}</span> не найдена
          </span>
        </div>
        <p className="mt-1 text-[11px] text-[#64748B]">
          Используйте <span className="font-mono text-[#5BF0B8]">/skill-creator</span> или меню
          Customizations (<span className="font-mono">Ctrl+Shift+M</span>) для создания нового
          навыка.
        </p>
      </div>
    );
  }

  // Highlight matching letters
  const renderHighlightedName = (name: string, q: string) => {
    if (!q) return name;
    const lowerName = name.toLowerCase();
    const lowerQ = q.toLowerCase();
    const matchIdx = lowerName.indexOf(lowerQ);

    if (matchIdx === -1) {
      return name;
    }

    const before = name.slice(0, matchIdx);
    const matched = name.slice(matchIdx, matchIdx + q.length);
    const after = name.slice(matchIdx + q.length);

    return (
      <>
        {before}
        <span className="font-bold underline decoration-[#5BF0B8] text-[#5BF0B8]">{matched}</span>
        {after}
      </>
    );
  };

  return (
    <div
      ref={listRef}
      role="listbox"
      tabIndex={0}
      aria-label="Список команд и скиллов"
      className="absolute bottom-full left-0 right-0 mb-2 max-h-64 overflow-y-auto rounded-xl border border-[#1E293B] bg-[#141B24] p-1.5 shadow-2xl z-50 no-scrollbar divide-y divide-[#1E293B]/40"
    >
      {items.map((item, index) => {
        const isSelected = index === selectedIndex;
        return (
          <div
            key={item.id}
            role="option"
            aria-selected={isSelected}
            tabIndex={-1}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onSelect(item)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onSelect(item);
              }
            }}
            className={`flex items-center gap-2.5 px-3 py-2 rounded-lg cursor-pointer transition-colors text-left ${
              isSelected
                ? 'bg-[#1E293B] border border-[#5BF0B8]/30 text-[#E2E8F0]'
                : 'hover:bg-[#1A2332] text-[#94A3B8] border border-transparent'
            }`}
          >
            {/* Icon */}
            <div className="shrink-0 flex items-center justify-center">
              {item.kind === 'skill' ? (
                <Terminal
                  className={`h-3.5 w-3.5 ${isSelected ? 'text-[#5BF0B8]' : 'text-[#64748B]'}`}
                />
              ) : (
                <Code2
                  className={`h-3.5 w-3.5 ${isSelected ? 'text-[#9B77F5]' : 'text-[#64748B]'}`}
                />
              )}
            </div>

            {/* Name */}
            <div className="font-mono text-xs font-semibold text-[#5BF0B8] shrink-0">
              {renderHighlightedName(item.name, query)}
            </div>

            {/* Description */}
            <div className="text-xs text-[#94A3B8] truncate flex-1 ml-1">{item.description}</div>

            {/* Scope badge */}
            {item.scope && (
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#0E141C] text-[#64748B] border border-[#1E293B] shrink-0">
                {item.scope}
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
};
