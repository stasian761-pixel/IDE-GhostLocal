import { invoke } from '@tauri-apps/api/core';
import {
  CheckCircle2,
  Cpu,
  Download,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type React from 'react';
import { useCallback, useEffect, useState } from 'react';
import { useDownloadStore } from '../../stores/downloadStore';
import { useModelHubStore } from '../../stores/modelHubStore';

export interface ModelRecommendationItem {
  id: string;
  modelName: string;
  hfRepoId: string;
  fileName: string;
  downloadUrl: string;
  quantization: string;
  estimatedVramMb: number;
  fileSizeBytes: number;
  benchmarkScore: string;
  reason: string;
  source: string;
  isInstalled: boolean;
  sha256Checksum: string | null;
}

export interface RecommendationsResponse {
  source: string;
  checkedAt: number;
  hardwareSummary: string;
  items: ModelRecommendationItem[];
  note: string | null;
}

const DISMISSED_STORAGE_KEY = 'localghost_dismissed_model_recs_v1';
const AUTO_HF_CHECK_KEY = 'localghost_auto_hf_recs_check_v1';

function loadDismissedIds(): string[] {
  try {
    const raw = window.localStorage.getItem(DISMISSED_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function saveDismissedIds(ids: string[]): void {
  try {
    window.localStorage.setItem(DISMISSED_STORAGE_KEY, JSON.stringify(ids));
  } catch {
    // Ignore storage quota errors
  }
}

export interface ModelRecommendationsPanelProps {
  onOpenDownloads?: () => void;
}

export const ModelRecommendationsPanel: React.FC<ModelRecommendationsPanelProps> = ({
  onOpenDownloads,
}) => {
  const [data, setData] = useState<RecommendationsResponse | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dismissedIds, setDismissedIds] = useState<string[]>(() => loadDismissedIds());
  const [autoCheckHf, setAutoCheckHf] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(AUTO_HF_CHECK_KEY) === 'true';
    } catch {
      return false;
    }
  });

  const fetchRecommendations = useCallback(async (allowOnline: boolean) => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await invoke<RecommendationsResponse>('cmd_model_hub_get_recommendations', {
        allowOnline,
      });
      if (res && Array.isArray(res.items)) {
        setData(res);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchRecommendations(autoCheckHf);
  }, [autoCheckHf, fetchRecommendations]);

  const handleToggleAutoCheck = () => {
    const next = !autoCheckHf;
    setAutoCheckHf(next);
    try {
      window.localStorage.setItem(AUTO_HF_CHECK_KEY, String(next));
    } catch {
      // ignore
    }
  };

  const handleRefreshFromHf = async () => {
    setIsLoading(true);
    setError(null);
    try {
      await invoke('cmd_model_hub_request_consent', {
        payload: {
          gatewayProfile: 'model_hub_hf',
          targetUrl: 'https://huggingface.co/api/models',
          purpose: 'Проверка новых высокорейтинговых GGUF-моделей на Hugging Face под ваше железо',
          fileName: null,
          fileSizeBytes: 0,
          sha256Checksum: null,
        },
      });
      await fetchRecommendations(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setIsLoading(false);
    }
  };

  const handleDismiss = (id: string) => {
    const next = Array.from(new Set([...dismissedIds, id]));
    setDismissedIds(next);
    saveDismissedIds(next);
  };

  const handleRestoreAll = () => {
    setDismissedIds([]);
    saveDismissedIds([]);
  };

  const handleDownloadModel = async (item: ModelRecommendationItem) => {
    try {
      onOpenDownloads?.();
      await useModelHubStore.getState().openModelHub('downloads');
      await useDownloadStore.getState().startDownload({
        modelId: item.id,
        downloadUrl: item.downloadUrl,
        fileName: item.fileName,
        expectedSha256: item.sha256Checksum ?? '',
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const visibleItems = (data?.items ?? []).filter((item) => !dismissedIds.includes(item.id));
  const hiddenCount = (data?.items.length ?? 0) - visibleItems.length;

  return (
    <div
      data-testid="model-recommendations-panel"
      className="flex flex-col gap-3 rounded-xl border border-[#1E2B3E] bg-[#121B27]/80 p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-[#9B77F5] shrink-0" />
          <div>
            <h3 className="text-sm font-semibold text-slate-200">
              Рекомендации моделей для вашего железа
            </h3>
            <p className="text-[11px] text-slate-400">
              {data?.hardwareSummary || 'Анализ VRAM (AMD RX 580 8 ГБ) и бенчмарков Hugging Face'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-1.5 text-[11px] text-slate-400 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={autoCheckHf}
              onChange={handleToggleAutoCheck}
              className="rounded border-[#334155] accent-[#5BF0B8]"
            />
            <span>Автопроверка HF при запуске</span>
          </label>

          <button
            type="button"
            onClick={() => void handleRefreshFromHf()}
            disabled={isLoading}
            className="flex items-center gap-1.5 rounded-lg border border-[#334155] bg-[#141B24] px-2.5 py-1 text-[11px] font-medium text-[#5BF0B8] hover:border-[#5BF0B8]/50 transition-colors cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`h-3 w-3 ${isLoading ? 'animate-spin' : ''}`} />
            <span>Проверить Hugging Face</span>
          </button>

          {hiddenCount > 0 && (
            <button
              type="button"
              onClick={handleRestoreAll}
              className="flex items-center gap-1 rounded-lg border border-[#334155] px-2 py-1 text-[11px] text-slate-400 hover:text-slate-200 transition-colors cursor-pointer"
            >
              <RotateCcw className="h-3 w-3" />
              <span>Показать скрытые ({hiddenCount})</span>
            </button>
          )}
        </div>
      </div>

      {data?.note && (
        <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
          <ShieldCheck className="h-3.5 w-3.5 text-[#5BF0B8] shrink-0" />
          <span>{data.note}</span>
        </div>
      )}

      {error && (
        <div className="rounded-lg border border-rose-900/50 bg-rose-950/30 px-3 py-2 text-xs text-rose-300">
          {error}
        </div>
      )}

      {visibleItems.length === 0 ? (
        <div className="rounded-lg border border-[#1E2B3E] bg-[#0E141C]/60 px-4 py-3 text-xs text-slate-400">
          Все текущие рекомендации скрыты. Нажмите «Показать скрытые» или «Проверить Hugging Face».
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {visibleItems.map((item) => (
            <div
              key={item.id}
              data-testid={`recommendation-card-${item.id}`}
              className="flex flex-col justify-between gap-2.5 rounded-lg border border-[#1E2B3E] bg-[#0E141C]/80 p-3"
            >
              <div className="flex flex-col gap-1.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-xs font-semibold text-slate-100 truncate">
                        {item.modelName}
                      </span>
                      <span className="rounded bg-[#1E293B] px-1.5 py-0.5 text-[10px] font-mono text-[#5BF0B8]">
                        {item.quantization}
                      </span>
                      {item.source === 'huggingface_live' && (
                        <span className="rounded bg-[#9B77F5]/20 px-1.5 py-0.5 text-[10px] font-medium text-[#C4B5FD]">
                          HF Live
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 flex items-center gap-2 text-[10px] text-slate-400 font-mono">
                      <span className="inline-flex items-center gap-1">
                        <Cpu className="h-3 w-3 text-[#5BF0B8]" />~
                        {(item.estimatedVramMb / 1024).toFixed(1)} ГБ VRAM
                      </span>
                      <span>•</span>
                      <span className="truncate">{item.benchmarkScore}</span>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleDismiss(item.id)}
                    aria-label={`Скрыть рекомендацию ${item.modelName}`}
                    title="Отказаться / скрыть рекомендацию"
                    className="rounded p-1 text-slate-400 hover:bg-rose-950/40 hover:text-rose-400 transition-colors cursor-pointer shrink-0"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>

                <p className="text-[11px] leading-relaxed text-slate-400">{item.reason}</p>
              </div>

              <div className="flex items-center justify-between gap-2 pt-1 border-t border-[#1E2B3E]/70">
                <span className="text-[10px] font-mono text-slate-500 truncate">
                  {item.hfRepoId}
                </span>

                {item.isInstalled ? (
                  <span className="inline-flex items-center gap-1 rounded bg-emerald-950/50 border border-emerald-700/40 px-2 py-1 text-[11px] font-medium text-[#5BF0B8] shrink-0">
                    <CheckCircle2 className="h-3 w-3" />
                    Установлена
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => void handleDownloadModel(item)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#5BF0B8] px-2.5 py-1 text-[11px] font-semibold text-[#0E141C] hover:bg-[#4AE3A8] transition-colors cursor-pointer shrink-0"
                  >
                    <Download className="h-3 w-3" />
                    <span>Скачать</span>
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
