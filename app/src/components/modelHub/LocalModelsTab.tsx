import { invoke } from '@tauri-apps/api/core';
import {
  AlertTriangle,
  CheckCircle2,
  FolderOpen,
  HardDrive,
  Layers,
  Loader2,
  Play,
  ScanSearch,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type React from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import type { DisplayResolution } from '../../core/ipc/ggufTypes';
import type { ModelLoraAdapter, RegisteredModel } from '../../core/ipc/types';
import { useGgufInspectorStore } from '../../stores/ggufInspectorStore';
import { useModelRegistryStore } from '../../stores/modelRegistryStore';
import { ModelLoraSection } from '../settings/ModelLoraSection';
import { GgufInspectorCard } from './GgufInspectorCard';
import { VramFitGauge } from './VramFitGauge';

type DroppedFile = File & { path?: string };

function extractDroppedGgufPath(dataTransfer: DataTransfer): string | null {
  const files = Array.from(dataTransfer.files) as DroppedFile[];
  for (const file of files) {
    const candidate = file.path?.trim() || file.name.trim();
    if (candidate.toLowerCase().endsWith('.gguf')) {
      return candidate;
    }
  }
  const plain = dataTransfer.getData('text/plain').trim();
  if (plain) {
    return plain.replace(/^file:\/\/\//i, '');
  }
  return files[0]?.path?.trim() || files[0]?.name.trim() || null;
}

const InspectorBanners: React.FC<{
  error: string | null;
  statusMessage: string | null;
  onClearError: () => void;
}> = ({ error, statusMessage, onClearError }) => (
  <>
    {error && (
      <div
        role="alert"
        className="flex items-center justify-between gap-2 rounded-lg border border-[var(--destructive)]/40 bg-[var(--destructive)]/10 px-4 py-2.5 text-xs text-[var(--destructive)]"
      >
        <div className="flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
        <button
          type="button"
          onClick={onClearError}
          aria-label="Скрыть ошибку инспектора GGUF"
          className="rounded p-1 hover:bg-[var(--destructive)]/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--destructive)]"
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>
    )}
    {statusMessage && !error && (
      <div
        role="status"
        className="flex items-center gap-2 rounded-lg border border-[var(--primary)]/35 bg-[var(--primary)]/10 px-4 py-2 text-xs text-[var(--foreground)]"
      >
        <CheckCircle2 className="h-4 w-4 shrink-0 text-[var(--primary)]" aria-hidden="true" />
        <span>{statusMessage}</span>
      </div>
    )}
  </>
);

const GgufDropZone: React.FC<{
  isImporting: boolean;
  canAttachLora: boolean;
  onImportPath: (filePath: string) => void;
  onPickFromDisk: () => void;
  onAttachLora: () => void;
}> = ({ isImporting, canAttachLora, onImportPath, onPickFromDisk, onAttachLora }) => {
  const [isDragOver, setIsDragOver] = useState(false);

  const handleDragOver = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    if (!isDragOver) {
      setIsDragOver(true);
    }
  };

  const handleDragLeave = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    setIsDragOver(false);
  };

  const handleDrop = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    setIsDragOver(false);
    const droppedPath = extractDroppedGgufPath(event.dataTransfer);
    if (droppedPath) {
      onImportPath(droppedPath);
    }
  };

  return (
    <div
      data-testid="gguf-dropzone"
      onDragOver={handleDragOver}
      onDragEnter={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className={`flex flex-col items-center justify-between gap-3 rounded-xl border-2 border-dashed p-4 transition-colors sm:flex-row ${
        isDragOver
          ? 'border-[var(--primary)] bg-[var(--primary)]/10'
          : 'border-[var(--border)] bg-[var(--card)]/70'
      }`}
    >
      <div className="flex items-center gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--primary)]/15 text-[var(--primary)]">
          <Upload className="h-5 w-5" aria-hidden="true" />
        </div>
        <div>
          <p className="text-xs font-semibold text-[var(--foreground)]">
            Перетащите локальный файл <span className="font-mono">.gguf</span> сюда
          </p>
          <p className="text-[11px] text-[var(--muted-foreground)]">
            Быстрый разбор заголовка (&lt;20 мс) без загрузки весов в RAM и расчёт VRAM Fit для RX
            580
          </p>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2 shrink-0">
        <button
          type="button"
          data-testid="local-models-attach-lora-btn"
          disabled={!canAttachLora}
          onClick={onAttachLora}
          aria-label="Прикрепить LoRA (.gguf)"
          className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-[#9B77F5]/70 bg-[#1E1635] px-3.5 py-2 text-xs font-semibold text-[#E9D5FF] transition-colors hover:border-[#5BF0B8]/70 hover:bg-[#2B204C] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5BF0B8] disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Layers className="h-3.5 w-3.5 text-[#5BF0B8]" aria-hidden="true" />
          <span>Прикрепить LoRA (.gguf)</span>
        </button>
        <button
          type="button"
          disabled={isImporting}
          onClick={onPickFromDisk}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-[var(--primary)] px-3.5 py-2 text-xs font-semibold text-[var(--primary-foreground)] hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] disabled:opacity-50"
        >
          {isImporting ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
          ) : (
            <FolderOpen className="h-3.5 w-3.5" aria-hidden="true" />
          )}
          <span>{isImporting ? 'Импорт GGUF...' : 'Импортировать .gguf с диска'}</span>
        </button>
      </div>
    </div>
  );
};

