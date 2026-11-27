import {
  CheckCircle2,
  Code2,
  Cpu,
  Plus,
  RotateCcw,
  Search,
  ShieldCheck,
  Tag,
  X,
} from 'lucide-react';
import type React from 'react';
import { useMemo } from 'react';
import { type RuleCategory, type RulePriority, useRulesStore } from '../../stores/rulesStore';

interface RulesSidebarListProps {
  onNewRule: () => void;
  onImportClick: () => void;
  onExportClick: () => void;
}

export const RulesSidebarList: React.FC<RulesSidebarListProps> = ({
  onNewRule,
  onImportClick,
  onExportClick,
}) => {
  const rules = useRulesStore((state) => state.rules);
  const selectedRuleId = useRulesStore((state) => state.selectedRuleId);
  const selectRule = useRulesStore((state) => state.selectRule);
  const searchFilter = useRulesStore((state) => state.searchFilter);
  const setSearchFilter = useRulesStore((state) => state.setSearchFilter);
  const categoryFilter = useRulesStore((state) => state.categoryFilter);
  const setCategoryFilter = useRulesStore((state) => state.setCategoryFilter);
  const toggleRule = useRulesStore((state) => state.toggleRule);

  const categories: { key: RuleCategory | 'all'; label: string; icon: React.ReactNode }[] = [
    { key: 'all', label: 'Все правила', icon: <Tag className="h-3.5 w-3.5" /> },
    { key: 'architecture', label: 'Архитектура и стек', icon: <Cpu className="h-3.5 w-3.5" /> },
    { key: 'code_style', label: 'Код и типизация', icon: <Code2 className="h-3.5 w-3.5" /> },
    {
      key: 'antipattern_rollback',
      label: 'Антипаттерны из отката',
      icon: <RotateCcw className="h-3.5 w-3.5" />,
    },
    {
      key: 'testing_nfr',
      label: 'Тестирование и NFR',
      icon: <CheckCircle2 className="h-3.5 w-3.5" />,
    },
    {
      key: 'security_offline',
      label: 'Безопасность и Offline',
      icon: <ShieldCheck className="h-3.5 w-3.5" />,
    },
  ];

  const filteredRules = useMemo(() => {
    return rules.filter((r) => {
      const matchCat = categoryFilter === 'all' || r.category === categoryFilter;
      const matchSearch =
        searchFilter.trim() === '' ||
        r.title.toLowerCase().includes(searchFilter.toLowerCase()) ||
        r.instruction.toLowerCase().includes(searchFilter.toLowerCase()) ||
        r.ruleCode.toLowerCase().includes(searchFilter.toLowerCase());
      return matchCat && matchSearch;
    });
  }, [rules, categoryFilter, searchFilter]);

  const getPriorityBadge = (prio: RulePriority) => {
    switch (prio) {
      case 'STRICT':
        return (
          <span className="rounded border border-red-500/40 bg-red-500/10 px-1.5 py-0.2 text-[9px] font-semibold text-red-400">
            🔴 STRICT
          </span>
        );
      case 'PREFERRED':
        return (
          <span className="rounded border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.2 text-[9px] font-semibold text-amber-300">
            🟡 PREFERRED
          </span>
        );
      case 'ADVISORY':
        return (
          <span className="rounded border border-blue-500/40 bg-blue-500/10 px-1.5 py-0.2 text-[9px] font-semibold text-blue-300">
            🔵 ADVISORY
          </span>
        );
    }
  };

  return (
    <div className="flex h-full w-full flex-col border-r border-[#1E293B] bg-[#141B24]">
      {/* Top action header */}
      <div className="p-3 border-b border-[#1E293B] flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-[#E2E8F0] tracking-wide">
            ПРАВИЛА ПРОЕКТА ({rules.length})
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onImportClick}
              aria-label="Импортировать правила из .cursorrules"
              title="Импорт .cursorrules"
              className="rounded bg-[#1E293B] px-2 py-1 text-[11px] font-medium text-[#94A3B8] hover:text-[#E2E8F0] hover:bg-[#2A374A] focus-visible:ring-1 focus-visible:ring-[#5BF0B8]"
            >
              Импорт
            </button>
            <button
              type="button"
              onClick={onExportClick}
              aria-label="Экспортировать правила в learned_rules.json"
              title="Экспорт правил в JSON"
              className="rounded bg-[#1E293B] px-2 py-1 text-[11px] font-medium text-[#94A3B8] hover:text-[#E2E8F0] hover:bg-[#2A374A] focus-visible:ring-1 focus-visible:ring-[#5BF0B8]"
            >
              Экспорт
            </button>
            <button
              type="button"
              onClick={onNewRule}
              aria-label="Создать новое правило"
              className="flex items-center gap-1 rounded bg-[#5BF0B8] px-2 py-1 text-[11px] font-semibold text-[#0E141C] hover:bg-[#5BF0B8]/90 focus-visible:ring-1 focus-visible:ring-[#5BF0B8]"
            >
              <Plus className="h-3 w-3" />
              <span>Создать</span>
            </button>
          </div>
        </div>

        {/* Search input */}
        <div className="relative">
          <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-[#94A3B8]" />
          <input
            type="text"
            value={searchFilter}
            onChange={(e) => setSearchFilter(e.target.value)}
            placeholder="Поиск по правилам (Ctrl+F)..."
            aria-label="Поиск по правилам"
            className="w-full rounded bg-[#0E141C] border border-[#1E293B] py-1.5 pl-8 pr-3 text-xs text-[#E2E8F0] placeholder-[#64748B] focus:border-[#5BF0B8] focus:outline-none"
          />
          {searchFilter && (
            <button
              type="button"
              onClick={() => setSearchFilter('')}
              aria-label="Очистить поиск"
              className="absolute right-2.5 top-2 text-[#94A3B8] hover:text-[#E2E8F0]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Category selector chips */}
      <div className="flex gap-1.5 overflow-x-auto p-2 border-b border-[#1E293B] text-[11px] no-scrollbar">
        {categories.map((cat) => (
          <button
            key={cat.key}
            type="button"
            onClick={() => setCategoryFilter(cat.key)}
            aria-label={`Фильтр по категории: ${cat.label}`}
            className={`flex shrink-0 items-center gap-1.5 rounded px-2 py-1 transition-colors ${
              categoryFilter === cat.key
                ? 'bg-[#5BF0B8]/15 text-[#5BF0B8] border border-[#5BF0B8]/30 font-medium'
                : 'text-[#94A3B8] hover:bg-[#1E293B] hover:text-[#E2E8F0]'
            }`}
          >
            {cat.icon}
            <span>{cat.label}</span>
          </button>
        ))}
      </div>

      {/* Rules Virtualized-ready scrollable list */}
      <div className="flex-1 overflow-y-auto p-2 space-y-1.5">
        {filteredRules.length === 0 ? (
          <div className="flex flex-col items-center justify-center p-8 text-center text-[#64748B]">
            <Tag className="h-8 w-8 mb-2 opacity-50" />
            <p className="text-xs">Правила не найдены</p>
            <p className="text-[10px] text-[#475569] mt-1">
              Создайте новое правило или импортируйте из .cursorrules
            </p>
          </div>
        ) : (
          filteredRules.map((rule) => {
            const isSelected = rule.id === selectedRuleId;
            return (
              <div
                key={rule.id}
                className={`flex flex-col gap-1.5 rounded-lg border p-2.5 transition-all ${
                  isSelected
                    ? 'border-[#5BF0B8] bg-[#0E141C] shadow-sm'
                    : 'border-[#1E293B] bg-[#0E141C]/60 hover:border-[#334155] hover:bg-[#0E141C]'
                } ${!rule.isEnabled ? 'opacity-60' : ''}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => selectRule(rule.id)}
                    className="flex items-center gap-1.5 min-w-0 text-left focus:outline-none focus-visible:ring-1 focus-visible:ring-[#5BF0B8] rounded"
                  >
                    <span className="text-[10px] font-mono font-bold text-[#5BF0B8] shrink-0">
                      #{rule.ruleCode}
                    </span>
                    {getPriorityBadge(rule.priority)}
                  </button>

                  {/* Toggle Switch */}
                  <button
                    type="button"
                    role="switch"
                    aria-checked={rule.isEnabled}
                    aria-label={`Переключить активность правила ${rule.ruleCode}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleRule(rule.projectId, rule.id, !rule.isEnabled);
                    }}
                    className={`relative inline-flex h-4 w-7 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors focus-visible:ring-1 focus-visible:ring-[#5BF0B8] ${
                      rule.isEnabled ? 'bg-[#5BF0B8]' : 'bg-[#334155]'
                    }`}
                  >
                    <span
                      className={`inline-block h-3 w-3 transform rounded-full bg-[#0E141C] transition-transform ${
                        rule.isEnabled ? 'translate-x-3' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => selectRule(rule.id)}
                  className="text-xs font-medium text-[#E2E8F0] line-clamp-1 text-left hover:text-[#5BF0B8] focus:outline-none focus-visible:ring-1 focus-visible:ring-[#5BF0B8] rounded"
                >
                  {rule.title}
                </button>

                <div className="flex items-center justify-between text-[10px] text-[#94A3B8] pt-1 border-t border-[#1E293B]/60">
                  <span className="truncate max-w-[140px] font-mono text-[#64748B]">
                    {rule.scopeGlob}
                  </span>
                  <div className="flex items-center gap-2 shrink-0">
                    {rule.appliedCount > 0 && (
                      <span className="text-emerald-400 font-mono">✓ {rule.appliedCount}</span>
                    )}
                    {rule.rollbackCount > 0 && (
                      <span className="text-red-400 font-mono">↺ {rule.rollbackCount}</span>
                    )}
                    <span className="text-[#9B77F5] font-mono">
                      {Math.round(rule.utilityScore * 100)}%
                    </span>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
