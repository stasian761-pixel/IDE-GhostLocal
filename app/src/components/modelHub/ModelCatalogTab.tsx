import { CheckCircle2, Cpu, Download, HardDrive, Search, SearchX, Sparkles } from 'lucide-react';
import type React from 'react';
import { useMemo } from 'react';
import { useShallow } from 'zustand/react/shallow';
import type { DownloadTaskState } from '../../core/ipc/downloadTypes';
import type { CuratedModelMetadata, ModelHubFilter } from '../../core/ipc/modelHubTypes';
import { computeDownloadPercent, useDownloadStore } from '../../stores/downloadStore';
import { selectFilteredModels, useModelHubStore } from '../../stores/modelHubStore';
import { formatFileSize, getHardwareFitMeta } from './modelHubFormatters';

const FILTER_OPTIONS: { id: ModelHubFilter; label: string }[] = [
  { id: 'all', label: 'Все' },
  { id: 'gpuFullFit', label: '100% GPU VRAM' },
  { id: 'gpuCpuHybrid', label: 'Гибрид GPU+CPU' },
  { id: 'cpuOnly', label: 'CPU RAG 0 МБ VRAM' },
];

const CatalogLoadingSkeleton: React.FC = () => (
  <div
    className="grid grid-cols-1 gap-4 md:grid-cols-2"
    aria-busy="true"
    aria-label="Загрузка каталога моделей"
  >
    {[1, 2, 3, 4].map((idx) => (
      <div
        key={idx}
        className="h-48 animate-pulse rounded-xl border border-[var(--border)] bg-[var(--muted)]/40"
      />
    ))}
  </div>
);

const CatalogEmptyState: React.FC<{ onReset: () => void }> = ({ onReset }) => (
  <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-[var(--border)] bg-[var(--card)]/60 py-12 text-center">
    <SearchX className="h-8 w-8 text-[var(--muted-foreground)]" />
    <p className="text-sm font-medium text-[var(--foreground)]">
      По выбранным фильтрам модели не найдены
    </p>
    <p className="text-xs text-[var(--muted-foreground)]">
      Измените поисковый запрос или сбросьте фильтры совместимости.
    </p>
    <button
      type="button"
      onClick={onReset}
      className="rounded-lg bg-[var(--primary)] px-3.5 py-1.5 text-xs font-semibold text-[var(--primary-foreground)] hover:opacity-90 focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
    >
      Сбросить фильтры
    </button>
  </div>
);

