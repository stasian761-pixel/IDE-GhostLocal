import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import {
  AlertCircle,
  ArrowRightLeft,
  CheckCircle2,
  FilePlus2,
  FolderOpen,
  Loader2,
  ShieldCheck,
  ShieldQuestion,
  X,
} from 'lucide-react';
import type React from 'react';
import { useEffect, useState } from 'react';
import type {
  LoraConvertProgressEvent,
  LoraConvertRequest,
  LoraConvertResult,
  LoraOutType,
  PeftLoraMetadata,
} from '../../core/ipc/types';
import { pickFolderFromDisk, pickLoraFilesFromDisk } from './loraDialogs';

type BaseConfigSource = 'none' | 'hf_consent' | 'local_dir';

const MAX_LOG_LINES = 6;

export interface LoraConverterPanelProps {
  modelId: string;
  initialPath: string;
  modelGgufPath?: string;
  onClose: () => void;
  onConverted: (result: LoraConvertResult) => void;
}

function formatErrorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  return String(err);
}

function canStartConversion(
  metadata: PeftLoraMetadata | null,
  configSource: BaseConfigSource,
  customBaseConfigDir: string,
  isInspecting: boolean,
  isConverting: boolean,
): boolean {
  if (!metadata || isInspecting || isConverting) return false;
  if (metadata.hasLocalBaseConfig) return true;
  if (configSource === 'hf_consent') return true;
  if (configSource === 'local_dir') return customBaseConfigDir.trim().length > 0;
  return false;
}

function buildConvertRequest(params: {
  peftPath: string;
  outtype: LoraOutType;
  hasLocalBaseConfig: boolean;
  configSource: BaseConfigSource;
  customBaseConfigDir: string;
  attachAfterConvert: boolean;
  modelId: string;
}): LoraConvertRequest {
  const useLocalDir = !params.hasLocalBaseConfig && params.configSource === 'local_dir';
  const allowHf = !params.hasLocalBaseConfig && params.configSource === 'hf_consent';

  return {
    peftPath: params.peftPath.trim(),
    outputGgufPath: null,
    outtype: params.outtype,
    customBaseConfigDir: useLocalDir ? params.customBaseConfigDir.trim() : null,
    allowHfConfigDownload: allowHf,
    attachToModelId: params.attachAfterConvert ? params.modelId : null,
    displayName: null,
    scale: 1.0,
  };
}

function usePeftInspection(activePath: string) {
  const [metadata, setMetadata] = useState<PeftLoraMetadata | null>(null);
  const [isInspecting, setIsInspecting] = useState(false);
  const [inspectError, setInspectError] = useState<string | null>(null);

  useEffect(() => {
    const trimmed = activePath.trim();
    if (!trimmed) {
      setMetadata(null);
      setInspectError(null);
      setIsInspecting(false);
      return;
    }

    let isCancelled = false;
    setIsInspecting(true);
    setInspectError(null);
    setMetadata(null);

    invoke<PeftLoraMetadata>('cmd_inspect_peft_lora', { path: trimmed })
      .then((result) => {
        if (!isCancelled) setMetadata(result);
      })
      .catch((err: unknown) => {
        if (!isCancelled)
          setInspectError(`Ошибка анализа PEFT-адаптера: ${formatErrorMessage(err)}`);
      })
      .finally(() => {
        if (!isCancelled) setIsInspecting(false);
      });

    return () => {
      isCancelled = true;
    };
  }, [activePath]);

  return { metadata, isInspecting, inspectError };
}

function useLoraConvertProgress() {
  const [percent, setPercent] = useState(0);
  const [stage, setStage] = useState('');
  const [logLines, setLogLines] = useState<string[]>([]);

  useEffect(() => {
    let isActive = true;
    let unlistenFn: (() => void) | null = null;

    const subscribe = async () => {
      try {
        const unlisten = await listen<LoraConvertProgressEvent>(
          'lora-convert-progress',
          (event) => {
            if (!isActive) return;
            const payload = event.payload;
            setPercent(Math.max(0, Math.min(100, payload.percent)));
            setStage(payload.stage);
            if (payload.line.trim().length > 0) {
              setLogLines((prev) => [...prev.slice(-(MAX_LOG_LINES - 1)), payload.line]);
            }
          },
        );
        if (isActive) {
          unlistenFn = unlisten;
        } else {
          unlisten();
        }
      } catch {
        // Non-Tauri browser environment fallback
      }
    };

    void subscribe();
    return () => {
      isActive = false;
      unlistenFn?.();
    };
  }, []);

  const resetProgress = () => {
    setPercent(0);
    setStage('');
    setLogLines([]);
  };

  return { percent, stage, logLines, resetProgress };
}

