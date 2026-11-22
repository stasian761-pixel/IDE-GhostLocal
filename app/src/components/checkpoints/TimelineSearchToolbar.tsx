import { Bot, Filter, Pin, Plus, RefreshCw, Search, ShieldAlert, User, X } from 'lucide-react';
import type React from 'react';
import { useState } from 'react';
import { useCheckpointStore } from '../../stores/checkpointStore';
import { useTimelineStore } from '../../stores/timelineStore';

export const TimelineSearchToolbar: React.FC = () => {
  const [isCreatingManual, setIsCreatingManual] = useState(false);
  const searchQuery = useTimelineStore((state) => state.searchQuery);
  const filterTrigger = useTimelineStore((state) => state.filterTrigger);
  const pinnedOnly = useTimelineStore((state) => state.pinnedOnly);
  const isLoading = useTimelineStore((state) => state.isLoading);
  const setSearchQuery = useTimelineStore((state) => state.setSearchQuery);
  const setFilterTrigger = useTimelineStore((state) => state.setFilterTrigger);
  const setPinnedOnly = useTimelineStore((state) => state.setPinnedOnly);
  const fetchPage = useTimelineStore((state) => state.fetchPage);
  const refreshStats = useTimelineStore((state) => state.refreshStats);

  const handleCreateManualSnapshot = async () => {
    setIsCreatingManual(true);
    try {
      await useCheckpointStore
        .getState()
        .createSnapshot('Ручной снимок пользователя', [], 'manual');
      await fetchPage(true);
      await refreshStats();
    } finally {
      setIsCreatingManual(false);
    }
  };

  const filters = [
    { id: 'all', label: 'Все', icon: Filter },
    { id: 'ai_step', label: 'AI Step', icon: Bot },
    { id: 'manual', label: 'Вручную', icon: User },
    { id: 'rollback_safety', label: 'Safe Undo', icon: ShieldAlert },
  ];

  return (
    <div className="flex flex-col gap-2.5 border-b border-slate-800 bg-[#0e141c] p-3">
      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Поиск по сообщениям и тегам (Ctrl+F)..."
            aria-label="Поиск по истории чекпоинтов"
            className="w-full rounded-md border border-slate-700/80 bg-[#16202e] py-1.5 pl-8 pr-8 text-xs text-slate-200 placeholder-slate-500 transition-colors focus:border-[#5BF0B8] focus:outline-none focus:ring-1 focus:ring-[#5BF0B8]"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200"
              aria-label="Очистить поиск"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={handleCreateManualSnapshot}
          disabled={isCreatingManual || isLoading}
          title="Создать локальный снимок проекта (Zstd)"
          aria-label="Создать новый снимок"
          className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-md border border-[#5BF0B8]/40 bg-[#5BF0B8]/15 text-xs font-semibold text-[#5BF0B8] hover:bg-[#5BF0B8]/25 hover:border-[#5BF0B8] active:scale-[0.98] transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed shadow-sm shrink-0"
        >
          <Plus className="h-3.5 w-3.5 stroke-[2.5]" />
          <span>+ Новый снимок</span>
        </button>

        <button
          type="button"
          onClick={() => fetchPage(true)}
          disabled={isLoading}
          title="Обновить список"
          aria-label="Обновить список чекпоинтов"
          className="flex h-8 w-8 items-center justify-center rounded-md border border-slate-700/80 bg-[#16202e] text-slate-400 hover:text-[#5BF0B8] hover:border-[#5BF0B8]/50 active:scale-[0.98] cursor-pointer transition-all shrink-0"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin text-[#5BF0B8]' : ''}`} />
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {filters.map((f) => {
          const Icon = f.icon;
          const isActive = !pinnedOnly && filterTrigger === f.id;
          return (
            <button
              key={f.id}
              type="button"
              onClick={() => {
                if (pinnedOnly) setPinnedOnly(false);
                setFilterTrigger(f.id);
              }}
              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium transition-colors ${
                isActive
                  ? 'bg-[#5BF0B8]/20 text-[#5BF0B8] border border-[#5BF0B8]/40'
                  : 'bg-slate-800/60 text-slate-400 border border-slate-700/50 hover:bg-slate-800 hover:text-slate-200'
              }`}
            >
              <Icon className="h-3 w-3" />
              {f.label}
            </button>
          );
        })}

        <div className="h-4 w-px bg-slate-800 mx-1" />

        <button
          type="button"
          onClick={() => setPinnedOnly(!pinnedOnly)}
          className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium transition-colors ${
            pinnedOnly
              ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
              : 'bg-slate-800/60 text-slate-400 border border-slate-700/50 hover:bg-slate-800 hover:text-slate-200'
          }`}
        >
          <Pin className={`h-3 w-3 ${pinnedOnly ? 'fill-amber-300' : ''}`} />
          Закрепленные
        </button>
      </div>
    </div>
  );
};
