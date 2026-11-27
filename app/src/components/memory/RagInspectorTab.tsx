import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Search,
  Sliders,
  Sparkles,
} from 'lucide-react';
import type React from 'react';
import { useEffect, useState } from 'react';
import { useRagInspectorStore } from '../../stores/ragInspectorStore';

interface RagInspectorTabProps {
  projectId: string;
}

export const RagInspectorTab: React.FC<RagInspectorTabProps> = ({ projectId }) => {
  const {
    inspectedChunks,
    contextBudget,
    ruleConflicts,
    selectedChunkIds,
    isLoading,
    error,
    inspectQuery,
    toggleChunkSelection,
    detectConflicts,
    resolveConflict,
  } = useRagInspectorStore();

  const [query, setQuery] = useState('zustand store architecture');
  const [activeSubView, setActiveSubView] = useState<'inspector' | 'conflicts'>('inspector');

  useEffect(() => {
    detectConflicts(projectId);
  }, [projectId, detectConflicts]);

  const handleRunInspection = (e: React.FormEvent) => {
    e.preventDefault();
    if (query.trim()) {
      inspectQuery(projectId, query.trim());
    }
  };

  return (
    <div className="flex h-full flex-col bg-[#0E141C] text-[#E2E8F0]">
      {/* Top Navigation */}
      <div className="flex items-center justify-between border-b border-[#1E293B] bg-[#141B24] px-4 py-2.5">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveSubView('inspector')}
            aria-label="Вкладка RAG-инспектор"
            className={`flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium transition-colors ${
              activeSubView === 'inspector'
                ? 'bg-[#5BF0B8]/15 text-[#5BF0B8]'
                : 'text-[#94A3B8] hover:text-[#E2E8F0] hover:bg-[#1E293B]'
            }`}
          >
            <Sliders className="h-3.5 w-3.5" />
            <span>RAG-инспектор и токены</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveSubView('conflicts')}
            aria-label="Вкладка Конфликты правил"
            className={`flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium transition-colors ${
              activeSubView === 'conflicts'
                ? 'bg-[#F59E0B]/15 text-[#F59E0B]'
                : 'text-[#94A3B8] hover:text-[#E2E8F0] hover:bg-[#1E293B]'
            }`}
          >
            <AlertTriangle className="h-3.5 w-3.5" />
            <span>Конфликты правил</span>
            {(ruleConflicts ?? []).filter((c) => !c.resolved).length > 0 && (
              <span className="rounded-full bg-[#F59E0B] px-1.5 py-0.2 text-[10px] font-bold text-[#0E141C]">
                {(ruleConflicts ?? []).filter((c) => !c.resolved).length}
              </span>
            )}
          </button>
        </div>

        <div className="flex items-center gap-2 text-[11px] text-[#64748B]">
          <Sparkles className="h-3 w-3 text-[#5BF0B8]" />
          <span>Гибридный ранжировщик RRF (sqlite-vec + BM25)</span>
        </div>
      </div>

      {activeSubView === 'inspector' ? (
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {/* Search bar */}
          <form onSubmit={handleRunInspection} className="flex gap-2">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-2.5 h-4 w-4 text-[#64748B]" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Запрос для тестирования инжекции контекста RAG..."
                className="w-full rounded border border-[#1E293B] bg-[#141B24] py-2 pl-9 pr-3 text-xs text-[#E2E8F0] placeholder-[#64748B] focus:border-[#5BF0B8] focus:outline-none focus:ring-1 focus:ring-[#5BF0B8]"
              />
            </div>
            <button
              type="submit"
              disabled={isLoading}
              aria-label="Инспектировать RAG"
              className="rounded bg-[#5BF0B8] px-4 py-2 text-xs font-semibold text-[#0E141C] transition-colors hover:bg-[#4ae0a6] disabled:opacity-50"
            >
              {isLoading ? 'Анализ...' : 'Инспектировать'}
            </button>
          </form>

          {/* Context Token Budget Gauge */}
          {contextBudget && (
            <div className="rounded-lg border border-[#1E293B] bg-[#141B24] p-3 text-xs">
              <div className="flex items-center justify-between mb-2">
                <div className="flex items-center gap-2">
                  <Cpu className="h-4 w-4 text-[#5BF0B8]" />
                  <span className="font-semibold text-[#E2E8F0]">Бюджет контекстного окна:</span>
                  <span className="font-mono text-[11px] text-[#94A3B8]">
                    {contextBudget.total_prompt_tokens.toLocaleString()} /{' '}
                    {contextBudget.max_context_limit.toLocaleString()} токенов
                  </span>
                </div>
                <span
                  className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                    contextBudget.is_safe
                      ? 'bg-[#5BF0B8]/15 text-[#5BF0B8]'
                      : 'bg-[#EF4444]/15 text-[#EF4444]'
                  }`}
                >
                  {contextBudget.usage_percentage.toFixed(1)}% (
                  {contextBudget.is_safe ? 'Безопасно' : 'Риск переполнения'})
                </span>
              </div>

              {/* Multi-segment Gauge */}
              <div className="h-2 w-full overflow-hidden rounded-full bg-[#1E293B] flex">
                <div
                  className="bg-[#9B77F5] transition-all"
                  style={{
                    width: `${(contextBudget.system_rules_tokens / contextBudget.max_context_limit) * 100}%`,
                  }}
                  title={`Правила: ${contextBudget.system_rules_tokens} токенов`}
                />
                <div
                  className="bg-[#5BF0B8] transition-all"
                  style={{
                    width: `${(contextBudget.retrieved_chunks_tokens / contextBudget.max_context_limit) * 100}%`,
                  }}
                  title={`RAG чанки: ${contextBudget.retrieved_chunks_tokens} токенов`}
                />
                <div
                  className="bg-[#38BDF8] transition-all"
                  style={{
                    width: `${(contextBudget.prompt_tokens / contextBudget.max_context_limit) * 100}%`,
                  }}
                  title={`Промпт: ${contextBudget.prompt_tokens} токенов`}
                />
              </div>

              <div className="mt-2 flex flex-wrap items-center gap-4 text-[11px] text-[#94A3B8]">
                <div className="flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-[#9B77F5]" />
                  <span>Правила: {contextBudget.system_rules_tokens} т.</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-[#5BF0B8]" />
                  <span>Чанки кода: {contextBudget.retrieved_chunks_tokens} т.</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-[#38BDF8]" />
                  <span>Запрос: {contextBudget.prompt_tokens} т.</span>
                </div>
              </div>
            </div>
          )}

          {error && (
            <div className="flex items-center gap-2 rounded border border-[#EF4444]/40 bg-[#EF4444]/10 p-2 text-xs text-[#EF4444]">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* Inspected Chunks */}
          {inspectedChunks.length > 0 && (
            <div className="space-y-3">
              <div className="text-xs font-semibold text-[#94A3B8]">
                Совпавшие узлы кода (отметьте чекбоксом для включения в контекст):
              </div>

              {inspectedChunks.map((chunk) => {
                const isSelected = selectedChunkIds.includes(chunk.chunk_id);
                return (
                  <div
                    key={chunk.chunk_id}
                    className={`rounded border p-3 text-xs transition-colors ${
                      isSelected
                        ? 'border-[#5BF0B8]/60 bg-[#141B24]'
                        : 'border-[#1E293B] bg-[#0E141C]/60 opacity-80'
                    }`}
                  >
                    <div className="flex items-center justify-between border-b border-[#1E293B]/60 pb-2 mb-2">
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => toggleChunkSelection(projectId, query, chunk.chunk_id)}
                          className="h-3.5 w-3.5 rounded border-[#334155] bg-[#0E141C] text-[#5BF0B8] focus:ring-0"
                        />
                        <span className="font-mono text-[11px] text-[#5BF0B8]">
                          {chunk.relative_path}:{chunk.start_line}-{chunk.end_line}
                        </span>
                        {chunk.identifier_name && (
                          <span className="rounded bg-[#1E293B] px-1.5 py-0.5 text-[10px] text-[#94A3B8]">
                            {chunk.node_type}: {chunk.identifier_name}
                          </span>
                        )}
                      </label>

                      <div className="flex items-center gap-2 text-[10px]">
                        <span className="text-[#64748B]">
                          Вектор: {chunk.vector_similarity.toFixed(2)}
                        </span>
                        <span className="text-[#64748B]">BM25: {chunk.fts_rank.toFixed(2)}</span>
                        <span className="rounded bg-[#5BF0B8]/15 px-1.5 py-0.5 font-bold text-[#5BF0B8]">
                          RRF: {chunk.rrf_score.toFixed(4)}
                        </span>
                        <span className="text-[#64748B]">{chunk.token_count} токенов</span>
                      </div>
                    </div>

                    <pre className="max-h-36 overflow-x-auto rounded bg-[#0E141C] p-2 font-mono text-[11px] text-[#CBD5E1] whitespace-pre">
                      {chunk.chunk_text}
                    </pre>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        /* Conflicts Subview */
        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold text-[#E2E8F0]">
              Детектор логических коллизий и пересечений правил
            </h3>
            <button
              type="button"
              onClick={() => detectConflicts(projectId)}
              aria-label="Просканировать на конфликты"
              className="text-[11px] text-[#5BF0B8] hover:underline"
            >
              🔄 Просканировать заново
            </button>
          </div>

          {(ruleConflicts ?? []).length === 0 ? (
            <div className="rounded border border-[#1E293B] bg-[#141B24]/40 p-8 text-center text-[#64748B]">
              <CheckCircle2 className="mx-auto h-8 w-8 text-[#5BF0B8] opacity-60 mb-2" />
              <p className="text-xs text-[#E2E8F0]">Конфликтов не обнаружено</p>
              <p className="text-[11px] text-[#64748B] mt-1">
                Все активные правила имеют согласованные директивы и изолированные области
                видимости.
              </p>
            </div>
          ) : (
            (ruleConflicts ?? []).map((c) => (
              <div
                key={c.id}
                className={`rounded border p-3.5 text-xs transition-colors ${
                  c.resolved
                    ? 'border-[#1E293B] bg-[#141B24]/40 opacity-60'
                    : 'border-[#F59E0B]/40 bg-[#141B24]'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <AlertTriangle
                      className={`h-4 w-4 shrink-0 ${
                        c.resolved ? 'text-[#64748B]' : 'text-[#F59E0B]'
                      }`}
                    />
                    <span className="font-semibold text-[#E2E8F0]">{c.description}</span>
                  </div>
                  {c.resolved && (
                    <span className="rounded bg-[#5BF0B8]/15 px-2 py-0.5 text-[10px] font-bold text-[#5BF0B8]">
                      Устранено
                    </span>
                  )}
                </div>

                <div className="mt-2 grid grid-cols-2 gap-2 text-[11px]">
                  <div className="rounded bg-[#0E141C] p-2 border border-[#1E293B]">
                    <div className="font-medium text-[#94A3B8]">Правило A:</div>
                    <div className="text-[#E2E8F0] font-semibold">{c.rule_a_title}</div>
                  </div>
                  <div className="rounded bg-[#0E141C] p-2 border border-[#1E293B]">
                    <div className="font-medium text-[#94A3B8]">Правило B:</div>
                    <div className="text-[#E2E8F0] font-semibold">{c.rule_b_title}</div>
                  </div>
                </div>

                {!c.resolved && (
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <span className="text-[11px] text-[#64748B]">Резолв в 1 клик:</span>
                    <button
                      type="button"
                      onClick={() => resolveConflict(projectId, c.id, 'deactivate', c.rule_a_id)}
                      className="rounded bg-[#1E293B] px-2 py-1 text-[11px] text-[#E2E8F0] hover:bg-[#334155]"
                    >
                      Отключить «{c.rule_a_title}»
                    </button>
                    <button
                      type="button"
                      onClick={() => resolveConflict(projectId, c.id, 'deactivate', c.rule_b_id)}
                      className="rounded bg-[#1E293B] px-2 py-1 text-[11px] text-[#E2E8F0] hover:bg-[#334155]"
                    >
                      Отключить «{c.rule_b_title}»
                    </button>
                    <button
                      type="button"
                      onClick={() => resolveConflict(projectId, c.id, 'dismiss')}
                      className="rounded border border-[#5BF0B8]/40 bg-[#5BF0B8]/10 px-2 py-1 text-[11px] text-[#5BF0B8] hover:bg-[#5BF0B8]/20"
                    >
                      Игнорировать
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
};
