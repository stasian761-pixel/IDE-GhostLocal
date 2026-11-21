import { invoke } from '@tauri-apps/api/core';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  Cpu,
  HardDrive,
  Info,
  Layers,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Zap,
} from 'lucide-react';
import type React from 'react';
import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import type {
  ModelArchitectureSpecs,
  ModelPreset,
  SaveModelProfilePayload,
  VramSafetyStatus,
} from '../../core/ipc/types';

export const DEFAULT_MODEL_PRESETS: ModelPreset[] = [
  {
    id: 'qwen2.5-coder-7b',
    name: 'Qwen2.5-Coder-7B-Instruct (Q4_K_M)',
    filename: 'qwen2.5-coder-7b-instruct-q4_k_m.gguf',
    specs: {
      name: 'Qwen2.5-Coder-7B',
      totalLayers: 28,
      hiddenSize: 3584,
      numAttentionHeads: 28,
      numKvHeads: 4,
      weightSizeMb: 4400,
    },
    defaultLayers: 28,
    defaultContext: 16384,
    defaultQuant: 'q8_0',
    isRecommended: true,
    description: 'Рекомендуется для AMD RX 580 (100% GPU Offload, ~30-34 т/с)',
    expectedTps: '30-34 т/с',
  },
  {
    id: 'qwen2.5-coder-1.5b',
    name: 'Qwen2.5-Coder-1.5B-Instruct (Q8_0)',
    filename: 'qwen2.5-coder-1.5b-instruct-q8_0.gguf',
    specs: {
      name: 'Qwen2.5-Coder-1.5B',
      totalLayers: 28,
      hiddenSize: 1536,
      numAttentionHeads: 12,
      numKvHeads: 2,
      weightSizeMb: 1890,
    },
    defaultLayers: 28,
    defaultContext: 32768,
    defaultQuant: 'q8_0',
    isRecommended: false,
    description: 'Ультра-скорость и минимальная нагрузка VRAM (~65-75 т/с)',
    expectedTps: '65-75 т/с',
  },
  {
    id: 'qwen2.5-coder-14b',
    name: 'Qwen2.5-Coder-14B-Instruct (Q4_K_M)',
    filename: 'qwen2.5-coder-14b-instruct-q4_k_m.gguf',
    specs: {
      name: 'Qwen2.5-Coder-14B',
      totalLayers: 48,
      hiddenSize: 5120,
      numAttentionHeads: 40,
      numKvHeads: 8,
      weightSizeMb: 9200,
    },
    defaultLayers: 30,
    defaultContext: 16384,
    defaultQuant: 'q4_0',
    isRecommended: false,
    description: 'Тяжелая модель (Гибридный оффлоад: 30 GPU / 18 CPU, ~4-7 т/с)',
    expectedTps: '4-7 т/с',
  },
];

export interface VramCalculatorWidgetProps {
  detectedVramMb?: number;
  initialModelId?: string;
  onComplete?: (config: {
    modelId: string;
    modelName: string;
    layers: number;
    context: number;
    quant: string;
  }) => void;
  onBack?: () => void;
}

