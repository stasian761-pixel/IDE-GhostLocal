import {
  AlertCircle,
  ArrowRightLeft,
  CheckCircle2,
  FilePlus2,
  FolderInput,
  FolderOpen,
  Layers,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import type React from 'react';
import { useEffect, useRef, useState } from 'react';
import type { LoraConvertResult, ModelLoraAdapter } from '../../core/ipc/types';
import { useModelRegistryStore } from '../../stores/modelRegistryStore';
import { LoraConverterPanel } from './LoraConverterPanel';
import { pickLoraFilesFromDisk } from './loraDialogs';

const EMPTY_LORAS: ModelLoraAdapter[] = [];

export interface ModelLoraSectionProps {
  modelId: string;
  modelName: string;
  modelGgufPath?: string;
  isActiveModel: boolean;
  onSafetensorsSelected?: (path: string) => void;
  triggerAttachCounter?: number;
  onAttachTriggered?: () => void;
}

function isSafetensorsPath(filePath: string): boolean {
  return filePath.trim().toLowerCase().endsWith('.safetensors');
}

interface ConversionSuccessBannerProps {
  message: string;
  onDismiss: () => void;
}

const ConversionSuccessBanner: React.FC<ConversionSuccessBannerProps> = ({
  message,
  onDismiss,
}) => (
  <output className="flex items-center gap-2 p-2.5 rounded-lg bg-emerald-950/35 border border-[#5BF0B8]/40 text-[#5BF0B8] text-xs">
    <CheckCircle2 className="w-4 h-4 shrink-0" />
    <span className="flex-1">{message}</span>
    <button
      type="button"
      onClick={onDismiss}
      aria-label="Скрыть уведомление о конвертации"
      className="p-1 rounded text-[#5BF0B8]/80 hover:text-[#5BF0B8] hover:bg-emerald-900/40 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5BF0B8]"
    >
      <X className="w-3.5 h-3.5" />
    </button>
  </output>
);

interface ManualLoraPathFormProps {
  disabled: boolean;
  modelGgufPath?: string;
  onSubmitPath: (path: string) => Promise<void>;
  onCancel: () => void;
}

const ManualLoraPathForm: React.FC<ManualLoraPathFormProps> = ({
  disabled,
  modelGgufPath,
  onSubmitPath,
  onCancel,
}) => {
  const [pathValue, setPathValue] = useState('');

  const handleBrowse = async () => {
    try {
      const picked = await pickLoraFilesFromDisk(pathValue.trim() || modelGgufPath || null);
      if (picked.length > 0) {
        setPathValue(picked[0]);
      }
    } catch {
      // Отмена или недоступность системного диалога
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = pathValue.trim();
    if (!trimmed) return;
    await onSubmitPath(trimmed);
    setPathValue('');
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="flex flex-wrap items-center gap-2 p-2.5 rounded-lg bg-[#0E141C] border border-[#223044]"
    >
      <input
        type="text"
        value={pathValue}
        onChange={(e) => setPathValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') onCancel();
        }}
        placeholder="Путь к файлу адаптера (.gguf)..."
        aria-label="Путь к файлу LoRA-адаптера"
        disabled={disabled}
        className="flex-1 min-w-[200px] px-2.5 py-1.5 rounded bg-[#131B26] border border-[#223044] text-xs font-mono text-slate-100 placeholder:text-slate-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5BF0B8]"
      />
      <button
        type="button"
        onClick={() => void handleBrowse()}
        disabled={disabled}
        aria-label="Обзор файлов LoRA на диске"
        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded text-xs font-medium bg-[#141D2B] hover:bg-[#1C283B] text-slate-200 border border-[#243449] transition-colors disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5BF0B8]"
      >
        <FolderOpen className="w-3.5 h-3.5" aria-hidden="true" />
        <span>Обзор…</span>
      </button>
      <button
        type="submit"
        disabled={disabled || !pathValue.trim()}
        className="px-3 py-1.5 rounded text-xs font-medium bg-[#1D3043] hover:bg-[#253D56] text-[#5BF0B8] border border-[#5BF0B8]/40 transition-colors disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5BF0B8]"
      >
        Добавить
      </button>
      <button
        type="button"
        onClick={onCancel}
        aria-label="Отменить ручной ввод пути"
        className="px-2.5 py-1.5 rounded text-xs text-slate-400 hover:text-slate-100 hover:bg-[#1A2534] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5BF0B8]"
      >
        Отмена
      </button>
    </form>
  );
};

interface LoraAdapterRowProps {
  adapter: ModelLoraAdapter;
  disabled: boolean;
  onToggleEnabled: (adapterId: string, isEnabled: boolean) => void;
  onChangeScale: (adapterId: string, scale: number) => void;
  onRemove: (adapterId: string) => void;
}

const LoraAdapterRow: React.FC<LoraAdapterRowProps> = ({
  adapter,
  disabled,
  onToggleEnabled,
  onChangeScale,
  onRemove,
}) => {
  const sizeLabel = adapter.fileSizeMb != null ? `~${adapter.fileSizeMb} МБ` : 'Размер неизвестен';

  return (
    <div
      className={`flex flex-wrap items-center justify-between gap-3 px-3 py-2.5 rounded-lg border transition-colors ${
        adapter.isEnabled
          ? 'bg-[#131D2B] border-[#243449]'
          : 'bg-[#101722] border-[#1A2534] opacity-70'
      }`}
    >
      <div className="flex items-center gap-2.5 min-w-0 flex-1">
        <input
          type="checkbox"
          checked={adapter.isEnabled}
          disabled={disabled}
          onChange={(e) => onToggleEnabled(adapter.id, e.target.checked)}
          aria-label={`Включить или отключить адаптер ${adapter.displayName}`}
          className="h-4 w-4 rounded accent-[#5BF0B8] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5BF0B8]"
        />
        <div className="flex flex-col min-w-0">
          <div className="flex items-center gap-2">
            <span className="text-xs font-medium text-slate-100 truncate">
              {adapter.displayName}
            </span>
            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[#1A2534] text-slate-300 border border-[#2B394E] shrink-0">
              {sizeLabel}
            </span>
          </div>
          <span
            className="text-[10px] font-mono text-slate-400 truncate"
            title={adapter.loraGgufPath}
          >
            {adapter.loraGgufPath}
          </span>
        </div>
      </div>

      <div className="flex items-center gap-3 shrink-0">
        <label className="flex items-center gap-2 text-[11px] font-mono text-slate-300">
          <span className="text-slate-400">Вес:</span>
          <input
            type="range"
            min={0}
            max={2}
            step={0.05}
            value={adapter.scale}
            disabled={disabled}
            onChange={(e) => onChangeScale(adapter.id, Number.parseFloat(e.target.value))}
            aria-label={`Вес адаптера ${adapter.displayName}`}
            className="w-24 accent-[#9B77F5] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5BF0B8]"
          />
          <span className="w-9 text-right text-[#5BF0B8] font-semibold">
            {adapter.scale.toFixed(2)}
          </span>
        </label>

        <button
          type="button"
          onClick={() => onRemove(adapter.id)}
          disabled={disabled}
          aria-label={`Удалить адаптер ${adapter.displayName}`}
          title="Удалить адаптер"
          className="p-1.5 rounded text-slate-400 hover:text-rose-400 hover:bg-rose-950/40 transition-colors disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5BF0B8]"
        >
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
};

export const ModelLoraSection: React.FC<ModelLoraSectionProps> = ({
  modelId,
  modelName,
  modelGgufPath,
  isActiveModel,
  onSafetensorsSelected,
  triggerAttachCounter = 0,
  onAttachTriggered,
}) => {
  const adapters = useModelRegistryStore((s) => s.lorasByModel[modelId] ?? EMPTY_LORAS);
  const loraLoading = useModelRegistryStore((s) => s.loraLoading);
  const loraError = useModelRegistryStore((s) => s.loraError);
  const isSwapping = useModelRegistryStore((s) => s.isSwapping);
  const fetchModelLoras = useModelRegistryStore((s) => s.fetchModelLoras);
  const attachLoraAdapter = useModelRegistryStore((s) => s.attachLoraAdapter);
  const updateLoraAdapter = useModelRegistryStore((s) => s.updateLoraAdapter);
  const removeLoraAdapter = useModelRegistryStore((s) => s.removeLoraAdapter);
  const applyLoraHotSwap = useModelRegistryStore((s) => s.applyLoraHotSwap);
  const clearLoraError = useModelRegistryStore((s) => s.clearLoraError);

  const [converterPath, setConverterPath] = useState<string | null>(null);
  const [conversionNotice, setConversionNotice] = useState<string | null>(null);
  const [showManualInput, setShowManualInput] = useState(false);
  const lastAttachTriggerRef = useRef(0);
  const pickLoraRef = useRef<() => Promise<void>>(async () => {});

  useEffect(() => {
    void fetchModelLoras(modelId);
  }, [modelId, fetchModelLoras]);

  const handleCandidatePath = async (selectedPath: string) => {
    if (isSafetensorsPath(selectedPath)) {
      setConversionNotice(null);
      setConverterPath(selectedPath);
      onSafetensorsSelected?.(selectedPath);
      return;
    }
    await attachLoraAdapter({ modelId, loraGgufPath: selectedPath, scale: 1.0 });
  };

  const handlePickLoraFile = async () => {
    clearLoraError();
    try {
      const picked = await pickLoraFilesFromDisk(modelGgufPath ?? null);
      if (picked.length === 0) {
        return;
      }
      for (const filePath of picked) {
        await handleCandidatePath(filePath);
      }
    } catch {
      setShowManualInput(true);
    }
  };

  pickLoraRef.current = handlePickLoraFile;

  useEffect(() => {
    if (triggerAttachCounter > 0 && triggerAttachCounter !== lastAttachTriggerRef.current) {
      lastAttachTriggerRef.current = triggerAttachCounter;
      onAttachTriggered?.();
      void pickLoraRef.current();
    }
  }, [triggerAttachCounter, onAttachTriggered]);

  const handleImportSafetensors = async () => {
    clearLoraError();
    setConversionNotice(null);
    try {
      const picked = await pickLoraFilesFromDisk(modelGgufPath ?? null);
      if (picked.length > 0) {
        setConverterPath(picked[0]);
        onSafetensorsSelected?.(picked[0]);
        return;
      }
      setConverterPath('');
    } catch {
      setConverterPath('');
    }
  };

  const handleLoraConverted = (result: LoraConvertResult) => {
    setConverterPath(null);
    const sizeText = result.fileSizeMb != null ? ` (~${result.fileSizeMb} МБ)` : '';
    const attachText = result.attachedAdapter ? ' и подключён к модели' : '';
    setConversionNotice(`LoRA-адаптер сконвертирован в GGUF${sizeText}${attachText}.`);
    void fetchModelLoras(modelId);
  };

  const enabledCount = adapters.filter((a) => a.isEnabled).length;
  const controlsDisabled = isSwapping || loraLoading;

  return (
    <section
      aria-label={`LoRA-адаптеры для модели ${modelName}`}
      className="flex flex-col gap-3 p-3.5 rounded-lg bg-[#101722] border border-[#1E2B3E]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Layers className="w-4 h-4 text-[#9B77F5]" />
          <h4 className="text-xs font-semibold text-slate-100">
            Подключённые LoRA-адаптеры (.gguf)
          </h4>
          <span className="text-[10px] font-mono px-1.5 py-0.5 rounded-full bg-[#1E1635] text-[#C4B5FD] border border-[#9B77F5]/40">
            {enabledCount}/{adapters.length}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowManualInput((prev) => !prev)}
            disabled={controlsDisabled}
            aria-label="Ввести путь к LoRA вручную"
            className="flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-medium bg-[#141D2B] hover:bg-[#1C283B] text-slate-300 border border-[#243449] transition-colors disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5BF0B8]"
          >
            <FolderInput className="w-3.5 h-3.5" />
            <span>Ввести путь</span>
          </button>

          <button
            type="button"
            onClick={() => void handleImportSafetensors()}
            disabled={controlsDisabled}
            className="flex items-center gap-1.5 px-2.5 py-1 rounded text-[11px] font-medium bg-[#1E1635] hover:bg-[#2B204C] text-[#C4B5FD] border border-[#9B77F5]/45 transition-colors disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5BF0B8]"
          >
            <ArrowRightLeft className="w-3.5 h-3.5" />
            <span>Импорт из Safetensors</span>
          </button>

          <button
            type="button"
            onClick={() => void handlePickLoraFile()}
            disabled={controlsDisabled}
            aria-label="Добавить LoRA (.gguf) с диска"
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[var(--primary)] text-[var(--primary-foreground)] hover:opacity-90 shadow-sm transition-opacity disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
          >
            <FilePlus2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>+ Добавить LoRA с диска</span>
          </button>
        </div>
      </div>

      {showManualInput && (
        <ManualLoraPathForm
          disabled={controlsDisabled}
          modelGgufPath={modelGgufPath}
          onSubmitPath={async (path) => {
            await handleCandidatePath(path);
            setShowManualInput(false);
          }}
          onCancel={() => setShowManualInput(false)}
        />
      )}

      {converterPath !== null && (
        <LoraConverterPanel
          modelId={modelId}
          initialPath={converterPath}
          modelGgufPath={modelGgufPath}
          onClose={() => setConverterPath(null)}
          onConverted={handleLoraConverted}
        />
      )}

      {conversionNotice && (
        <ConversionSuccessBanner
          message={conversionNotice}
          onDismiss={() => setConversionNotice(null)}
        />
      )}

      {loraError && (
        <div
          role="alert"
          className="flex flex-wrap items-center gap-2 p-2.5 rounded-lg bg-rose-950/40 border border-rose-900/60 text-rose-300 text-xs"
        >
          <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
          <span className="flex-1">{loraError}</span>
          <button
            type="button"
            onClick={() => void handlePickLoraFile()}
            disabled={controlsDisabled}
            aria-label="Выбрать файл с диска"
            className="inline-flex items-center gap-1 shrink-0 px-2.5 py-1 rounded text-[11px] font-semibold bg-[var(--primary)] text-[var(--primary-foreground)] hover:opacity-90 transition-opacity disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
          >
            <FolderOpen className="w-3 h-3" aria-hidden="true" />
            <span>Выбрать файл с диска</span>
          </button>
          <button
            type="button"
            onClick={clearLoraError}
            aria-label="Закрыть ошибку LoRA"
            className="text-[11px] underline hover:text-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5BF0B8]"
          >
            Закрыть
          </button>
        </div>
      )}

      {adapters.length === 0 ? (
        <p className="text-xs text-slate-400 py-2 px-1">
          LoRA-адаптеры не подключены. Прикрепите один или несколько файлов{' '}
          <span className="font-mono text-slate-300">.gguf</span>, чтобы изменить поведение модели
          без пересборки базовых весов.
        </p>
      ) : (
        <div className="flex flex-col gap-2">
          {adapters.map((adapter) => (
            <LoraAdapterRow
              key={adapter.id}
              adapter={adapter}
              disabled={controlsDisabled}
              onToggleEnabled={(adapterId, isEnabled) => {
                void updateLoraAdapter({ modelId, adapterId, isEnabled });
              }}
              onChangeScale={(adapterId, scale) => {
                void updateLoraAdapter({ modelId, adapterId, scale });
              }}
              onRemove={(adapterId) => {
                void removeLoraAdapter(modelId, adapterId);
              }}
            />
          ))}
        </div>
      )}

      <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#1A2534]">
        <span className="text-[11px] text-slate-400">
          {isActiveModel
            ? 'Изменения применятся после перезапуска sidecar с флагами --lora-scaled.'
            : 'Применение активирует эту модель вместе с включёнными LoRA-адаптерами.'}
        </span>
        <button
          type="button"
          onClick={() => void applyLoraHotSwap(modelId)}
          disabled={controlsDisabled}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-medium bg-[#1E1635] hover:bg-[#2B204C] text-[#C4B5FD] border border-[#9B77F5]/50 transition-colors disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5BF0B8]"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isSwapping ? 'animate-spin' : ''}`} />
          <span>Применить (Hot-Swap)</span>
        </button>
      </div>
    </section>
  );
};
