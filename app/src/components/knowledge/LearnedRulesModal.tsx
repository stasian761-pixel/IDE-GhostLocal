import {
  BookOpen,
  CheckCircle2,
  Clock,
  Filter,
  RefreshCw,
  Search,
  ShieldAlert,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type React from 'react';
import { useEffect, useMemo, useState } from 'react';
import { useTelemetryStore } from '../../stores/telemetryStore';

export const LearnedRulesModal: React.FC = () => {
  const isRulesViewerOpen = useTelemetryStore((state) => state.isRulesViewerOpen);
  const closeRulesViewer = useTelemetryStore((state) => state.closeRulesViewer);
  const learnedRules = useTelemetryStore((state) => state.learnedRules);
  const fetchLearnedRules = useTelemetryStore((state) => state.fetchLearnedRules);
  const deleteLearnedRule = useTelemetryStore((state) => state.deleteLearnedRule);

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [isRefreshing, setIsRefreshing] = useState(false);

  useEffect(() => {
    if (isRulesViewerOpen) {
      fetchLearnedRules();
    }
  }, [isRulesViewerOpen, fetchLearnedRules]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isRulesViewerOpen) {
        closeRulesViewer();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isRulesViewerOpen, closeRulesViewer]);

  const handleRefresh = async () => {
    setIsRefreshing(true);
    await fetchLearnedRules();
    setIsRefreshing(false);
  };

  const filteredRules = useMemo(() => {
    return learnedRules.filter((rule) => {
      const matchesSearch =
        rule.ruleText.toLowerCase().includes(searchQuery.toLowerCase()) ||
        rule.triggerPattern.toLowerCase().includes(searchQuery.toLowerCase()) ||
        rule.ruleCategory.toLowerCase().includes(searchQuery.toLowerCase());

      const matchesCat = selectedCategory === 'all' || rule.ruleCategory === selectedCategory;

      return matchesSearch && matchesCat;
    });
  }, [learnedRules, searchQuery, selectedCategory]);

  if (!isRulesViewerOpen) {
    return null;
  }

  const getCategoryBadge = (category: string) => {
    switch (category) {
      case 'typing-strictness':
        return {
          label: 'Строгая типизация',
          className: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30',
        };
      case 'air-gapped-violation':
        return {
          label: 'Offline-First Shield',
          className: 'bg-red-500/10 text-red-400 border-red-500/30',
        };
      case 'resource-leak':
        return {
          label: 'Утечка ресурсов',
          className: 'bg-amber-500/10 text-amber-400 border-amber-500/30',
        };
      default:
        return {
          label: category,
          className: 'bg-[#9B77F5]/10 text-[#9B77F5] border-[#9B77F5]/30',
        };
    }
  };

  return (
    <dialog
      open
      aria-modal="true"
      aria-labelledby="rules-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 w-full h-full border-none m-0"
    >
      <div className="w-full max-w-3xl rounded-xl border border-white/10 bg-[#0E141C] text-slate-200 shadow-2xl flex flex-col max-h-[85vh] overflow-hidden">
        {/* Modal Header */}
        <div className="flex items-center justify-between border-b border-white/10 px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#9B77F5]/10 text-[#9B77F5] border border-[#9B77F5]/20">
              <BookOpen className="h-5 w-5" />
            </div>
            <div>
              <h2
                id="rules-modal-title"
                className="text-base font-semibold text-white flex items-center gap-2"
              >
                База знаний: Заученные правила и антипаттерны
                <span className="text-xs px-2 py-0.5 rounded-full bg-[#9B77F5]/20 text-[#9B77F5] border border-[#9B77F5]/30">
                  @rules
                </span>
              </h2>
              <p className="text-xs text-slate-400">
                Хранятся в .localghost/project.db и автоматически направляют модель при генерации
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleRefresh}
              disabled={isRefreshing}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#5BF0B8]/50 bg-[#123B2E] hover:bg-[#1A4D3D] text-[#5BF0B8] hover:text-[#7DF7C6] active:scale-95 text-xs font-medium transition-all shadow-sm cursor-pointer disabled:opacity-50"
              title="Обновить правила из базы данных"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${isRefreshing ? 'animate-spin text-[#7DF7C6]' : ''}`}
              />
              <span>{isRefreshing ? 'Обновление...' : 'Обновить'}</span>
            </button>
            <button
              type="button"
              onClick={closeRulesViewer}
              className="rounded-lg p-1.5 text-slate-400 hover:bg-white/10 hover:text-white transition-colors"
              aria-label="Закрыть модальное окно"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Search & Filter Toolbar */}
        <div className="px-6 py-3 border-b border-white/5 bg-[#141B26]/50 flex flex-wrap gap-3 items-center justify-between">
          <div className="relative flex-1 min-w-[240px]">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Поиск по правилам, категориям, паттернам..."
              className="w-full bg-[#182230] border border-white/10 rounded-lg pl-9 pr-3 py-1.5 text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:border-[#9B77F5]"
            />
          </div>
          <div className="flex items-center gap-2">
            <Filter className="h-3.5 w-3.5 text-slate-400" />
            <select
              value={selectedCategory}
              onChange={(e) => setSelectedCategory(e.target.value)}
              className="bg-[#182230] border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-slate-300 focus:outline-none focus:border-[#9B77F5]"
            >
              <option value="all">Все категории</option>
              <option value="typing-strictness">Строгая типизация</option>
              <option value="air-gapped-violation">Offline-First</option>
              <option value="resource-leak">Утечка ресурсов</option>
              <option value="syntax-logic-defect">Синтаксис и логика</option>
            </select>
          </div>
        </div>

        {/* Rules Content List */}
        <div className="flex-1 overflow-y-auto p-6 space-y-3">
          {filteredRules.length === 0 ? (
            <div className="text-center py-12 px-4">
              <div className="inline-flex h-12 w-12 items-center justify-center rounded-xl bg-white/5 text-slate-400 mb-3 border border-white/10">
                <Sparkles className="h-6 w-6 text-[#9B77F5]" />
              </div>
              <h3 className="text-sm font-medium text-white mb-1">
                {searchQuery || selectedCategory !== 'all'
                  ? 'Ничего не найдено по вашему фильтру'
                  : 'Правила пока не зафиксированы'}
              </h3>
              <p className="text-xs text-slate-400 max-w-md mx-auto">
                {searchQuery || selectedCategory !== 'all'
                  ? 'Попробуйте изменить поисковый запрос или сбросить фильтр категорий.'
                  : 'Правила сохраняются автоматически, когда вы нажимаете «Обучить на ошибке» в модальном окне отката Safe Undo или создаете правила проекта.'}
              </p>
            </div>
          ) : (
            filteredRules.map((rule) => {
              const badge = getCategoryBadge(rule.ruleCategory);
              return (
                <div
                  key={rule.id}
                  className="rounded-lg border border-white/10 bg-[#141B26] p-4 transition-all hover:border-[#9B77F5]/40 hover:bg-[#182230]"
                >
                  <div className="flex items-start justify-between gap-3 mb-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span
                        className={`text-[11px] font-medium px-2 py-0.5 rounded-md border ${badge.className}`}
                      >
                        {badge.label}
                      </span>
                      <span className="text-xs font-semibold text-white">
                        {rule.triggerPattern || 'Общее правило'}
                      </span>
                    </div>
                    <div className="flex items-center gap-2.5">
                      <span className="flex items-center gap-1 text-[11px] text-emerald-400">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Активно
                      </span>
                      <button
                        type="button"
                        onClick={() => deleteLearnedRule(rule.id)}
                        title="Удалить правило из базы знаний"
                        aria-label={`Удалить правило ${rule.triggerPattern || rule.id}`}
                        className="p-1 rounded text-slate-400 hover:text-red-400 hover:bg-red-500/10 active:scale-90 transition-colors cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  <p className="text-xs text-slate-300 leading-relaxed font-mono bg-black/20 p-2.5 rounded border border-white/5">
                    {rule.ruleText}
                  </p>

                  <div className="flex items-center justify-between text-[11px] text-slate-400 mt-3 pt-2 border-t border-white/5">
                    <div className="flex items-center gap-1.5">
                      <Clock className="h-3 w-3" />
                      <span>{rule.createdAt || 'Недавно'}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] text-slate-400">
                        Уверенность: {Math.round(rule.confidenceScore * 100)}%
                      </span>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Modal Footer */}
        <div className="border-t border-white/10 px-6 py-3 bg-[#141B26]/80 flex items-center justify-between text-xs text-slate-400">
          <div className="flex items-center gap-2">
            <ShieldAlert className="h-3.5 w-3.5 text-emerald-400" />
            <span>Локальная база данных: SQLite (.localghost/project.db)</span>
          </div>
          <button
            type="button"
            onClick={closeRulesViewer}
            className="px-4 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white transition-colors"
          >
            Закрыть
          </button>
        </div>
      </div>
    </dialog>
  );
};
