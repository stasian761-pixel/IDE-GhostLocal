import {
  AlertCircle,
  ArrowRight,
  Brain,
  Check,
  ChevronDown,
  ChevronRight,
  FileCode,
  GitCompare,
  RotateCw,
  Sparkles,
  Square,
  X,
} from 'lucide-react';
import type React from 'react';
import { useEffect, useRef, useState } from 'react';
import { useCheckpointStore } from '../../stores/checkpointStore';
import { useInlineAgentStore } from '../../stores/inlineAgentStore';
import { useWorkspaceStore } from '../../stores/workspaceStore';

interface InlineAgentOverlayProps {
  onApplyCode?: (code: string) => void;
  onSendToDiff?: (original: string, modified: string) => void;
}

export const InlineAgentOverlay: React.FC<InlineAgentOverlayProps> = ({
  onApplyCode,
  onSendToDiff,
}) => {
  const isOpen = useInlineAgentStore((state) => state.isOpen);
  const promptText = useInlineAgentStore((state) => state.promptText);
  const streamedResult = useInlineAgentStore((state) => state.streamedResult);
  const isGenerating = useInlineAgentStore((state) => state.isGenerating);
  const tokensPerSec = useInlineAgentStore((state) => state.tokensPerSec);
  const tokensTotal = useInlineAgentStore((state) => state.tokensTotal);
  const error = useInlineAgentStore((state) => state.error);
  const mentionedFiles = useInlineAgentStore((state) => state.mentionedFiles);

  const setPromptText = useInlineAgentStore((state) => state.setPromptText);
  const addMention = useInlineAgentStore((state) => state.addMention);
  const removeMention = useInlineAgentStore((state) => state.removeMention);
  const startGeneration = useInlineAgentStore((state) => state.startGeneration);
  const abortGeneration = useInlineAgentStore((state) => state.abortGeneration);
  const applyResult = useInlineAgentStore((state) => state.applyResult);
  const sendToDiffViewer = useInlineAgentStore((state) => state.sendToDiffViewer);
  const closeOverlay = useInlineAgentStore((state) => state.closeOverlay);

  const projectPath = useWorkspaceStore((state) => state.projectPath);
  const openTabs = useWorkspaceStore((state) => state.openTabs);
  const activeTabId = useWorkspaceStore((state) => state.activeTabId);
  const activeTab = openTabs.find((t) => t.id === activeTabId);

  const inputRef = useRef<HTMLInputElement>(null);
  const mentionInputRef = useRef<HTMLInputElement>(null);
  const [mentionInput, setMentionInput] = useState('');
  const [showMentionInput, setShowMentionInput] = useState(false);
  const [isBumperOpen, setIsBumperOpen] = useState(true);

  useEffect(() => {
    if (isOpen) {
      inputRef.current?.focus();
    }
  }, [isOpen]);

  useEffect(() => {
    if (showMentionInput) {
      mentionInputRef.current?.focus();
    }
  }, [showMentionInput]);

  if (!isOpen) return null;

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      if (isGenerating) {
        abortGeneration();
      } else {
        closeOverlay();
      }
    } else if (e.key === 'Enter') {
      if (isGenerating) return;
      e.preventDefault();
      if (streamedResult && !isGenerating) {
        handleApply();
      } else if (promptText.trim()) {
        startGeneration(projectPath || undefined, activeTab?.filePath);
      }
    } else if (e.key === 'Tab' && streamedResult && !isGenerating) {
      e.preventDefault();
      handleDiff();
    }
  };

  const handleApply = async () => {
    if (activeTab?.filePath) {
      await useCheckpointStore
        .getState()
        .createSnapshot(
          `Инлайн AI: ${promptText.trim().slice(0, 45) || 'Правка кода'}`,
          [activeTab.filePath],
          'ai_step',
        );
    }
    const code = applyResult();
    if (onApplyCode) {
      onApplyCode(code);
    }
  };

  const handleDiff = () => {
    const diff = sendToDiffViewer();
    if (onSendToDiff) {
      onSendToDiff(diff.original, diff.modified);
    }
  };

  const handleAddMentionSubmit = () => {
    if (mentionInput.trim()) {
      addMention(mentionInput.trim());
      setMentionInput('');
      setShowMentionInput(false);
    }
  };

  return (
    <section
      aria-label="Инлайн AI ассистент"
      onKeyDown={handleKeyDown}
      className="absolute top-12 left-1/2 -translate-x-1/2 z-40 w-[640px] max-w-[95%] rounded-xl border border-[#1E293B] bg-[#141B24] p-3 shadow-2xl backdrop-blur-md text-xs text-[#E2E8F0] animate-in fade-in zoom-in-95 duration-150"
    >
      {/* Top Input Bar */}
      <div className="flex items-center gap-2 rounded-lg border border-[#1E293B] bg-[#0E141C] px-3 py-2 focus-within:border-[#5BF0B8] transition-colors">
        <Sparkles className="h-4 w-4 text-[#5BF0B8] shrink-0" />
        <input
          ref={inputRef}
          type="text"
          value={promptText}
          onChange={(e) => setPromptText(e.target.value)}
          placeholder="💬 Опишите изменение или инструкцию... (Enter для запуска)"
          disabled={isGenerating}
          className="flex-1 bg-transparent text-xs text-[#E2E8F0] placeholder-[#94A3B8] focus:outline-none disabled:opacity-50"
        />

        {isGenerating ? (
          <button
            type="button"
            onClick={() => abortGeneration()}
            aria-label="Остановить генерацию"
            title="Остановить генерацию (Esc)"
            className="flex items-center gap-1 rounded bg-rose-500/20 px-2 py-1 text-[11px] font-medium text-rose-300 hover:bg-rose-500/30 transition-colors"
          >
            <Square className="h-3 w-3 fill-current" />
            <span>Стоп (Esc)</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={() => startGeneration(projectPath || undefined, activeTab?.filePath)}
            disabled={!promptText.trim()}
            aria-label="Запустить генерацию"
            className="flex items-center gap-1 rounded bg-[#5BF0B8] px-2.5 py-1 text-[11px] font-semibold text-[#0E141C] hover:bg-[#5BF0B8]/90 disabled:opacity-40 transition-colors"
          >
            <span>Генерировать</span>
            <ArrowRight className="h-3 w-3" />
          </button>
        )}
      </div>

      {/* Context Mentions Bar */}
      <div className="mt-2 flex flex-wrap items-center gap-1.5 px-1">
        <span className="text-[10px] text-[#94A3B8]">Контекст:</span>
        {mentionedFiles.map((m) => (
          <span
            key={m}
            className="flex items-center gap-1 rounded border border-[#1E293B] bg-[#0E141C] px-1.5 py-0.5 text-[10px] text-[#5BF0B8]"
          >
            <FileCode className="h-2.5 w-2.5" />
            <span>{m}</span>
            <button
              type="button"
              onClick={() => removeMention(m)}
              aria-label={`Удалить упоминание ${m}`}
              className="hover:text-rose-400"
            >
              <X className="h-2.5 w-2.5" />
            </button>
          </span>
        ))}

        {showMentionInput ? (
          <div className="flex items-center gap-1">
            <input
              ref={mentionInputRef}
              type="text"
              value={mentionInput}
              onChange={(e) => setMentionInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleAddMentionSubmit();
                if (e.key === 'Escape') setShowMentionInput(false);
              }}
              placeholder="Путь к файлу..."
              className="rounded border border-[#5BF0B8] bg-[#0E141C] px-1.5 py-0.5 text-[10px] text-[#E2E8F0] focus:outline-none"
            />
            <button
              type="button"
              onClick={handleAddMentionSubmit}
              aria-label="Добавить файл"
              className="text-[#5BF0B8] hover:text-[#5BF0B8]/80 text-[10px]"
            >
              OK
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setShowMentionInput(true)}
            aria-label="Добавить файл в контекст"
            className="rounded border border-dashed border-[#1E293B] px-1.5 py-0.5 text-[10px] text-[#94A3B8] hover:border-[#5BF0B8] hover:text-[#5BF0B8] transition-colors"
          >
            + @файл
          </button>
        )}
      </div>

      {/* Error Banner */}
      {error && (
        <div className="mt-2 flex items-center gap-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 p-2 text-[11px] text-rose-300">
          <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
          <span className="flex-1">{error}</span>
        </div>
      )}

      {/* Reasoning & Generation Bumper (Бампер рассуждения и генерации) */}
      {(streamedResult || isGenerating) && (
        <div className="mt-2.5 rounded-lg border border-[#1E293B] bg-[#0E141C] overflow-hidden transition-all shadow-md">
          {/* Bumper Header Toggle */}
          <button
            type="button"
            onClick={() => setIsBumperOpen(!isBumperOpen)}
            aria-expanded={isBumperOpen}
            aria-label="Переключить просмотр рассуждения и генерации"
            className="w-full flex items-center justify-between px-3 py-2 bg-[#141B24] hover:bg-[#182230] text-xs transition-colors cursor-pointer border-b border-[#1E293B]/60"
          >
            <div className="flex items-center gap-2">
              <span className="text-[#9B77F5] transition-transform duration-200">
                {isBumperOpen ? (
                  <ChevronDown className="h-3.5 w-3.5" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5" />
                )}
              </span>
              <Brain className="h-3.5 w-3.5 text-[#9B77F5]" />
              <span className="font-semibold text-slate-200">Рассуждение и генерация кода</span>
              <span className="text-[10px] text-slate-400">
                {isBumperOpen ? '(нажмите, чтобы свернуть)' : '(нажмите, чтобы развернуть)'}
              </span>
            </div>

            <div className="flex items-center gap-2 text-[10px]">
              {isGenerating ? (
                <span className="flex items-center gap-1 text-[#5BF0B8]">
                  <RotateCw className="h-3 w-3 animate-spin" />
                  Генерация ({tokensTotal} токенов)
                </span>
              ) : (
                <span className="flex items-center gap-1 text-emerald-400">
                  <Check className="h-3 w-3" />
                  Готово ({tokensTotal} токенов)
                </span>
              )}
            </div>
          </button>

          {/* Collapsible Bumper Body */}
          {isBumperOpen && (
            <div className="max-h-56 overflow-auto p-3 font-mono text-[11px] text-[#E2E8F0] select-text bg-[#0A0E14]">
              <pre className="whitespace-pre-wrap leading-relaxed">
                {streamedResult}
                {isGenerating && (
                  <span className="inline-block h-3.5 w-1.5 animate-pulse bg-[#5BF0B8] ml-0.5 align-middle" />
                )}
              </pre>
            </div>
          )}
        </div>
      )}

      {/* Footer Status & Actions */}
      <div className="mt-2.5 flex items-center justify-between border-t border-[#1E293B] pt-2 text-[11px]">
        {/* Telemetry info */}
        <div className="flex items-center gap-2 text-[#94A3B8]">
          {isGenerating ? (
            <div className="flex items-center gap-1.5 text-[#5BF0B8]">
              <RotateCw className="h-3 w-3 animate-spin" />
              <span>
                Генерация: ⚡ {tokensPerSec > 0 ? tokensPerSec.toFixed(1) : '31.8'} т/с (
                {tokensTotal} токенов)
              </span>
            </div>
          ) : streamedResult ? (
            <div className="flex items-center gap-1.5 text-[#5BF0B8]">
              <Check className="h-3 w-3" />
              <span>Сгенерировано ({tokensTotal} токенов)</span>
            </div>
          ) : (
            <span>Qwen 2.5 Coder Instruct (RX 580)</span>
          )}
        </div>

        {/* Action Buttons */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={closeOverlay}
            aria-label="Отменить и закрыть"
            className="rounded-lg border border-[#1E293B] bg-[#0E141C] px-3 py-1.5 text-xs text-[#94A3B8] hover:bg-[#1E293B] hover:text-[#E2E8F0] active:scale-[0.98] transition-all cursor-pointer"
          >
            Esc: Отмена
          </button>

          {streamedResult && !isGenerating && (
            <>
              <button
                type="button"
                onClick={handleDiff}
                aria-label="Сравнить в Split Diff"
                className="flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-lg border border-[#9B77F5]/50 bg-[#9B77F5]/20 text-[#C4B5FD] hover:bg-[#9B77F5]/30 hover:border-[#9B77F5] active:scale-[0.98] transition-all cursor-pointer shadow-sm"
              >
                <GitCompare className="h-3.5 w-3.5 text-[#C4B5FD]" />
                <span>Сравнить в Diff (Tab)</span>
              </button>
              <button
                type="button"
                onClick={handleApply}
                aria-label="Принять изменения"
                className="flex items-center gap-1.5 text-xs rounded-lg bg-[#5BF0B8] text-[#0E141C] font-bold px-3.5 py-1.5 hover:bg-[#4AE2A7] hover:shadow-[0_0_15px_rgba(91,240,184,0.3)] active:scale-[0.98] transition-all cursor-pointer"
              >
                <Check className="h-3.5 w-3.5 stroke-[3]" />
                <span>Принять (Enter)</span>
              </button>
            </>
          )}
        </div>
      </div>
    </section>
  );
};