const LocalModelRow: React.FC<{
  model: RegisteredModel;
  isSelected: boolean;
  isLoraSelected: boolean;
  enabledLoraCount: number;
  isSwapping: boolean;
  isInspecting: boolean;
  onInspect: (model: RegisteredModel) => void;
  onSelectLora: (model: RegisteredModel) => void;
  onActivate: (modelId: string) => void;
  onDelete: (modelId: string) => void;
}> = ({
  model,
  isSelected,
  isLoraSelected,
  enabledLoraCount,
  isSwapping,
  isInspecting,
  onInspect,
  onSelectLora,
  onActivate,
  onDelete,
}) => (
  <article
    className={`space-y-2.5 rounded-xl border p-3.5 transition-colors ${
      isSelected || isLoraSelected
        ? 'border-[var(--primary)]/60 bg-[var(--card)]'
        : 'border-[var(--border)] bg-[var(--card)]/75 hover:border-[var(--primary)]/35'
    }`}
  >
    <div className="flex items-start justify-between gap-2">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-1.5">
          <h4 className="truncate text-xs font-semibold text-[var(--foreground)]">
            {model.modelName}
          </h4>
          {enabledLoraCount > 0 && (
            <span className="inline-flex shrink-0 items-center rounded border border-[#9B77F5]/45 bg-[#1E1635] px-1.5 py-0.5 font-mono text-[10px] text-[#C4B5FD]">
              +{enabledLoraCount} LoRA
            </span>
          )}
        </div>
        <p className="truncate font-mono text-[10px] text-[var(--muted-foreground)]">
          {model.parameterSize} • {model.quantization} • NGL {model.nGpuLayers} •{' '}
          {model.contextLength.toLocaleString('ru-RU')} ток.
        </p>
        <p
          title={model.ggufPath}
          className="mt-0.5 truncate font-mono text-[10px] text-[var(--muted-foreground)]/80"
        >
          {model.ggufPath}
        </p>
      </div>
      {model.isActive && (
        <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[var(--primary)]/50 bg-[var(--primary)]/15 px-2 py-0.5 text-[10px] font-semibold text-[var(--primary)]">
          <Sparkles className="h-3 w-3" aria-hidden="true" />
          Активна в VRAM
        </span>
      )}
    </div>

    <div className="flex flex-wrap items-center gap-1.5">
      <button
        type="button"
        disabled={isInspecting}
        onClick={() => onInspect(model)}
        aria-label={`Инспектировать модель ${model.modelName}`}
        className="inline-flex items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--muted)]/50 px-2.5 py-1.5 text-[11px] font-medium text-[var(--foreground)] hover:bg-[var(--muted)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] disabled:opacity-50"
      >
        <ScanSearch className="h-3.5 w-3.5" aria-hidden="true" />
        <span>Инспектировать</span>
      </button>
      <button
        type="button"
        disabled={isSwapping}
        onClick={() => onSelectLora(model)}
        aria-pressed={isLoraSelected}
        aria-label={`Прикрепить LoRA (.gguf) для ${model.modelName}`}
        className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5BF0B8] disabled:opacity-50 ${
          isLoraSelected
            ? 'border-[#9B77F5]/70 bg-[#1E1635] text-[#E9D5FF]'
            : 'border-[#9B77F5]/40 bg-[#1E1635]/60 text-[#C4B5FD] hover:border-[#5BF0B8]/60 hover:bg-[#2B204C]'
        }`}
      >
        <Layers className="h-3.5 w-3.5 text-[#5BF0B8]" aria-hidden="true" />
        <span>Прикрепить LoRA</span>
      </button>
      <button
        type="button"
        disabled={model.isActive || isSwapping}
        onClick={() => onActivate(model.id)}
        aria-label={`Сделать активной модель ${model.modelName}`}
        className="inline-flex items-center gap-1 rounded-lg bg-[var(--primary)] px-2.5 py-1.5 text-[11px] font-semibold text-[var(--primary-foreground)] hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] disabled:opacity-45"
      >
        <Play className="h-3 w-3" aria-hidden="true" />
        <span>{model.isActive ? 'Активна' : 'Сделать активной'}</span>
      </button>
      <button
        type="button"
        disabled={model.isActive || isSwapping}
        title={model.isActive ? 'Сначала выгрузите активную модель из VRAM' : 'Удалить из реестра'}
        onClick={() => onDelete(model.id)}
        aria-label={`Удалить модель ${model.modelName}`}
        className="inline-flex items-center gap-1 rounded-lg border border-[var(--destructive)]/40 bg-[var(--destructive)]/10 px-2.5 py-1.5 text-[11px] font-medium text-[var(--destructive)] hover:bg-[var(--destructive)]/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--destructive)] disabled:cursor-not-allowed disabled:opacity-40"
      >
        <Trash2 className="h-3 w-3" aria-hidden="true" />
        <span>Удалить</span>
      </button>
    </div>
  </article>
);

const LocalModelsEmptyState: React.FC<{ onPickFromDisk: () => void }> = ({ onPickFromDisk }) => (
  <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-[var(--border)] bg-[var(--card)]/60 py-10 text-center">
    <HardDrive className="h-8 w-8 text-[var(--muted-foreground)]" aria-hidden="true" />
    <p className="text-sm font-medium text-[var(--foreground)]">Локальные модели не найдены</p>
    <p className="max-w-sm text-xs text-[var(--muted-foreground)]">
      Импортируйте любой файл формата .gguf с диска или скачайте проверенную модель во вкладке
      «Каталог моделей».
    </p>
    <button
      type="button"
      onClick={onPickFromDisk}
      className="rounded-lg bg-[var(--primary)] px-3.5 py-1.5 text-xs font-semibold text-[var(--primary-foreground)] hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
    >
      Выбрать .gguf на диске
    </button>
  </div>
);

const LocalModelsLoadingSkeleton: React.FC = () => (
  <div className="space-y-3" aria-busy="true" aria-label="Загрузка списка локальных моделей">
    {[1, 2, 3].map((idx) => (
      <div
        key={idx}
        className="h-24 animate-pulse rounded-xl border border-[var(--border)] bg-[var(--muted)]/40"
      />
    ))}
  </div>
);

const InspectorIdlePlaceholder: React.FC = () => (
  <div className="flex min-h-40 flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-[var(--border)] bg-[var(--card)]/40 p-5 text-center">
    <ScanSearch className="h-6 w-6 text-[var(--muted-foreground)]" aria-hidden="true" />
    <p className="text-xs font-medium text-[var(--foreground)]">Инспектор GGUF готов к работе</p>
    <p className="max-w-xs text-[11px] text-[var(--muted-foreground)]">
      Нажмите «Инспектировать» на любой модели слева или перетащите .gguf-файл в зону импорта, чтобы
      увидеть заголовок и расчёт VRAM для AMD RX 580.
    </p>
  </div>
);

const LocalModelsListPanel: React.FC<{
  models: RegisteredModel[];
  lorasByModel: Record<string, ModelLoraAdapter[]>;
  isInitialized: boolean;
  selectedModelId: string | null;
  loraModelId: string | null;
  isSwapping: boolean;
  isInspecting: boolean;
  onPickFromDisk: () => void;
  onInspect: (model: RegisteredModel) => void;
  onSelectLora: (model: RegisteredModel) => void;
  onActivate: (modelId: string) => void;
  onDelete: (modelId: string) => void;
}> = ({
  models,
  lorasByModel,
  isInitialized,
  selectedModelId,
  loraModelId,
  isSwapping,
  isInspecting,
  onPickFromDisk,
  onInspect,
  onSelectLora,
  onActivate,
  onDelete,
}) => {
  if (!isInitialized && models.length === 0) {
    return <LocalModelsLoadingSkeleton />;
  }
  if (models.length === 0) {
    return <LocalModelsEmptyState onPickFromDisk={onPickFromDisk} />;
  }
  return (
    <div className="space-y-2.5">
      {models.map((model) => {
        const enabledLoraCount = (lorasByModel[model.id] ?? []).filter((a) => a.isEnabled).length;
        return (
          <LocalModelRow
            key={model.id}
            model={model}
            isSelected={selectedModelId === model.id}
            isLoraSelected={loraModelId === model.id}
            enabledLoraCount={enabledLoraCount}
            isSwapping={isSwapping}
            isInspecting={isInspecting}
            onInspect={onInspect}
            onSelectLora={onSelectLora}
            onActivate={onActivate}
            onDelete={onDelete}
          />
        );
      })}
    </div>
  );
};

const LocalModelInspectionPanel: React.FC<{
  isInspecting: boolean;
  displayResolution: DisplayResolution;
  targetContextTokens: number;
  onChangeResolution: (resolution: DisplayResolution) => void;
  onChangeContextTokens: (tokens: number) => void;
}> = ({
  isInspecting,
  displayResolution,
  targetContextTokens,
  onChangeResolution,
  onChangeContextTokens,
}) => {
  const { metadata, vramFit } = useGgufInspectorStore(
    useShallow((s) => ({ metadata: s.metadata, vramFit: s.vramFit })),
  );

  if (isInspecting && !metadata) {
    return (
      <div
        aria-busy="true"
        className="flex min-h-56 items-center justify-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--card)]/50 text-xs text-[var(--muted-foreground)]"
      >
        <Loader2 className="h-4 w-4 animate-spin text-[var(--primary)]" aria-hidden="true" />
        <span>Чтение бинарного заголовка GGUF...</span>
      </div>
    );
  }
  if (!metadata || !vramFit) {
    return <InspectorIdlePlaceholder />;
  }
  return (
    <div className="space-y-3">
      <GgufInspectorCard metadata={metadata} />
      <VramFitGauge
        vramFit={vramFit}
        displayResolution={displayResolution}
        targetContextTokens={targetContextTokens}
        isRecalculating={isInspecting}
        onChangeResolution={onChangeResolution}
        onChangeContextTokens={onChangeContextTokens}
      />
    </div>
  );
};

export const LocalModelsTab: React.FC = () => {
  const { models, activeModel, lorasByModel, isSwapping, isInitialized, registryError } =
    useModelRegistryStore(
      useShallow((s) => ({
        models: s.models,
        activeModel: s.activeModel,
        lorasByModel: s.lorasByModel,
        isSwapping: s.isSwapping,
        isInitialized: s.isInitialized,
        registryError: s.error,
      })),
    );
  const fetchModels = useModelRegistryStore((s) => s.fetchModels);
  const switchModel = useModelRegistryStore((s) => s.switchModel);
  const deleteModel = useModelRegistryStore((s) => s.deleteModel);
  const resetRegistryError = useModelRegistryStore((s) => s.resetError);

  const inspector = useGgufInspectorStore(
    useShallow((s) => ({
      selectedModelId: s.selectedModelId,
      selectedFilePath: s.selectedFilePath,
      displayResolution: s.displayResolution,
      targetContextTokens: s.targetContextTokens,
      isInspecting: s.isInspecting,
      isImporting: s.isImporting,
      error: s.error,
      statusMessage: s.statusMessage,
    })),
  );
  const inspectLocalModel = useGgufInspectorStore((s) => s.inspectLocalModel);
  const recalculateFit = useGgufInspectorStore((s) => s.recalculateFit);
  const importGgufFile = useGgufInspectorStore((s) => s.importGgufFile);
  const clearInspectorError = useGgufInspectorStore((s) => s.clearError);

  const [selectedLoraModelId, setSelectedLoraModelId] = useState<string | null>(null);
  const [loraAttachRequest, setLoraAttachRequest] = useState<{
    modelId: string;
    seq: number;
  } | null>(null);
  const attachSeqRef = useRef(0);

  const effectiveLoraModel =
    models.find((m) => m.id === selectedLoraModelId) ?? activeModel ?? models[0] ?? null;

  useEffect(() => {
    if (!isInitialized) {
      void fetchModels();
    }
  }, [fetchModels, isInitialized]);

  const handlePickFromDisk = useCallback(async () => {
    try {
      const files = await invoke<string[]>('cmd_dialog_pick_files');
      const target = files.find((f) => f.toLowerCase().endsWith('.gguf')) ?? files[0];
      if (target) {
        await importGgufFile(target);
      }
    } catch {
      // Отмена системного диалога не считается критической ошибкой.
    }
  }, [importGgufFile]);

  const handleClearError = useCallback(() => {
    clearInspectorError();
    resetRegistryError();
  }, [clearInspectorError, resetRegistryError]);

  const handleTopAttachLora = useCallback(() => {
    if (!effectiveLoraModel) {
      return;
    }
    attachSeqRef.current += 1;
    setSelectedLoraModelId(effectiveLoraModel.id);
    setLoraAttachRequest({ modelId: effectiveLoraModel.id, seq: attachSeqRef.current });
  }, [effectiveLoraModel]);

  const handleSelectModelLora = useCallback((model: RegisteredModel) => {
    setSelectedLoraModelId(model.id);
    setLoraAttachRequest(null);
  }, []);

  const handleAttachTriggered = useCallback(() => {
    setLoraAttachRequest(null);
  }, []);

  return (
    <div className="space-y-4">
      <InspectorBanners
        error={inspector.error ?? registryError}
        statusMessage={inspector.statusMessage}
        onClearError={handleClearError}
      />
      <GgufDropZone
        isImporting={inspector.isImporting}
        canAttachLora={effectiveLoraModel !== null && !isSwapping}
        onImportPath={(path) => void importGgufFile(path)}
        onPickFromDisk={() => void handlePickFromDisk()}
        onAttachLora={handleTopAttachLora}
      />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="lg:col-span-5">
          <LocalModelsListPanel
            models={models}
            lorasByModel={lorasByModel}
            isInitialized={isInitialized}
            selectedModelId={inspector.selectedModelId}
            loraModelId={effectiveLoraModel?.id ?? null}
            isSwapping={isSwapping}
            isInspecting={inspector.isInspecting}
            onPickFromDisk={() => void handlePickFromDisk()}
            onInspect={(m) => {
              setSelectedLoraModelId(m.id);
              void inspectLocalModel(m.id, m.ggufPath);
            }}
            onSelectLora={handleSelectModelLora}
            onActivate={(id) => void switchModel(id)}
            onDelete={(id) => void deleteModel(id)}
          />
        </div>
        <div className="space-y-4 lg:col-span-7">
          {effectiveLoraModel && (
            <ModelLoraSection
              modelId={effectiveLoraModel.id}
              modelName={effectiveLoraModel.modelName}
              modelGgufPath={effectiveLoraModel.ggufPath}
              isActiveModel={effectiveLoraModel.isActive}
              triggerAttachCounter={
                loraAttachRequest?.modelId === effectiveLoraModel.id ? loraAttachRequest.seq : 0
              }
              onAttachTriggered={handleAttachTriggered}
            />
          )}
          <LocalModelInspectionPanel
            isInspecting={inspector.isInspecting}
            displayResolution={inspector.displayResolution}
            targetContextTokens={inspector.targetContextTokens}
            onChangeResolution={(res) => {
              if (inspector.selectedFilePath) {
                void recalculateFit(inspector.selectedFilePath, inspector.targetContextTokens, res);
              }
            }}
            onChangeContextTokens={(tokens) => {
              if (inspector.selectedFilePath) {
                void recalculateFit(
                  inspector.selectedFilePath,
                  tokens,
                  inspector.displayResolution,
                );
              }
            }}
          />
        </div>
      </div>
    </div>
  );
};