const ModelCard: React.FC<{
  model: CuratedModelMetadata;
  activeTask: DownloadTaskState | null;
  onRequestDownload: (model: CuratedModelMetadata) => void;
  onOpenDownloads: () => void;
}> = ({ model, activeTask, onRequestDownload, onOpenDownloads }) => {
  const fitMeta = getHardwareFitMeta(model.fitCategory);
  const activePercent = activeTask
    ? computeDownloadPercent(activeTask.downloadedBytes, activeTask.totalBytes)
    : 0;

  return (
    <article className="flex flex-col justify-between gap-3 rounded-xl border border-[var(--border)] bg-[var(--card)] p-4 transition-colors hover:border-[var(--primary)]/40">
      <div className="space-y-2.5">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-[var(--foreground)]">{model.name}</h3>
            <p className="text-[11px] text-[var(--muted-foreground)]">
              {model.author} • {model.parameterSize} • {model.quantization}
            </p>
          </div>
          {model.isActive ? (
            <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[var(--primary)]/50 bg-[var(--primary)]/15 px-2 py-0.5 text-[10px] font-semibold text-[var(--primary)]">
              <Sparkles className="h-3 w-3" />
              Активна в VRAM
            </span>
          ) : model.isInstalled ? (
            <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[var(--border)] bg-[var(--muted)] px-2 py-0.5 text-[10px] font-medium text-[var(--foreground)]">
              <CheckCircle2 className="h-3 w-3 text-[var(--primary)]" />
              Установлена
            </span>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <span
            title={fitMeta.hint}
            className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[10px] font-semibold ${fitMeta.toneClass}`}
          >
            {fitMeta.label}
          </span>
          <span className="inline-flex items-center gap-1 rounded-md border border-[var(--border)] bg-[var(--muted)]/50 px-2 py-0.5 text-[10px] text-[var(--muted-foreground)]">
            <Cpu className="h-3 w-3 text-[var(--accent)]" />
            {model.estimatedVramMb} МБ VRAM • NGL {model.recommendedNgl}
          </span>
          <span className="inline-flex items-center gap-1 rounded-md border border-[var(--border)] bg-[var(--muted)]/50 px-2 py-0.5 text-[10px] text-[var(--muted-foreground)]">
            <HardDrive className="h-3 w-3" />
            {formatFileSize(model.fileSizeBytes)}
          </span>
        </div>

        <p className="text-xs leading-relaxed text-[var(--muted-foreground)]">
          {model.descriptionRu}
        </p>
      </div>

      <div className="flex items-center justify-between gap-2 border-t border-[var(--border)] pt-3">
        <div className="text-[11px] text-[var(--muted-foreground)]">
          <span>Скорость: </span>
          <strong className="font-mono text-[var(--foreground)]">{model.expectedTps}</strong>
        </div>
        {activeTask ? (
          <button
            type="button"
            onClick={onOpenDownloads}
            aria-label={`Открыть загрузку модели ${model.name}`}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--primary)]/50 bg-[var(--primary)]/15 px-3 py-1.5 text-xs font-semibold text-[var(--primary)] hover:bg-[var(--primary)]/25 focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Открыть загрузку ({activePercent}%)</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={() => onRequestDownload(model)}
            aria-label={`Запросить загрузку модели ${model.name} через Shield`}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--primary)] px-3 py-1.5 text-xs font-semibold text-[var(--primary-foreground)] hover:opacity-90 focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Запросить загрузку (Shield)</span>
          </button>
        )}
      </div>
    </article>
  );
};

export const ModelCatalogTab: React.FC = () => {
  const { models, activeFilter, searchQuery, isLoading } = useModelHubStore(
    useShallow((s) => ({
      models: s.models,
      activeFilter: s.activeFilter,
      searchQuery: s.searchQuery,
      isLoading: s.isLoading,
    })),
  );
  const setFilter = useModelHubStore((s) => s.setFilter);
  const setSearchQuery = useModelHubStore((s) => s.setSearchQuery);
  const requestModelConsent = useModelHubStore((s) => s.requestModelConsent);
  const setActiveTab = useModelHubStore((s) => s.setActiveTab);
  const downloadTasks = useDownloadStore((s) => s.tasks);

  const activeTaskByModelId = useMemo(() => {
    const map = new Map<string, DownloadTaskState>();
    for (const task of Object.values(downloadTasks)) {
      if (
        task.status === 'pending' ||
        task.status === 'allocatingDisk' ||
        task.status === 'downloading' ||
        task.status === 'verifyingHash' ||
        task.status === 'paused'
      ) {
        map.set(task.modelId, task);
      }
    }
    return map;
  }, [downloadTasks]);

  const filteredModels = useMemo(
    () => selectFilteredModels(models, activeFilter, searchQuery),
    [models, activeFilter, searchQuery],
  );

  const handleResetFilters = () => {
    setFilter('all');
    setSearchQuery('');
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div
          role="group"
          aria-label="Фильтры совместимости моделей"
          className="flex flex-wrap gap-1.5"
        >
          {FILTER_OPTIONS.map((opt) => {
            const active = activeFilter === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                aria-pressed={active}
                onClick={() => setFilter(opt.id)}
                className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:ring-[var(--primary)] ${
                  active
                    ? 'border-[var(--primary)] bg-[var(--primary)]/15 text-[var(--primary)]'
                    : 'border-[var(--border)] bg-[var(--muted)]/40 text-[var(--muted-foreground)] hover:text-[var(--foreground)]'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        <div className="relative w-full md:w-72">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--muted-foreground)]" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Поиск модели (Qwen, DeepSeek, RAG)..."
            aria-label="Поиск по каталогу моделей"
            className="w-full rounded-lg border border-[var(--border)] bg-[var(--background)] py-1.5 pl-8 pr-3 text-xs text-[var(--foreground)] placeholder:text-[var(--muted-foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
          />
        </div>
      </div>

      {isLoading ? (
        <CatalogLoadingSkeleton />
      ) : filteredModels.length === 0 ? (
        <CatalogEmptyState onReset={handleResetFilters} />
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {filteredModels.map((model) => (
            <ModelCard
              key={model.id}
              model={model}
              activeTask={activeTaskByModelId.get(model.id) ?? null}
              onRequestDownload={(m) => void requestModelConsent(m)}
              onOpenDownloads={() => setActiveTab('downloads')}
            />
          ))}
        </div>
      )}
    </div>
  );
};
