import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  CloudDownload,
  Cpu,
  HardDrive,
  Layers,
  PowerOff,
  RotateCw,
  Sparkles,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { RegisteredModel } from '../../core/ipc/types';
import { useModelHubStore } from '../../stores/modelHubStore';
import { useModelRegistryStore } from '../../stores/modelRegistryStore';
import { ModelLoraSection } from './ModelLoraSection';
import { ModelRecommendationsPanel } from './ModelRecommendationsPanel';

export interface ModelRegistryManagerProps {
  onClose?: () => void;
}

export const ModelRegistryManager: React.FC<ModelRegistryManagerProps> = ({ onClose }) => {
  const models = useModelRegistryStore((s) => s.models);
  const activeModel = useModelRegistryStore((s) => s.activeModel);
  const isSwapping = useModelRegistryStore((s) => s.isSwapping);
  const currentStep = useModelRegistryStore((s) => s.currentStep);
  const swapDurationMs = useModelRegistryStore((s) => s.swapDurationMs);
  const error = useModelRegistryStore((s) => s.error);
  const isInitialized = useModelRegistryStore((s) => s.isInitialized);
  const lorasByModel = useModelRegistryStore((s) => s.lorasByModel);
  const fetchModels = useModelRegistryStore((s) => s.fetchModels);
  const switchModel = useModelRegistryStore((s) => s.switchModel);
  const unloadModel = useModelRegistryStore((s) => s.unloadModel);
  const deleteModel = useModelRegistryStore((s) => s.deleteModel);
  const resetError = useModelRegistryStore((s) => s.resetError);

  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [hasUserToggledLora, setHasUserToggledLora] = useState(false);
  const [expandedLoraModelId, setExpandedLoraModelId] = useState<string | null>(
    () => activeModel?.id ?? models[0]?.id ?? null,
  );
  const [loraAttachRequest, setLoraAttachRequest] = useState<{
    modelId: string;
    seq: number;
  } | null>(null);
  const attachSeqRef = useRef(0);

  useEffect(() => {
    if (!isInitialized) {
      fetchModels();
    }
  }, [isInitialized, fetchModels]);

  useEffect(() => {
    if (hasUserToggledLora || expandedLoraModelId !== null) {
      return;
    }
    const defaultModelId = activeModel?.id ?? models[0]?.id ?? null;
    if (defaultModelId !== null) {
      setExpandedLoraModelId(defaultModelId);
    }
  }, [hasUserToggledLora, expandedLoraModelId, activeModel, models]);

  const handleToggleLoraRow = (modelId: string) => {
    setHasUserToggledLora(true);
    setLoraAttachRequest(null);
    setExpandedLoraModelId((prev) => (prev === modelId ? null : modelId));
  };

  const handleHeaderAttachLora = () => {
    const targetId = expandedLoraModelId ?? activeModel?.id ?? models[0]?.id ?? null;
    if (!targetId) {
      return;
    }
    attachSeqRef.current += 1;
    setHasUserToggledLora(true);
    setExpandedLoraModelId(targetId);
    setLoraAttachRequest({ modelId: targetId, seq: attachSeqRef.current });
  };

  const handleAttachTriggered = useCallback(() => {
    setLoraAttachRequest(null);
  }, []);

  const handleActivate = async (model: RegisteredModel) => {
    resetError();
    await switchModel(model.id);
  };

  const handleUnload = async () => {
    resetError();
    await unloadModel();
  };

  const handleDelete = async (modelId: string) => {
    resetError();
    setConfirmDeleteId(null);
    await deleteModel(modelId);
  };

  const handleOpenModelHubLocal = () => {
    onClose?.();
    void useModelHubStore.getState().openModelHub('local');
  };

  const steps = [
    { step: 1, label: 'Остановка сессии и сброс VRAM', percent: 25 },
    { step: 2, label: 'Выделение пула Vulkan Host Memory', percent: 50 },
    { step: 3, label: 'Чтение весов с NVMe в VRAM', percent: 75 },
    { step: 4, label: 'Инициализация тензорных графов Polaris', percent: 100 },
  ];

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && onClose) {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  return (
    <div className="flex flex-col gap-6 p-6 bg-[#0E141C] border border-[#1A2534] rounded-xl text-slate-100 max-w-5xl mx-auto shadow-xl">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[#1A2534]">
        <div className="flex items-center gap-3.5">
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Назад"
              title="Назад (Esc)"
              className="group flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#1E293B] bg-[#141B24] text-[#94A3B8] hover:text-[#5BF0B8] hover:border-[#5BF0B8]/40 hover:bg-[#1E293B] active:scale-95 transition-all cursor-pointer shadow-xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#5BF0B8]"
            >
              <ArrowLeft className="h-4 w-4 transition-transform group-hover:-translate-x-1" />
              <span className="text-xs font-medium">Назад</span>
            </button>
          )}

          <div className="flex flex-col gap-1">
            <div className="flex items-center gap-2">
              <Cpu className="w-5 h-5 text-[#5BF0B8]" />
              <h2 className="text-lg font-bold tracking-tight">
                Локальный модельный ряд и Hot-Swap
              </h2>
            </div>
            <p className="text-xs text-slate-400">
              Горячая смена активной нейросети в видеопамяти AMD Radeon RX 580 (8GB) за ≤ 4.0 с без
              перезапуска IDE
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            data-testid="model-hub-attach-lora-btn"
            onClick={handleHeaderAttachLora}
            disabled={models.length === 0 || isSwapping}
            aria-label="Прикрепить LoRA (.gguf)"
            className="flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold bg-[#1E1635] hover:bg-[#2B204C] text-[#E9D5FF] border border-[#9B77F5]/70 hover:border-[#5BF0B8]/70 shadow-sm transition-colors disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5BF0B8]"
          >
            <Layers className="w-4 h-4 text-[#5BF0B8]" />
            <span>Прикрепить LoRA (.gguf)</span>
          </button>

          <button
            type="button"
            onClick={handleOpenModelHubLocal}
            aria-label="Model Hub / Загрузить .gguf с диска"
            title="Model Hub / Загрузить .gguf с диска"
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--primary)]/40 bg-[var(--muted)] text-[var(--primary)] hover:bg-[var(--primary)]/15 hover:text-[var(--foreground)] active:scale-95 transition-all cursor-pointer text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
          >
            <CloudDownload className="h-4 w-4 shrink-0" />
            <span>Model Hub / Загрузить .gguf с диска</span>
          </button>
          {activeModel && (
            <div className="flex items-center gap-3 bg-[#131E2C] border border-[#5BF0B8]/40 px-3.5 py-1.5 rounded-lg">
              <span className="flex h-2.5 w-2.5 relative">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#5BF0B8] opacity-75" />
                <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-[#5BF0B8]" />
              </span>
              <div className="flex flex-col">
                <span className="text-[10px] text-slate-400 uppercase font-bold tracking-wider">
                  Активная модель
                </span>
                <span className="text-xs font-semibold text-white font-mono">
                  {activeModel.modelName} ({activeModel.quantization})
                </span>
              </div>
              <button
                type="button"
                onClick={handleUnload}
                disabled={isSwapping}
                title="Выгрузить из VRAM"
                className="ml-2 p-1.5 rounded hover:bg-rose-950/60 text-slate-400 hover:text-rose-300 transition-colors"
              >
                <PowerOff className="w-4 h-4" />
              </button>
            </div>
          )}

          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Закрыть менеджер моделей"
              className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-[#1A2534] transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>
      </div>

      {/* Error alert */}
      {error && (
        <div className="flex items-center gap-2.5 p-3 rounded-lg bg-rose-950/40 border border-rose-900/60 text-rose-300 text-xs">
          <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
          <span className="flex-1">{error}</span>
          <button
            type="button"
            onClick={resetError}
            className="text-[11px] underline hover:text-white"
          >
            Закрыть
          </button>
        </div>
      )}

      {/* 4-Step Hot-Swap Modal Card */}
      {isSwapping && (
        <div className="bg-[#121B27] border border-amber-500/40 p-5 rounded-xl flex flex-col gap-4 shadow-2xl animate-in fade-in duration-200">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <RotateCw className="w-5 h-5 text-amber-400 animate-spin" />
              <h3 className="text-sm font-semibold text-amber-200">
                Выполняется горячая смена модели (Hot-Swap)...
              </h3>
            </div>
            <span className="text-xs font-mono text-amber-400 font-bold">
              {currentStep ? `${currentStep.percent}%` : 'Подготовка...'}
            </span>
          </div>

          {/* Progress bar */}
          <div className="w-full bg-[#1A2534] h-2.5 rounded-full overflow-hidden">
            <div
              className="bg-gradient-to-r from-amber-500 to-[#5BF0B8] h-full transition-all duration-300 ease-out"
              style={{ width: `${currentStep?.percent || 10}%` }}
            />
          </div>

          {/* Steps Timeline */}
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 pt-2">
            {steps.map((s) => {
              const currentStepNumber = currentStep?.step || 1;
              const isPast = s.step < currentStepNumber;
              const isCurrent = s.step === currentStepNumber;

              return (
                <div
                  key={s.step}
                  className={`flex items-start gap-2 p-2.5 rounded-lg border text-xs ${
                    isPast
                      ? 'bg-emerald-950/20 border-emerald-800/40 text-emerald-300'
                      : isCurrent
                        ? 'bg-amber-950/30 border-amber-500/60 text-amber-200'
                        : 'bg-[#151F2D] border-[#1E2B3E] text-slate-500'
                  }`}
                >
                  <span
                    className={`flex items-center justify-center w-5 h-5 rounded-full text-[10px] font-bold shrink-0 ${
                      isPast
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : isCurrent
                          ? 'bg-amber-500 text-slate-950'
                          : 'bg-[#223044] text-slate-400'
                    }`}
                  >
                    {s.step}
                  </span>
                  <div className="flex flex-col">
                    <span className="font-medium text-[11px] leading-snug">{s.label}</span>
                    {isCurrent && currentStep && (
                      <span className="text-[10px] text-amber-300/80 font-mono mt-0.5">
                        {currentStep.elapsedMs} мс
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {currentStep && (
            <div className="text-xs font-mono text-slate-300 bg-[#162231] p-2.5 rounded border border-[#233348]">
              {currentStep.message}
            </div>
          )}
        </div>
      )}

      {/* Success Banner */}
      {!isSwapping && swapDurationMs && (
        <div className="flex items-center gap-2 p-3 rounded-lg bg-emerald-950/40 border border-emerald-800/50 text-emerald-300 text-xs font-mono">
          <CheckCircle2 className="w-4 h-4 text-[#5BF0B8] shrink-0" />
          <span>
            Горячая смена модели успешно завершена за {swapDurationMs} мс. VRAM очищена и готова.
          </span>
        </div>
      )}

      {/* Models Table */}
      <div className="flex flex-col gap-2">
        <h3 className="text-xs uppercase tracking-wider font-bold text-slate-400">
          Зарегистрированные модели в реестре SQLite
        </h3>

        <div className="overflow-x-auto border border-[#1A2534] rounded-lg">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-[#131B26] text-slate-400 border-b border-[#1A2534] text-[11px] font-mono uppercase">
                <th className="py-2.5 px-3">Модель</th>
                <th className="py-2.5 px-3">Параметры</th>
                <th className="py-2.5 px-3">Квантование</th>
                <th className="py-2.5 px-3">Размещение памяти</th>
                <th className="py-2.5 px-3">Слои GPU</th>
                <th className="py-2.5 px-3">Статус</th>
                <th className="py-2.5 px-3 text-right">Действие</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1A2534] font-mono">
              {models.map((m) => {
                const isActive = activeModel?.id === m.id;
                const isLoraExpanded = expandedLoraModelId === m.id;
                const enabledLoraCount = (lorasByModel[m.id] ?? []).filter(
                  (a) => a.isEnabled,
                ).length;
                return (
                  <React.Fragment key={m.id}>
                    <tr
                      className={`transition-colors ${
                        isActive ? 'bg-[#152331]/70' : 'hover:bg-[#121A25]'
                      }`}
                    >
                      <td className="py-3 px-3 font-sans font-medium text-slate-100">
                        <div className="flex items-center gap-2">
                          {m.isEmbeddingModel ? (
                            <Sparkles className="w-4 h-4 text-[#9B77F5] shrink-0" />
                          ) : (
                            <HardDrive className="w-4 h-4 text-slate-400 shrink-0" />
                          )}
                          <div>
                            <div className="flex items-center gap-2">
                              <span>{m.modelName}</span>
                              {enabledLoraCount > 0 && (
                                <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[#1E1635] text-[#C4B5FD] border border-[#9B77F5]/45">
                                  +{enabledLoraCount} LoRA
                                </span>
                              )}
                            </div>
                            <div className="text-[10px] text-slate-500 font-mono">{m.ggufPath}</div>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-3 text-slate-300">{m.parameterSize}</td>
                      <td className="py-3 px-3">
                        <span className="px-1.5 py-0.5 rounded bg-[#1A2534] border border-[#2B394E] text-[11px] text-slate-300">
                          {m.quantization}
                        </span>
                      </td>
                      <td className="py-3 px-3 text-slate-300">
                        {m.memoryPlacement || `${m.fileSizeMb || 4000} МБ`}
                      </td>
                      <td className="py-3 px-3 text-slate-300">
                        {m.nGpuLayers > 0 ? `${m.nGpuLayers} слоев` : 'CPU Only'}
                      </td>
                      <td className="py-3 px-3">
                        {isActive ? (
                          <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-emerald-950/70 text-[#5BF0B8] border border-emerald-800/60 text-[10px] font-semibold">
                            <span className="h-1.5 w-1.5 rounded-full bg-[#5BF0B8]" />
                            Активна
                          </span>
                        ) : (
                          <span className="text-[10px] text-slate-400">Доступна</span>
                        )}
                      </td>
                      <td className="py-3 px-3 text-right">
                        <div className="flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => handleToggleLoraRow(m.id)}
                            aria-expanded={isLoraExpanded}
                            aria-label={`Настроить LoRA-адаптеры для ${m.modelName}`}
                            className={`flex items-center gap-1 px-2 py-1 rounded text-[11px] font-sans font-medium border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5BF0B8] ${
                              isLoraExpanded
                                ? 'bg-[#1E1635] text-[#C4B5FD] border-[#9B77F5]/60'
                                : 'bg-[#141D2B] hover:bg-[#1C283B] text-slate-300 border-[#243449]'
                            }`}
                          >
                            <Layers className="w-3 h-3 text-[#9B77F5]" />
                            <span>LoRA</span>
                            {isLoraExpanded ? (
                              <ChevronUp className="w-3 h-3" />
                            ) : (
                              <ChevronDown className="w-3 h-3" />
                            )}
                          </button>

                          {isActive ? (
                            <button
                              type="button"
                              onClick={handleUnload}
                              disabled={isSwapping}
                              className="px-2.5 py-1 rounded text-[11px] font-sans font-medium bg-rose-950/30 hover:bg-rose-950/60 text-rose-300 border border-rose-900/50 transition-colors disabled:opacity-50"
                            >
                              Выгрузить
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleActivate(m)}
                              disabled={isSwapping}
                              className="flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-sans font-medium bg-[#1D3043] hover:bg-[#253D56] text-[#5BF0B8] border border-[#5BF0B8]/40 transition-colors disabled:opacity-50"
                            >
                              <Zap className="w-3 h-3" />
                              <span>Активировать</span>
                            </button>
                          )}

                          {!isActive && (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(m.id)}
                              disabled={isSwapping}
                              title="Удалить из реестра"
                              className="p-1 rounded text-slate-400 hover:text-rose-400 hover:bg-slate-800 transition-colors"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                    {isLoraExpanded && (
                      <tr className="bg-[#0D131B]">
                        <td colSpan={7} className="p-3 font-sans">
                          <ModelLoraSection
                            modelId={m.id}
                            modelName={m.modelName}
                            modelGgufPath={m.ggufPath}
                            isActiveModel={isActive}
                            triggerAttachCounter={
                              loraAttachRequest?.modelId === m.id ? loraAttachRequest.seq : 0
                            }
                            onAttachTriggered={handleAttachTriggered}
                          />
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Hardware-Aware Hugging Face Model Recommendations */}
      <ModelRecommendationsPanel onOpenDownloads={onClose} />

      {/* Delete Confirmation Modal */}
      {confirmDeleteId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm">
          <div className="bg-[#121B27] border border-[#1E2B3E] p-5 rounded-xl max-w-sm w-full mx-4 flex flex-col gap-3 shadow-2xl">
            <h4 className="text-sm font-bold text-white">Удалить модель из реестра?</h4>
            <p className="text-xs text-slate-400">
              Модель будет удалена из локального реестра LocalGhost IDE. Физический файл на диске не
              пострадает.
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteId(null)}
                className="px-3 py-1.5 rounded text-xs text-slate-300 hover:bg-[#1E2B3E] transition-colors"
              >
                Отмена
              </button>
              <button
                type="button"
                onClick={() => handleDelete(confirmDeleteId)}
                className="px-3 py-1.5 rounded text-xs bg-rose-600 hover:bg-rose-500 text-white font-medium transition-colors"
              >
                Удалить
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