export const VramCalculatorWidget: React.FC<VramCalculatorWidgetProps> = ({
  detectedVramMb = 8192,
  initialModelId = 'qwen2.5-coder-7b',
  onComplete,
  onBack,
}) => {
  const [presets, setPresets] = useState<ModelPreset[]>(DEFAULT_MODEL_PRESETS);
  const [selectedModelId, setSelectedModelId] = useState<string>(initialModelId);
  const [layers, setLayers] = useState<number>(28);
  const [context, setContext] = useState<number>(16384);
  const [quant, setQuant] = useState<'q8_0' | 'q4_0' | 'f16'>('q8_0');
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const layersSliderId = useId();

  // Load presets from Rust core on mount if IPC is available
  useEffect(() => {
    let isMounted = true;
    invoke<ModelPreset[]>('cmd_get_model_presets')
      .then((data) => {
        if (isMounted && Array.isArray(data) && data.length > 0) {
          setPresets(data);
        }
      })
      .catch(() => {
        // Fallback to built-in presets in mock/preview mode
      });
    return () => {
      isMounted = false;
    };
  }, []);

  const activePreset = useMemo(() => {
    return presets.find((p) => p.id === selectedModelId) ?? presets[0];
  }, [presets, selectedModelId]);

  // Handle switching model preset
  const handleSelectModel = useCallback((preset: ModelPreset) => {
    setSelectedModelId(preset.id);
    setLayers(preset.defaultLayers);
    setContext(preset.defaultContext);
    setQuant(preset.defaultQuant as 'q8_0' | 'q4_0' | 'f16');
    setSaveError(null);
  }, []);

  // Pure local VRAM math calculation (< 1 ms latency) matching Rust core VramCalculator
  const vramBreakdown = useMemo(() => {
    const osReserveMb = 450;
    const scratchBufferMb = 250;
    const specs: ModelArchitectureSpecs = activePreset.specs;

    const boundedLayers = Math.min(layers, specs.totalLayers);
    const weightsMb =
      specs.totalLayers > 0
        ? Math.round((specs.weightSizeMb * boundedLayers) / specs.totalLayers)
        : 0;

    const headDim =
      specs.numAttentionHeads > 0 ? Math.floor(specs.hiddenSize / specs.numAttentionHeads) : 128;

    const bytesPerElement = quant === 'q4_0' ? 0.5625 : quant === 'q8_0' ? 1.0625 : 2.0;

    const kvBytesPerToken = 2.0 * boundedLayers * specs.numKvHeads * headDim * bytesPerElement;

    const kvMb = Math.round((kvBytesPerToken * context) / (1024 * 1024));
    const totalEstimatedMb = osReserveMb + weightsMb + kvMb + scratchBufferMb;
    const safetyMarginMb = detectedVramMb - totalEstimatedMb;

    let safetyStatus: VramSafetyStatus = 'safe';
    let isSafe = true;

    if (totalEstimatedMb <= 7000) {
      safetyStatus = 'safe';
      isSafe = true;
    } else if (totalEstimatedMb <= 7400) {
      safetyStatus = 'warning';
      isSafe = true;
    } else {
      safetyStatus = 'dangerOom';
      isSafe = false;
    }

    // Determine optimal layers for auto-tuning
    let optimalLayers = 0;
    for (let l = specs.totalLayers; l >= 0; l--) {
      const testWeights = Math.round((specs.weightSizeMb * l) / specs.totalLayers);
      const testKvBytes = 2.0 * l * specs.numKvHeads * headDim * bytesPerElement;
      const testKv = Math.round((testKvBytes * context) / (1024 * 1024));
      if (osReserveMb + testWeights + testKv + scratchBufferMb <= 7000) {
        optimalLayers = l;
        break;
      }
    }

    return {
      osReserveMb,
      scratchBufferMb,
      weightsMb,
      kvMb,
      totalEstimatedMb,
      safetyMarginMb,
      safetyStatus,
      isSafe,
      optimalLayers,
    };
  }, [activePreset, layers, context, quant, detectedVramMb]);

  // One-click quick fix actions for OOM Shield
  const handleAutoTuneLayers = useCallback(() => {
    setLayers(vramBreakdown.optimalLayers);
  }, [vramBreakdown.optimalLayers]);

  const handleCompressKvCache = useCallback(() => {
    setQuant('q4_0');
    if (context > 16384) {
      setContext(16384);
    }
  }, [context]);

  const handleResetTo7b = useCallback(() => {
    const p7b = presets.find((p) => p.id === 'qwen2.5-coder-7b') ?? presets[0];
    handleSelectModel(p7b);
  }, [presets, handleSelectModel]);

  const handleApply = async () => {
    if (!vramBreakdown.isSafe) return;

    setIsSaving(true);
    setSaveError(null);

    const payload: SaveModelProfilePayload = {
      modelId: activePreset.id,
      modelName: activePreset.name,
      ggufPath: `models/${activePreset.filename}`,
      parameterSize: activePreset.id.includes('14b')
        ? '14B'
        : activePreset.id.includes('1.5b')
          ? '1.5B'
          : '7B',
      quantization: quant.toUpperCase(),
      contextLength: context,
      nGpuLayers: layers,
    };

    try {
      await invoke('cmd_save_model_inference_profile', { payload });
      if (onComplete) {
        onComplete({
          modelId: activePreset.id,
          modelName: activePreset.name,
          layers,
          context,
          quant,
        });
      }
    } catch (err) {
      setSaveError(typeof err === 'string' ? err : 'Ошибка сохранения конфигурации');
    } finally {
      setIsSaving(false);
    }
  };

  const weightsPercent = Math.min(100, (vramBreakdown.weightsMb / detectedVramMb) * 100);
  const kvPercent = Math.min(100, (vramBreakdown.kvMb / detectedVramMb) * 100);
  const systemReservePercent = Math.min(
    100,
    ((vramBreakdown.osReserveMb + vramBreakdown.scratchBufferMb) / detectedVramMb) * 100,
  );
  const totalPercent = Math.min(100, (vramBreakdown.totalEstimatedMb / detectedVramMb) * 100);

  return (
    <section
      aria-label="Калькулятор VRAM и распределение слоев модели"
      className="flex flex-col gap-6"
    >
      {/* Step Header */}
      <div className="flex flex-col gap-1">
        <h2 className="text-base font-semibold text-[var(--foreground)] flex items-center gap-2">
          <Layers className="h-4 w-4 text-[var(--primary)]" />
          <span>Шаг 3: Выбор модели и калькулятор VRAM (TASK-007)</span>
        </h2>
        <p className="text-xs text-[var(--muted-foreground)]">
          Динамический расчет видеопамяти под AMD Radeon RX 580 (8192 МБ) и защита от сбоев драйвера
          (OOM Shield)
        </p>
      </div>

      {/* Model Selection Cards */}
      <div className="flex flex-col gap-2.5">
        <span className="text-xs font-semibold text-[var(--foreground)]">
          Доступные проверенные модели GGUF:
        </span>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {presets.map((preset) => {
            const isSelected = preset.id === selectedModelId;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => handleSelectModel(preset)}
                aria-pressed={isSelected}
                className={`flex flex-col gap-2 p-3.5 rounded-xl border text-left transition-all relative ${
                  isSelected
                    ? 'border-[var(--primary)] bg-[var(--primary)]/10 ring-1 ring-[var(--primary)]'
                    : 'border-[var(--border)] bg-[var(--card)] hover:border-[var(--border)]/80 hover:bg-[var(--card)]/80'
                }`}
              >
                {preset.isRecommended && (
                  <span className="absolute -top-2.5 right-3 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500 text-slate-950 shadow-sm flex items-center gap-1">
                    <Sparkles className="h-2.5 w-2.5" /> Рекомендуется
                  </span>
                )}
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-[var(--foreground)] truncate pr-2">
                    {preset.specs.name}
                  </span>
                  {isSelected && <Check className="h-3.5 w-3.5 text-[var(--primary)] shrink-0" />}
                </div>

                <p className="text-[11px] text-[var(--muted-foreground)] line-clamp-2">
                  {preset.description}
                </p>

                <div className="mt-auto flex items-center justify-between text-[10px] text-[var(--muted-foreground)] pt-2 border-t border-[var(--border)]/50">
                  <span className="flex items-center gap-1">
                    <HardDrive className="h-3 w-3" />
                    {(preset.specs.weightSizeMb / 1024).toFixed(1)} ГБ
                  </span>
                  <span className="flex items-center gap-1 font-mono text-[var(--primary)]">
                    <Zap className="h-3 w-3" />
                    {preset.expectedTps}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Interactive Controls Box */}
      <div className="flex flex-col gap-5 p-5 bg-[var(--card)] border border-[var(--border)] rounded-xl">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 border-b border-[var(--border)] pb-3">
          <div className="flex items-center gap-2">
            <Cpu className="h-4 w-4 text-[var(--primary)]" />
            <h3 className="text-sm font-semibold text-[var(--foreground)]">
              Конфигурация инференса: {activePreset.name}
            </h3>
          </div>

          {/* OOM Shield Badge */}
          <div>
            {vramBreakdown.safetyStatus === 'safe' && (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                <ShieldCheck className="h-3.5 w-3.5" /> OOM Shield: Безопасно
              </span>
            )}
            {vramBreakdown.safetyStatus === 'warning' && (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-amber-500/15 text-amber-400 border border-amber-500/30">
                <AlertTriangle className="h-3.5 w-3.5" /> OOM Shield: Высокая нагрузка VRAM
              </span>
            )}
            {vramBreakdown.safetyStatus === 'dangerOom' && (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-rose-500/15 text-rose-400 border border-rose-500/30 animate-pulse">
                <ShieldAlert className="h-3.5 w-3.5" /> OOM Shield: Переполнение VRAM!
              </span>
            )}
          </div>
        </div>

        {/* Multi-Segment VRAM Bar */}
        <div className="flex flex-col gap-2">
          <div className="flex justify-between items-center text-xs">
            <span className="text-[var(--muted-foreground)]">
              Использование видеопамяти:{' '}
              <strong className="text-[var(--foreground)] font-mono">
                {vramBreakdown.totalEstimatedMb} МБ
              </strong>{' '}
              из <span className="font-mono">{detectedVramMb} МБ</span>
            </span>
            <span
              className={`font-mono font-bold ${
                vramBreakdown.safetyStatus === 'dangerOom'
                  ? 'text-rose-400'
                  : vramBreakdown.safetyStatus === 'warning'
                    ? 'text-amber-400'
                    : 'text-[var(--primary)]'
              }`}
            >
              {totalPercent.toFixed(1)}%
            </span>
          </div>

          <div
            role="progressbar"
            tabIndex={0}
            aria-valuenow={vramBreakdown.totalEstimatedMb}
            aria-valuemin={0}
            aria-valuemax={detectedVramMb}
            aria-label="График распределения видеопамяти"
            className="h-3.5 w-full bg-[var(--background)] rounded-full overflow-hidden border border-[var(--border)] flex"
          >
            {/* Weights segment */}
            <div
              style={{ width: `${weightsPercent}%` }}
              className="h-full bg-indigo-500 transition-all duration-150"
              title={`Веса модели: ${vramBreakdown.weightsMb} МБ`}
            />
            {/* KV Cache segment */}
            <div
              style={{ width: `${kvPercent}%` }}
              className="h-full bg-purple-500 transition-all duration-150"
              title={`KV-кэш: ${vramBreakdown.kvMb} МБ`}
            />
            {/* System / DWM reserve segment */}
            <div
              style={{ width: `${systemReservePercent}%` }}
              className="h-full bg-slate-500 transition-all duration-150"
              title={`ОС DWM & Scratch: ${
                vramBreakdown.osReserveMb + vramBreakdown.scratchBufferMb
              } МБ`}
            />
          </div>

          {/* VRAM Breakdown Legend */}
          <div className="flex flex-wrap items-center gap-4 text-[11px] text-[var(--muted-foreground)] pt-1">
            <div className="flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-indigo-500" />
              <span>Веса модели: {vramBreakdown.weightsMb} МБ</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-purple-500" />
              <span>KV-кэш: {vramBreakdown.kvMb} МБ</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-slate-500" />
              <span>DWM & Scratch: 700 МБ</span>
            </div>
            <div className="flex items-center gap-1.5 ml-auto">
              <span className="text-[var(--muted-foreground)]">Запас безопасности:</span>
              <span
                className={`font-mono font-semibold ${
                  vramBreakdown.safetyMarginMb < 792 ? 'text-rose-400' : 'text-emerald-400'
                }`}
              >
                {vramBreakdown.safetyMarginMb} МБ
              </span>
            </div>
          </div>
        </div>

        {/* Offload Layers Slider */}
        <div className="flex flex-col gap-2">
          <div className="flex justify-between items-center text-xs">
            <label htmlFor={layersSliderId} className="font-medium text-[var(--foreground)]">
              Количество слоев на GPU (-ngl):
            </label>
            <span className="font-mono font-bold text-[var(--primary)] text-sm">
              {layers} из {activePreset.specs.totalLayers} слоев
            </span>
          </div>
          <input
            id={layersSliderId}
            type="range"
            min={0}
            max={activePreset.specs.totalLayers}
            value={layers}
            onChange={(e) => setLayers(Number(e.target.value))}
            aria-valuemin={0}
            aria-valuemax={activePreset.specs.totalLayers}
            aria-valuenow={layers}
            aria-label="Слайдер оффлоада слоев на видеокарту"
            className="w-full accent-[var(--primary)] cursor-pointer h-2 bg-[var(--background)] rounded-lg border border-[var(--border)]"
          />
          <div className="flex justify-between text-[10px] text-[var(--muted-foreground)]">
            <span>0 слоев (100% CPU)</span>
            {layers < activePreset.specs.totalLayers ? (
              <span className="text-amber-400">
                Гибридный режим: {layers} слоев GPU + {activePreset.specs.totalLayers - layers}{' '}
                слоев CPU
              </span>
            ) : (
              <span className="text-emerald-400">100% GPU Offload (Максимальная скорость)</span>
            )}
            <span>{activePreset.specs.totalLayers} слоев (Все)</span>
          </div>
        </div>

        {/* Context Window & KV Quantization Selectors */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-[var(--border)]">
          {/* Context Window Selector */}
          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-medium text-[var(--foreground)]">
              Контекстное окно (токенов):
            </span>
            <div className="flex gap-2">
              {[8192, 16384, 32768].map((ctx) => (
                <button
                  key={ctx}
                  type="button"
                  onClick={() => setContext(ctx)}
                  aria-pressed={context === ctx}
                  className={`flex-1 py-1.5 px-2 rounded-lg text-xs font-mono transition-colors border ${
                    context === ctx
                      ? 'bg-[var(--primary)] text-[var(--background)] font-bold border-[var(--primary)]'
                      : 'bg-[var(--background)] text-[var(--muted-foreground)] border-[var(--border)] hover:text-[var(--foreground)]'
                  }`}
                >
                  {ctx / 1024}k
                </button>
              ))}
            </div>
          </div>

          {/* KV Quantization Selector */}
          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-medium text-[var(--foreground)]">
              Квантование KV-кэша:
            </span>
            <div className="flex gap-2">
              {[
                { id: 'q8_0', label: 'q8_0 (Баланс)' },
                { id: 'q4_0', label: 'q4_0 (Компакт)' },
                { id: 'f16', label: 'f16 (Без сжатия)' },
              ].map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setQuant(item.id as 'q8_0' | 'q4_0' | 'f16')}
                  aria-pressed={quant === item.id}
                  className={`flex-1 py-1.5 px-1.5 rounded-lg text-xs font-mono transition-colors border text-center truncate ${
                    quant === item.id
                      ? 'bg-[var(--primary)] text-[var(--background)] font-bold border-[var(--primary)]'
                      : 'bg-[var(--background)] text-[var(--muted-foreground)] border-[var(--border)] hover:text-[var(--foreground)]'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* OOM Shield Warning & 1-Click Recovery Actions */}
        {vramBreakdown.safetyStatus === 'dangerOom' && (
          <div
            role="alert"
            className="flex flex-col gap-3 p-4 rounded-xl border border-rose-500/40 bg-rose-500/10 text-rose-200"
          >
            <div className="flex items-start gap-2.5">
              <ShieldAlert className="h-5 w-5 text-rose-400 shrink-0 mt-0.5" />
              <div>
                <h4 className="text-xs font-bold text-rose-300">
                  Внимание: Превышен безопасный лимит видеопамяти (7400 МБ)!
                </h4>
                <p className="text-[11px] text-rose-200/90 mt-0.5">
                  Запуск модели с текущими параметрами приведет к падению драйвера AMD Adrenalin
                  (TDR Timeout) и аварийному закрытию редактора. Выберите одно из решений в 1 клик:
                </p>
              </div>
            </div>

            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                onClick={handleAutoTuneLayers}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-500 hover:bg-rose-400 text-slate-950 font-semibold text-xs transition-colors"
              >
                <Zap className="h-3.5 w-3.5" />
                <span>Авто-подбор слоев ({vramBreakdown.optimalLayers} слоев)</span>
              </button>

              <button
                type="button"
                onClick={handleCompressKvCache}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-950 hover:bg-rose-900 border border-rose-500/40 text-rose-200 text-xs transition-colors"
              >
                <HardDrive className="h-3.5 w-3.5" />
                <span>Сжать KV-кэш (q4_0)</span>
              </button>

              <button
                type="button"
                onClick={handleResetTo7b}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-950 hover:bg-rose-900 border border-rose-500/40 text-rose-200 text-xs transition-colors"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Сбросить к 7B (Рекомендуется)</span>
              </button>
            </div>
          </div>
        )}

        {/* Save Error Notice */}
        {saveError && (
          <div
            role="alert"
            className="p-3 rounded-lg border border-rose-500/30 bg-rose-500/10 text-xs text-rose-300 flex items-center gap-2"
          >
            <Info className="h-4 w-4 shrink-0" />
            <span>{saveError}</span>
          </div>
        )}
      </div>

      {/* Footer Navigation Buttons */}
      <div className="flex items-center justify-between pt-2">
        {onBack ? (
          <button
            type="button"
            onClick={onBack}
            className="flex items-center gap-1.5 px-4 py-2 rounded-lg border border-[var(--border)] bg-[var(--card)] text-xs font-medium text-[var(--foreground)] hover:border-[var(--primary)] focus-visible:ring-1 focus-visible:ring-[var(--primary)]"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Назад</span>
          </button>
        ) : (
          <div />
        )}

        <button
          type="button"
          onClick={handleApply}
          disabled={!vramBreakdown.isSafe || isSaving}
          className="flex items-center gap-2 px-6 py-2.5 rounded-xl bg-[var(--primary)] hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed text-xs font-semibold text-[var(--background)] transition-all shadow-md focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
        >
          {isSaving ? (
            <>
              <RefreshCw className="h-4 w-4 animate-spin" />
              <span>Сохранение конфигурации...</span>
            </>
          ) : (
            <>
              <Sparkles className="h-4 w-4" />
              <span>Применить параметры и перейти к тесту</span>
            </>
          )}
        </button>
      </div>
    </section>
  );
};
