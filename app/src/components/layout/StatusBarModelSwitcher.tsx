import { Check, ChevronUp, Cpu, PowerOff, RotateCw, Sparkles } from 'lucide-react';
import type React from 'react';
import { useEffect, useRef, useState } from 'react';
import type { RegisteredModel } from '../../core/ipc/types';
import { useModelRegistryStore } from '../../stores/modelRegistryStore';

export interface StatusBarModelSwitcherProps {
  onOpenAutoTuner?: () => void;
}

export const StatusBarModelSwitcher: React.FC<StatusBarModelSwitcherProps> = ({
  onOpenAutoTuner,
}) => {
  const models = useModelRegistryStore((s) => s.models);
  const activeModel = useModelRegistryStore((s) => s.activeModel);
  const isSwapping = useModelRegistryStore((s) => s.isSwapping);
  const currentStep = useModelRegistryStore((s) => s.currentStep);
  const error = useModelRegistryStore((s) => s.error);
  const isInitialized = useModelRegistryStore((s) => s.isInitialized);
  const lorasByModel = useModelRegistryStore((s) => s.lorasByModel);
  const fetchModels = useModelRegistryStore((s) => s.fetchModels);
  const switchModel = useModelRegistryStore((s) => s.switchModel);
  const unloadModel = useModelRegistryStore((s) => s.unloadModel);
  const initListeners = useModelRegistryStore((s) => s.initListeners);

  const enabledLoraCount = activeModel
    ? (lorasByModel[activeModel.id] ?? []).filter((adapter) => adapter.isEnabled).length
    : 0;

  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isInitialized) {
      fetchModels();
    }
  }, [isInitialized, fetchModels]);

  useEffect(() => {
    let isMounted = true;
    let cleanup: (() => void) | undefined;
    initListeners()
      .then((unlisten) => {
        if (!isMounted) {
          unlisten();
          return;
        }
        cleanup = unlisten;
      })
      .catch(() => {});
    return () => {
      isMounted = false;
      cleanup?.();
    };
  }, [initListeners]);

  // Handle outside click and Escape key to close popup
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsOpen(false);
      }
    };

    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside);
      document.addEventListener('keydown', handleKeyDown);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  const handleSelectModel = async (model: RegisteredModel) => {
    if (model.id === activeModel?.id || isSwapping) return;
    setIsOpen(false);
    await switchModel(model.id);
  };

  const handleUnload = async () => {
    setIsOpen(false);
    await unloadModel();
  };

  const getStepProgressSummary = () => {
    if (!currentStep) return 'Смена модели...';
    return `[${currentStep.step}/4] ${currentStep.stepName} (${currentStep.percent}%)`;
  };

  return (
    <div className="relative inline-block" ref={containerRef}>
      <button
        type="button"
        onClick={() => !isSwapping && setIsOpen((prev) => !prev)}
        disabled={isSwapping}
        aria-haspopup="menu"
        aria-expanded={isOpen}
        aria-label="Переключение активной модели нейросети"
        className={`flex items-center gap-2 px-2.5 py-1 rounded text-xs font-mono transition-all border ${
          isSwapping
            ? 'bg-amber-950/40 border-amber-500/50 text-amber-300 cursor-wait'
            : isOpen
              ? 'bg-[#1E293B] border-[#5BF0B8]/50 text-[#5BF0B8]'
              : 'bg-[#121A24] border-[#1E293B] hover:border-[#334155] text-slate-300 hover:text-white'
        }`}
      >
        {isSwapping ? (
          <RotateCw className="w-3.5 h-3.5 animate-spin text-amber-400" />
        ) : activeModel?.isEmbeddingModel ? (
          <Sparkles className="w-3.5 h-3.5 text-[#9B77F5]" />
        ) : (
          <Cpu className="w-3.5 h-3.5 text-[#5BF0B8]" />
        )}

        <span className="truncate max-w-[200px]">
          {isSwapping
            ? getStepProgressSummary()
            : activeModel
              ? activeModel.modelName
              : 'Модель не выбрана'}
        </span>

        {activeModel && !isSwapping && (
          <span className="text-[10px] px-1 py-0.2 rounded bg-[#1A2534] text-slate-400 border border-[#2B394E]">
            {activeModel.quantization}
          </span>
        )}

        {activeModel && !isSwapping && enabledLoraCount > 0 && (
          <span
            data-testid="status-bar-lora-badge"
            title={`Активно LoRA-адаптеров: ${enabledLoraCount}`}
            className="text-[10px] px-1.5 py-0.2 rounded bg-[#1E1635] text-[#C4B5FD] border border-[#9B77F5]/50 font-semibold"
          >
            +{enabledLoraCount} LoRA
          </span>
        )}

        <ChevronUp
          className={`w-3 h-3 text-slate-400 transition-transform ${isOpen ? 'rotate-180' : ''}`}
        />
      </button>

      {isOpen && (
        <div
          role="menu"
          aria-orientation="vertical"
          className="absolute bottom-9 right-0 w-80 bg-[#101722] border border-[#1E293B] rounded-lg shadow-2xl p-2 flex flex-col gap-1 z-50 animate-in fade-in slide-in-from-bottom-2 duration-150"
        >
          <div className="flex items-center justify-between px-2 py-1 border-b border-[#1E293B] mb-1">
            <span className="text-[10px] uppercase tracking-wider font-semibold text-slate-400">
              Локальный модельный ряд
            </span>
            <span className="text-[10px] text-slate-500 font-mono">AMD RX 580 (8GB)</span>
          </div>

          <div className="flex flex-col gap-1 max-h-64 overflow-y-auto pr-1">
            {models.length === 0 ? (
              <div className="px-3 py-4 text-center text-xs text-slate-400">
                Нет доступных моделей в каталоге
              </div>
            ) : (
              models.map((m) => {
                const isSelected = activeModel?.id === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    role="menuitem"
                    onClick={() => handleSelectModel(m)}
                    className={`flex items-center justify-between px-2.5 py-2 rounded text-left transition-colors border ${
                      isSelected
                        ? 'bg-[#152331] border-[#5BF0B8]/40 text-white'
                        : 'bg-[#131B26] border-transparent hover:border-[#223044] hover:bg-[#1A2536] text-slate-300'
                    }`}
                  >
                    <div className="flex flex-col gap-0.5 min-w-0 pr-2">
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-medium truncate">{m.modelName}</span>
                        {m.isEmbeddingModel && (
                          <span className="text-[9px] px-1 py-0.2 rounded bg-purple-950/70 text-purple-300 border border-purple-800/50">
                            RAG
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2 text-[10px] text-slate-400 font-mono">
                        <span>{m.quantization}</span>
                        <span>•</span>
                        <span>{m.memoryPlacement || `${m.nGpuLayers} слоев GPU`}</span>
                      </div>
                    </div>
                    {isSelected && (
                      <Check className="w-4 h-4 text-[#5BF0B8] shrink-0" aria-label="Активна" />
                    )}
                  </button>
                );
              })
            )}
          </div>

          {activeModel && (
            <div className="pt-1.5 mt-1 border-t border-[#1E293B]">
              <button
                type="button"
                onClick={handleUnload}
                className="w-full flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded text-xs font-mono text-rose-300 hover:text-rose-200 bg-rose-950/30 hover:bg-rose-950/60 border border-rose-900/40 transition-colors"
              >
                <PowerOff className="w-3.5 h-3.5" />
                <span>Выгрузить модель из VRAM</span>
              </button>
            </div>
          )}

          {onOpenAutoTuner && (
            <div className="pt-1.5 mt-1 border-t border-[#1E293B]">
              <button
                type="button"
                onClick={() => {
                  setIsOpen(false);
                  onOpenAutoTuner();
                }}
                className="w-full flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded text-xs font-mono text-[#5BF0B8] hover:text-white bg-[#142333] hover:bg-[#1A2E44] border border-[#5BF0B8]/30 transition-colors"
              >
                <Cpu className="w-3.5 h-3.5 text-[#5BF0B8]" />
                <span>Менеджер моделей и LoRA</span>
              </button>
            </div>
          )}

          {error && (
            <div className="px-2 py-1 text-[11px] text-rose-400 bg-rose-950/40 rounded border border-rose-900/50 mt-1">
              {error}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
