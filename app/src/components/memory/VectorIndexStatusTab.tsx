import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Database,
  FileCode,
  Layers,
  Pause,
  Play,
  RefreshCw,
  Search,
} from 'lucide-react';
import type React from 'react';
import { useEffect, useState } from 'react';
import { useVectorIndexStore } from '../../stores/vectorIndexStore';

interface VectorIndexStatusTabProps {
  projectId: string;
}

export const VectorIndexStatusTab: React.FC<VectorIndexStatusTabProps> = ({ projectId }) => {
  const {
    isIndexing,
    isPaused,
    progress,
    processedFiles,
    totalFiles,
    totalChunks,
    currentFile,
    chunksPerSec,
    error,
    searchResults,
    isSearching,
    startIndexing,
    pauseIndexing,
    resumeIndexing,
    refreshStatus,
    searchSemantic,
    clearSearch,
  } = useVectorIndexStore();

  const [searchQuery, setSearchQuery] = useState('');

  useEffect(() => {
    refreshStatus(projectId);
    const interval = setInterval(() => {
      refreshStatus(projectId);
    }, 2000);
    return () => clearInterval(interval);
  }, [projectId, refreshStatus]);

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    if (searchQuery.trim()) {
      searchSemantic(projectId, searchQuery.trim());
    } else {
      clearSearch();
    }
  };

  return (
    <div className="flex h-full flex-col bg-[#0E141C] text-[#E2E8F0]">
      {/* Top Banner / Metrics Card */}
      <div className="border-b border-[#1E293B] bg-[#141B24] p-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#5BF0B8]/10 text-[#5BF0B8]">
              <Database className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-semibold tracking-wide text-[#E2E8F0]">
                  Семантический AST-векторизатор и база знаний
                </h2>
                <span className="rounded bg-[#5BF0B8]/15 px-1.5 py-0.5 text-[10px] font-medium text-[#5BF0B8]">
                  768d float
                </span>
              </div>
              <p className="text-xs text-[#94A3B8]">
                Автоматическое чанкирование функций и классов на CPU Xeon E5-2630 v4 (AVX2, 0 МБ
                VRAM)
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {isIndexing ? (
              isPaused ? (
                <button
                  type="button"
                  onClick={() => resumeIndexing(projectId)}
                  aria-label="Возобновить индексацию"
                  className="flex items-center gap-1.5 rounded bg-[#5BF0B8] px-3 py-1.5 text-xs font-medium text-[#0E141C] transition-colors hover:bg-[#4ae0a6]"
                >
                  <Play className="h-3.5 w-3.5" />
                  <span>Продолжить</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => pauseIndexing(projectId)}
                  aria-label="Приостановить индексацию"
                  className="flex items-center gap-1.5 rounded bg-[#1E293B] px-3 py-1.5 text-xs font-medium text-[#E2E8F0] transition-colors hover:bg-[#334155]"
                >
                  <Pause className="h-3.5 w-3.5 text-[#F59E0B]" />
                  <span>Пауза</span>
                </button>
              )
            ) : (
              <button
                type="button"
                onClick={() => startIndexing(projectId, true)}
                aria-label="Запустить полную переиндексацию"
                className="flex items-center gap-1.5 rounded border border-[#5BF0B8]/40 bg-[#5BF0B8]/10 px-3 py-1.5 text-xs font-medium text-[#5BF0B8] transition-colors hover:bg-[#5BF0B8]/20"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Переиндексировать всё</span>
              </button>
            )}
          </div>
        </div>

        {/* Status Metrics Ribbon */}
        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded border border-[#1E293B] bg-[#0E141C]/60 p-2.5">
            <div className="flex items-center gap-1.5 text-[11px] text-[#64748B]">
              <FileCode className="h-3.5 w-3.5 text-[#5BF0B8]" />
              <span>Файлы проекта</span>
            </div>
            <div className="mt-1 text-base font-semibold text-[#E2E8F0]">
              {processedFiles} / {totalFiles}
            </div>
          </div>

          <div className="rounded border border-[#1E293B] bg-[#0E141C]/60 p-2.5">
            <div className="flex items-center gap-1.5 text-[11px] text-[#64748B]">
              <Layers className="h-3.5 w-3.5 text-[#9B77F5]" />
              <span>AST-чанки</span>
            </div>
            <div className="mt-1 text-base font-semibold text-[#E2E8F0]">{totalChunks}</div>
          </div>

          <div className="rounded border border-[#1E293B] bg-[#0E141C]/60 p-2.5">
            <div className="flex items-center gap-1.5 text-[11px] text-[#64748B]">
              <Cpu className="h-3.5 w-3.5 text-[#5BF0B8]" />
              <span>Скорость CPU</span>
            </div>
            <div className="mt-1 text-base font-semibold text-[#5BF0B8]">
              {chunksPerSec.toFixed(1)} <span className="text-xs text-[#64748B]">ч/с</span>
            </div>
          </div>

          <div className="rounded border border-[#1E293B] bg-[#0E141C]/60 p-2.5">
            <div className="flex items-center gap-1.5 text-[11px] text-[#64748B]">
              <CheckCircle2 className="h-3.5 w-3.5 text-[#5BF0B8]" />
              <span>Статус базы</span>
            </div>
            <div className="mt-1 flex items-center gap-1.5 text-xs font-semibold text-[#E2E8F0]">
              {isIndexing ? (
                isPaused ? (
                  <span className="text-[#F59E0B]">⏸️ На паузе</span>
                ) : (
                  <span className="text-[#5BF0B8]">⚡ Индексация ({progress}%)</span>
                )
              ) : (
                <span className="text-[#5BF0B8]">✅ Синхронизировано</span>
              )}
            </div>
          </div>
        </div>

        {/* Progress Bar (Visible during indexing) */}
        {isIndexing && (
          <div className="mt-3">
            <div className="flex items-center justify-between text-[11px] text-[#94A3B8] mb-1">
              <span className="truncate max-w-md">Файл: {currentFile || 'подготовка...'}</span>
              <span>{progress}%</span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#1E293B]">
              <div
                className="h-full bg-gradient-to-r from-[#5BF0B8] to-[#9B77F5] transition-all duration-300"
                style={{ width: `${progress}%` }}
              />
            </div>
          </div>
        )}

        {error && (
          <div className="mt-3 flex items-center gap-2 rounded border border-[#EF4444]/40 bg-[#EF4444]/10 p-2 text-xs text-[#EF4444]">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}
      </div>

      {/* Semantic Search Playground Area */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        <form onSubmit={handleSearch} className="flex gap-2">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-[#64748B]" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Семантический поиск по кодовой базе (например: 'расчет маржи заказа', 'авторизация токена')..."
              className="w-full rounded border border-[#1E293B] bg-[#141B24] py-2 pl-9 pr-3 text-xs text-[#E2E8F0] placeholder-[#64748B] transition-colors focus:border-[#5BF0B8] focus:outline-none focus:ring-1 focus:ring-[#5BF0B8]"
            />
          </div>
          <button
            type="submit"
            disabled={isSearching}
            aria-label="Искать чанки"
            className="rounded bg-[#5BF0B8] px-4 py-2 text-xs font-semibold text-[#0E141C] transition-colors hover:bg-[#4ae0a6] disabled:opacity-50"
          >
            {isSearching ? 'Поиск...' : 'Найти'}
          </button>
        </form>

        {/* Results List */}
        {(searchResults ?? []).length > 0 ? (
          <div className="space-y-3">
            <div className="flex items-center justify-between text-xs text-[#94A3B8]">
              <span>Найдено чанков: {searchResults.length}</span>
              <span className="text-[11px] text-[#64748B]">Ранжирование: Cosine Similarity</span>
            </div>

            {searchResults.map((chunk) => {
              const simPct = Math.round(chunk.cosine_similarity * 100);
              const isHigh = chunk.cosine_similarity >= 0.8;
              const isMed = chunk.cosine_similarity >= 0.65;

              return (
                <div
                  key={chunk.chunk_id}
                  className="rounded border border-[#1E293B] bg-[#141B24] p-3 text-xs transition-colors hover:border-[#334155]"
                >
                  <div className="flex items-center justify-between border-b border-[#1E293B]/60 pb-2 mb-2">
                    <div className="flex items-center gap-2 truncate">
                      <span className="font-mono text-[11px] text-[#5BF0B8]">
                        {chunk.relative_path}:{chunk.start_line}-{chunk.end_line}
                      </span>
                      {chunk.identifier_name && (
                        <span className="rounded bg-[#1E293B] px-1.5 py-0.5 text-[10px] text-[#94A3B8]">
                          {chunk.node_type}: {chunk.identifier_name}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="text-[10px] text-[#64748B]">
                        {chunk.token_count} токенов
                      </span>
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                          isHigh
                            ? 'bg-[#5BF0B8]/15 text-[#5BF0B8]'
                            : isMed
                              ? 'bg-[#F59E0B]/15 text-[#F59E0B]'
                              : 'bg-[#64748B]/15 text-[#94A3B8]'
                        }`}
                      >
                        {simPct}%
                      </span>
                    </div>
                  </div>

                  <pre className="max-h-40 overflow-x-auto rounded bg-[#0E141C] p-2.5 font-mono text-[11px] text-[#CBD5E1] whitespace-pre">
                    {chunk.chunk_text}
                  </pre>
                </div>
              );
            })}
          </div>
        ) : (
          !isSearching &&
          searchQuery && (
            <div className="rounded border border-[#1E293B] bg-[#141B24]/40 p-8 text-center text-[#64748B]">
              <Search className="mx-auto h-8 w-8 text-[#64748B] opacity-40 mb-2" />
              <p className="text-xs">
                По запросу «{searchQuery}» подходящих семантических узлов не найдено.
              </p>
            </div>
          )
        )}
      </div>
    </div>
  );
};
