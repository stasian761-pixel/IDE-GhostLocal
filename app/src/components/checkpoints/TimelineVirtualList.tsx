import { useVirtualizer } from '@tanstack/react-virtual';
import { AlertTriangle, History, Loader2 } from 'lucide-react';
import type React from 'react';
import { useRef } from 'react';
import type { CheckpointListItemDto } from '../../core/ipc/types';
import { CheckpointCard } from './CheckpointCard';

export interface TimelineVirtualListProps {
  checkpoints: CheckpointListItemDto[];
  selectedCheckpointId: string | null;
  isLoading: boolean;
  hasMore: boolean;
  error?: string | null;
  onSelect: (id: string) => void;
  onTogglePin: (id: string, isPinned: boolean) => void;
  onRollback: (id: string) => void;
  onDelete: (id: string) => void;
  onLoadMore?: () => void;
  onRetry?: () => void;
}

const ITEM_HEIGHT = 80;

export const TimelineVirtualList: React.FC<TimelineVirtualListProps> = ({
  checkpoints,
  selectedCheckpointId,
  isLoading,
  hasMore,
  error,
  onSelect,
  onTogglePin,
  onRollback,
  onDelete,
  onLoadMore,
  onRetry,
}) => {
  const parentRef = useRef<HTMLDivElement>(null);

  const virtualizer = useVirtualizer({
    count: checkpoints.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => ITEM_HEIGHT,
    overscan: 5,
  });

  const virtualItems = virtualizer.getVirtualItems();

  const handleScroll = (e: React.UIEvent<HTMLDivElement>) => {
    const target = e.currentTarget;
    const isNearBottom = target.scrollHeight - target.scrollTop <= target.clientHeight + 150;

    if (isNearBottom && hasMore && !isLoading && onLoadMore) {
      onLoadMore();
    }
  };

  if (error && checkpoints.length === 0) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center p-8 text-center text-slate-400">
        <AlertTriangle className="h-10 w-10 text-amber-500 mb-2" />
        <p className="text-sm font-medium text-slate-200">Не удалось загрузить чекпоинты</p>
        <p className="text-xs text-slate-500 mt-1 max-w-sm mb-3">{error}</p>
        {onRetry && (
          <button
            type="button"
            onClick={onRetry}
            className="rounded bg-slate-800 hover:bg-slate-700 px-3 py-1.5 text-xs text-slate-200 transition-colors focus:outline-none focus-visible:ring-1 focus-visible:ring-[#5BF0B8]"
          >
            Повторить попытку
          </button>
        )}
      </div>
    );
  }

  if (checkpoints.length === 0 && !isLoading) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center p-8 text-center text-slate-400">
        <History className="h-10 w-10 text-slate-600 mb-2" />
        <p className="text-sm font-medium text-slate-300">Чекпоинты не найдены</p>
        <p className="text-xs text-slate-500 mt-1 max-w-sm">
          Снимки создаются автоматически при правках AI-ассистента или вручную через меню.
        </p>
      </div>
    );
  }

  return (
    <div
      ref={parentRef}
      onScroll={handleScroll}
      className="flex-1 overflow-y-auto px-3 py-2"
      style={{ contain: 'strict' }}
    >
      <div className="relative w-full" style={{ height: `${virtualizer.getTotalSize()}px` }}>
        {virtualItems.map((virtualItem) => {
          const cp = checkpoints[virtualItem.index];
          if (!cp) return null;

          return (
            <div
              key={virtualItem.key}
              data-index={virtualItem.index}
              ref={virtualizer.measureElement}
              className="absolute left-0 top-0 w-full pb-2"
              style={{
                transform: `translateY(${virtualItem.start}px)`,
              }}
            >
              <CheckpointCard
                checkpoint={cp}
                isSelected={cp.id === selectedCheckpointId}
                onSelect={() => onSelect(cp.id)}
                onTogglePin={onTogglePin}
                onRollback={onRollback}
                onDelete={onDelete}
              />
            </div>
          );
        })}
      </div>

      {isLoading && (
        <div className="flex items-center justify-center p-4 text-xs text-slate-400">
          <Loader2 className="h-4 w-4 animate-spin text-[#5BF0B8] mr-2" />
          Загрузка контрольных точек...
        </div>
      )}
    </div>
  );
};