interface PeftMetadataSummaryProps {
  metadata: PeftLoraMetadata;
}

const PeftMetadataSummary: React.FC<PeftMetadataSummaryProps> = ({ metadata }) => (
  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 p-2.5 rounded-lg bg-[#0E141C] border border-[#223044] text-xs">
    <div className="col-span-2 sm:col-span-4 flex flex-col gap-0.5">
      <span className="text-[10px] uppercase tracking-wider text-slate-400">Базовая модель</span>
      <span className="font-mono text-slate-100 truncate" title={metadata.baseModelNameOrPath}>
        {metadata.baseModelNameOrPath}
      </span>
    </div>
    <div className="flex flex-col gap-0.5">
      <span className="text-[10px] text-slate-400">Ранг (r)</span>
      <span className="font-mono font-semibold text-[#5BF0B8]">{metadata.r}</span>
    </div>
    <div className="flex flex-col gap-0.5">
      <span className="text-[10px] text-slate-400">lora_alpha</span>
      <span className="font-mono font-semibold text-[#9B77F5]">{metadata.loraAlpha}</span>
    </div>
    <div className="flex flex-col gap-0.5">
      <span className="text-[10px] text-slate-400">Размер весов</span>
      <span className="font-mono text-slate-200">~{metadata.weightsSizeMb} МБ</span>
    </div>
    <div className="flex flex-col gap-0.5">
      <span className="text-[10px] text-slate-400">Тип PEFT</span>
      <span className="font-mono text-slate-200">{metadata.peftType}</span>
    </div>
  </div>
);

interface BaseConfigSourceSectionProps {
  metadata: PeftLoraMetadata;
  configSource: BaseConfigSource;
  customBaseConfigDir: string;
  disabled: boolean;
  onSelectSource: (source: BaseConfigSource) => void;
  onChangeCustomDir: (dir: string) => void;
  onPickCustomDir: () => void;
}

const BaseConfigSourceSection: React.FC<BaseConfigSourceSectionProps> = ({
  metadata,
  configSource,
  customBaseConfigDir,
  disabled,
  onSelectSource,
  onChangeCustomDir,
  onPickCustomDir,
}) => {
  if (metadata.hasLocalBaseConfig) {
    return (
      <div className="flex items-start gap-2 p-2.5 rounded-lg bg-emerald-950/30 border border-[#5BF0B8]/40 text-xs">
        <ShieldCheck className="w-4 h-4 shrink-0 text-[#5BF0B8] mt-0.5" />
        <div className="flex flex-col gap-0.5 min-w-0">
          <span className="font-medium text-[#5BF0B8]">
            Локальный конфиг базовой модели найден (100% офлайн)
          </span>
          <span
            className="text-[10px] font-mono text-slate-400 truncate"
            title={metadata.localBaseConfigDir}
          >
            {metadata.localBaseConfigDir}
          </span>
        </div>
      </div>
    );
  }

  return (
    <fieldset
      disabled={disabled}
      className="flex flex-col gap-2 p-2.5 rounded-lg bg-[#0E141C] border border-amber-500/40"
    >
      <legend className="flex items-center gap-1.5 px-1 text-[11px] font-medium text-amber-200">
        <ShieldQuestion className="w-3.5 h-3.5 text-amber-400" />
        <span>Источник config.json базовой модели (Air-Gapped Shield)</span>
      </legend>

      <label className="flex items-start gap-2 text-xs text-slate-200 cursor-pointer">
        <input
          type="radio"
          name="lora-base-config-source"
          value="hf_consent"
          checked={configSource === 'hf_consent'}
          onChange={() => onSelectSource('hf_consent')}
          className="mt-0.5 accent-[#9B77F5] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5BF0B8]"
        />
        <span>Разрешить разовую загрузку JSON-конфига (~15 КБ) с Hugging Face (Consent Gate)</span>
      </label>

      <label className="flex items-start gap-2 text-xs text-slate-200 cursor-pointer">
        <input
          type="radio"
          name="lora-base-config-source"
          value="local_dir"
          checked={configSource === 'local_dir'}
          onChange={() => onSelectSource('local_dir')}
          className="mt-0.5 accent-[#5BF0B8] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5BF0B8]"
        />
        <span>Указать локальную папку с config.json (100% офлайн)</span>
      </label>

      {configSource === 'local_dir' && (
        <div className="mt-1 flex flex-wrap items-center gap-2">
          <input
            type="text"
            value={customBaseConfigDir}
            onChange={(e) => onChangeCustomDir(e.target.value)}
            placeholder="Путь к локальной папке с config.json..."
            aria-label="Локальная папка с config.json"
            className="flex-1 min-w-[200px] px-2.5 py-1.5 rounded bg-[#131B26] border border-[#243449] text-xs font-mono text-slate-100 placeholder:text-slate-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5BF0B8]"
          />
          <button
            type="button"
            onClick={onPickCustomDir}
            disabled={disabled}
            aria-label="Выбрать папку с config.json"
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded text-xs font-medium bg-[#141D2B] hover:bg-[#1C283B] text-slate-200 border border-[#243449] transition-colors disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5BF0B8]"
          >
            <FolderOpen className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Выбрать папку…</span>
          </button>
        </div>
      )}
    </fieldset>
  );
};

interface ConversionProgressViewProps {
  percent: number;
  stage: string;
  logLines: string[];
}

const ConversionProgressView: React.FC<ConversionProgressViewProps> = ({
  percent,
  stage,
  logLines,
}) => (
  <div className="flex flex-col gap-2 p-2.5 rounded-lg bg-[#0E141C] border border-[#243449]">
    <div className="flex items-center justify-between text-[11px]">
      <span className="flex items-center gap-1.5 text-slate-200 font-medium">
        <Loader2 className="w-3.5 h-3.5 animate-spin text-[#5BF0B8]" />
        <span>Конвертация в GGUF{stage ? ` (${stage})` : ''}...</span>
      </span>
      <span className="font-mono text-[#5BF0B8] font-semibold">{percent}%</span>
    </div>
    <div
      role="progressbar"
      tabIndex={0}
      aria-label="Прогресс конвертации LoRA"
      aria-valuenow={percent}
      aria-valuemin={0}
      aria-valuemax={100}
      className="h-1.5 w-full rounded-full bg-[#1A2534] overflow-hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5BF0B8]"
    >
      <div
        className="h-full bg-gradient-to-r from-[#5BF0B8] to-[#9B77F5] transition-all duration-200"
        style={{ width: `${percent}%` }}
      />
    </div>
    {logLines.length > 0 && (
      <div
        aria-live="polite"
        className="flex flex-col gap-0.5 max-h-24 overflow-y-auto rounded bg-[#131B26] border border-[#1E2B3E] px-2 py-1.5 font-mono text-[10px] text-slate-300"
      >
        {logLines.map((line, index) => (
          <span key={`${index}-${line}`} className="truncate">
            {line}
          </span>
        ))}
      </div>
    )}
  </div>
);

interface PeftPathInputRowProps {
  draftPath: string;
  disabled: boolean;
  onChangeDraft: (value: string) => void;
  onInspect: () => void;
  onPickFile: () => void;
  onPickFolder: () => void;
}

const PeftPathInputRow: React.FC<PeftPathInputRowProps> = ({
  draftPath,
  disabled,
  onChangeDraft,
  onInspect,
  onPickFile,
  onPickFolder,
}) => (
  <div className="flex flex-wrap items-center gap-2">
    <input
      type="text"
      value={draftPath}
      onChange={(e) => onChangeDraft(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          onInspect();
        }
      }}
      placeholder="Путь к папке PEFT LoRA или файлу .safetensors..."
      aria-label="Путь к адаптеру Safetensors"
      disabled={disabled}
      className="flex-1 min-w-[200px] px-2.5 py-1.5 rounded bg-[#0E141C] border border-[#243449] text-xs font-mono text-slate-100 placeholder:text-slate-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5BF0B8]"
    />
    <button
      type="button"
      onClick={onPickFile}
      disabled={disabled}
      aria-label="Выбрать файл адаптера (.safetensors или .gguf)"
      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded text-xs font-medium bg-[#141D2B] hover:bg-[#1C283B] text-slate-200 border border-[#243449] transition-colors disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5BF0B8]"
    >
      <FilePlus2 className="w-3.5 h-3.5" aria-hidden="true" />
      <span>Выбрать файл…</span>
    </button>
    <button
      type="button"
      onClick={onPickFolder}
      disabled={disabled}
      aria-label="Выбрать папку PEFT-адаптера"
      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded text-xs font-medium bg-[#141D2B] hover:bg-[#1C283B] text-slate-200 border border-[#243449] transition-colors disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5BF0B8]"
    >
      <FolderOpen className="w-3.5 h-3.5" aria-hidden="true" />
      <span>Выбрать папку…</span>
    </button>
    <button
      type="button"
      onClick={onInspect}
      disabled={disabled || draftPath.trim().length === 0}
      className="px-2.5 py-1.5 rounded text-xs font-medium bg-[#141D2B] hover:bg-[#1C283B] text-slate-200 border border-[#243449] transition-colors disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5BF0B8]"
    >
      Проверить
    </button>
  </div>
);

export const LoraConverterPanel: React.FC<LoraConverterPanelProps> = ({
  modelId,
  initialPath,
  modelGgufPath,
  onClose,
  onConverted,
}) => {
  const [draftPath, setDraftPath] = useState(initialPath);
  const [activePath, setActivePath] = useState(initialPath);
  const [outtype, setOuttype] = useState<LoraOutType>('f16');
  const [configSource, setConfigSource] = useState<BaseConfigSource>('none');
  const [customBaseConfigDir, setCustomBaseConfigDir] = useState('');
  const [attachAfterConvert, setAttachAfterConvert] = useState(true);
  const [isConverting, setIsConverting] = useState(false);
  const [convertError, setConvertError] = useState<string | null>(null);
  const [consentNotice, setConsentNotice] = useState<string | null>(null);

  const { metadata, isInspecting, inspectError } = usePeftInspection(activePath);
  const { percent, stage, logLines, resetProgress } = useLoraConvertProgress();

  useEffect(() => {
    setDraftPath(initialPath);
    setActivePath(initialPath);
    setConfigSource('none');
    setConvertError(null);
    setConsentNotice(null);
  }, [initialPath]);

  const applySelectedPeftPath = (selectedPath: string) => {
    setDraftPath(selectedPath);
    setConfigSource('none');
    setConvertError(null);
    setConsentNotice(null);
    setActivePath(selectedPath.trim());
  };

  const handlePickPeftFile = async () => {
    try {
      const picked = await pickLoraFilesFromDisk(draftPath.trim() || modelGgufPath || null);
      if (picked.length > 0) {
        applySelectedPeftPath(picked[0]);
      }
    } catch {
      // Отмена системного диалога
    }
  };

  const handlePickPeftFolder = async () => {
    try {
      const folder = await pickFolderFromDisk();
      if (folder) {
        applySelectedPeftPath(folder);
      }
    } catch {
      // Отмена системного диалога
    }
  };

  const handlePickBaseConfigFolder = async () => {
    try {
      const folder = await pickFolderFromDisk();
      if (folder) {
        setCustomBaseConfigDir(folder);
      }
    } catch {
      // Отмена системного диалога
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLElement>) => {
    if (e.key === 'Escape' && !isConverting) {
      e.stopPropagation();
      onClose();
    }
  };

  const handleConvert = async () => {
    if (!metadata) return;
    setConvertError(null);
    setConsentNotice(null);
    resetProgress();
    setIsConverting(true);

    const request = buildConvertRequest({
      peftPath: activePath,
      outtype,
      hasLocalBaseConfig: metadata.hasLocalBaseConfig,
      configSource,
      customBaseConfigDir,
      attachAfterConvert,
      modelId,
    });

    try {
      const result = await invoke<LoraConvertResult>('cmd_convert_lora_safetensors_to_gguf', {
        request,
      });
      if (result.status === 'needs_consent') {
        const repo = result.consentRepoId ?? metadata.baseModelNameOrPath;
        setConsentNotice(
          `Требуется одобрение Consent Gate для загрузки config.json из ${repo}. Выберите загрузку с Hugging Face или укажите локальную папку.`,
        );
        return;
      }
      onConverted(result);
    } catch (err: unknown) {
      setConvertError(`Ошибка конвертации LoRA: ${formatErrorMessage(err)}`);
    } finally {
      setIsConverting(false);
    }
  };

  const isConvertReady = canStartConversion(
    metadata,
    configSource,
    customBaseConfigDir,
    isInspecting,
    isConverting,
  );

  return (
    <section
      aria-label="Конвертация LoRA в GGUF"
      onKeyDown={handleKeyDown}
      className="flex flex-col gap-3 p-3.5 rounded-lg bg-[#131C29] border border-[#9B77F5]/45 text-slate-100"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ArrowRightLeft className="w-4 h-4 text-[#5BF0B8]" />
          <h5 className="text-xs font-semibold text-slate-100">
            Конвертация LoRA (.safetensors → .gguf)
          </h5>
        </div>
        <button
          type="button"
          onClick={onClose}
          disabled={isConverting}
          aria-label="Закрыть мастер конвертации LoRA"
          className="p-1 rounded text-slate-400 hover:text-slate-100 hover:bg-[#1E2B3E] transition-colors disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5BF0B8]"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      <PeftPathInputRow
        draftPath={draftPath}
        disabled={isConverting}
        onChangeDraft={setDraftPath}
        onPickFile={() => void handlePickPeftFile()}
        onPickFolder={() => void handlePickPeftFolder()}
        onInspect={() => applySelectedPeftPath(draftPath)}
      />

      {isInspecting && (
        <div className="flex items-center gap-2 text-xs text-slate-300 py-1">
          <Loader2 className="w-3.5 h-3.5 animate-spin text-[#5BF0B8]" />
          <span>Анализ PEFT-адаптера и проверка локального кэша...</span>
        </div>
      )}

      {inspectError && (
        <div
          role="alert"
          className="flex items-start gap-2 p-2.5 rounded-lg bg-rose-950/40 border border-rose-800/60 text-rose-200 text-xs"
        >
          <AlertCircle className="w-4 h-4 shrink-0 text-rose-400 mt-0.5" />
          <span>{inspectError}</span>
        </div>
      )}

      {metadata && (
        <>
          <PeftMetadataSummary metadata={metadata} />

          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2 text-xs text-slate-300">
              <span>Точность:</span>
              <select
                value={outtype}
                disabled={isConverting}
                onChange={(e) => setOuttype(e.target.value as LoraOutType)}
                aria-label="Точность конвертации"
                className="px-2.5 py-1 rounded bg-[#0E141C] border border-[#243449] text-xs font-mono text-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5BF0B8]"
              >
                <option value="f16">F16 — рекомендуется</option>
                <option value="bf16">BF16</option>
                <option value="q8_0">Q8_0 — компактнее</option>
              </select>
            </label>

            <label className="flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={attachAfterConvert}
                disabled={isConverting}
                onChange={(e) => setAttachAfterConvert(e.target.checked)}
                className="h-3.5 w-3.5 rounded accent-[#5BF0B8] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5BF0B8]"
              />
              <span>Сразу подключить к выбранной модели после конвертации</span>
            </label>
          </div>

          <BaseConfigSourceSection
            metadata={metadata}
            configSource={configSource}
            customBaseConfigDir={customBaseConfigDir}
            disabled={isConverting}
            onSelectSource={(source) => {
              setConfigSource(source);
              setConsentNotice(null);
            }}
            onChangeCustomDir={setCustomBaseConfigDir}
            onPickCustomDir={() => void handlePickBaseConfigFolder()}
          />
        </>
      )}

      {consentNotice && (
        <div
          role="alert"
          className="flex items-start gap-2 p-2.5 rounded-lg bg-amber-950/35 border border-amber-500/45 text-amber-200 text-xs"
        >
          <ShieldQuestion className="w-4 h-4 shrink-0 text-amber-400 mt-0.5" />
          <span>{consentNotice}</span>
        </div>
      )}

      {convertError && (
        <div
          role="alert"
          className="flex items-start gap-2 p-2.5 rounded-lg bg-rose-950/40 border border-rose-800/60 text-rose-200 text-xs"
        >
          <AlertCircle className="w-4 h-4 shrink-0 text-rose-400 mt-0.5" />
          <span>{convertError}</span>
        </div>
      )}

      {isConverting && (
        <ConversionProgressView percent={percent} stage={stage} logLines={logLines} />
      )}

      <div className="flex items-center justify-end gap-2 pt-1 border-t border-[#1E2B3E]">
        <button
          type="button"
          onClick={onClose}
          disabled={isConverting}
          className="px-3 py-1.5 rounded text-xs text-slate-300 hover:text-slate-100 hover:bg-[#1A2534] transition-colors disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5BF0B8]"
        >
          Отмена
        </button>
        <button
          type="button"
          onClick={() => void handleConvert()}
          disabled={!isConvertReady}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-medium bg-[#1D3043] hover:bg-[#253D56] text-[#5BF0B8] border border-[#5BF0B8]/45 transition-colors disabled:opacity-45 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5BF0B8]"
        >
          {isConverting ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <CheckCircle2 className="w-3.5 h-3.5" />
          )}
          <span>Конвертировать в GGUF</span>
        </button>
      </div>
    </section>
  );
};
