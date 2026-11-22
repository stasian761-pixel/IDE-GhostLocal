import { Brain, Check, Lightbulb, Loader2, X } from 'lucide-react';
import type React from 'react';
import { useEffect, useState } from 'react';
import { useCheckpointStore } from '../../stores/checkpointStore';
import { useTelemetryStore } from '../../stores/telemetryStore';

const PRESET_PATTERNS = [
  {
    id: 'typing',
    title: 'Нарушена строгая типизация (any запрещен)',
    category: 'typing-strictness',
    instruction:
      'В кодовой базе проекта категорически запрещено использовать тип any. Все параметры, возвращаемые значения и промежуточные структуры обязаны иметь явную строгую типизацию или discriminated union.',
  },
  {
    id: 'resources',
    title: 'Не закрыт ресурс / утечка памяти',
    category: 'resource-leak',
    instruction:
      'Обязательно очищать слушатели событий unlisten(), освобождать дескрипторы Monaco Editor / xterm и вызывать dispose() при размонтировании компонентов.',
  },
  {
    id: 'syntax_logic',
    title: 'Синтаксическая или логическая ошибка',
    category: 'syntax-logic-defect',
    instruction:
      'Соблюдать инварианты бизнес-логики: проверять граничные условия массивов, пустые значения и не допускать падений приложения в рантайме.',
  },
  {
    id: 'offline',
    title: 'Нарушен регламент Offline-First',
    category: 'air-gapped-violation',
    instruction:
      'Категорически запрещены любые исходящие сетевые вызовы fetch() или сокеты кроме 127.0.0.1. Все операции выполняются строго локально.',
  },
];

export const PostRollbackLearnModal: React.FC = () => {
  const isLearnModalOpen = useTelemetryStore((state) => state.isLearnModalOpen);
  const activeCheckpointId = useTelemetryStore((state) => state.activeLearnCheckpointId);
  const closeLearnModal = useTelemetryStore((state) => state.closeLearnModal);
  const saveErrorRule = useTelemetryStore((state) => state.saveErrorRule);

  const [selectedPresetId, setSelectedPresetId] = useState('typing');
  const [ruleTitle, setRuleTitle] = useState(PRESET_PATTERNS[0].title);
  const [ruleCategory, setRuleCategory] = useState(PRESET_PATTERNS[0].category);
  const [instruction, setInstruction] = useState(PRESET_PATTERNS[0].instruction);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successSaved, setSuccessSaved] = useState(false);

  useEffect(() => {
    if (isLearnModalOpen) {
      setSelectedPresetId('typing');
      setRuleTitle(PRESET_PATTERNS[0].title);
      setRuleCategory(PRESET_PATTERNS[0].category);
      setInstruction(PRESET_PATTERNS[0].instruction);
      setErrorMessage(null);
      setSuccessSaved(false);
    }
  }, [isLearnModalOpen]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isLearnModalOpen) {
        closeLearnModal();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isLearnModalOpen, closeLearnModal]);

  if (!isLearnModalOpen) {
    return null;
  }

  const handleSelectPreset = (preset: (typeof PRESET_PATTERNS)[0]) => {
    setSelectedPresetId(preset.id);
    setRuleTitle(preset.title);
    setRuleCategory(preset.category);
    setInstruction(preset.instruction);
    setErrorMessage(null);
  };

  const handleSave = async () => {
    if (!instruction.trim()) {
      setErrorMessage('Пожалуйста, укажите инструкцию для правила');
      return;
    }

    try {
      setIsSaving(true);
      setErrorMessage(null);
      await saveErrorRule({
        checkpointId: activeCheckpointId,
        ruleTitle: ruleTitle.trim() || 'Правило после отката',
        ruleCategory: ruleCategory.trim() || 'antipattern-rollback',
        instruction: instruction.trim(),
      });
      setSuccessSaved(true);
      useCheckpointStore.getState().dismissBanner();
      setTimeout(() => {
        closeLearnModal();
      }, 700);
    } catch (err) {
      setErrorMessage(
        typeof err === 'string'
          ? err
          : err instanceof Error
            ? err.message
            : 'Не удалось сохранить правило в базу знаний',
      );
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <dialog
      open
      aria-modal="true"
      aria-labelledby="learn-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 w-full h-full border-none m-0"
    >
      <div className="flex flex-col w-full max-w-xl rounded-xl border border-slate-700 bg-[#141B24] p-6 shadow-2xl text-slate-200">
        {/* Header */}
        <div className="flex items-center justify-between pb-4 border-b border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#9B77F5]/20 text-[#9B77F5]">
              <Brain className="h-4 w-4" />
            </div>
            <div>
              <h2 id="learn-modal-title" className="text-sm font-semibold text-white">
                Обучить интеллект на ошибке
              </h2>
              <p className="text-xs text-slate-400">
                Зафиксируйте антипаттерн в @rules, чтобы агент избегал его в будущем
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={closeLearnModal}
            aria-label="Закрыть модальное окно"
            className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white focus:outline-none focus-visible:ring-1 focus-visible:ring-[#5BF0B8]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Content */}
        <div className="mt-4 flex flex-col gap-4">
          <div>
            <span className="text-xs font-medium text-slate-300 block mb-2">
              Выберите категорию антипаттерна:
            </span>
            <div className="flex flex-col gap-2">
              {PRESET_PATTERNS.map((preset) => {
                const isSelected = selectedPresetId === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => handleSelectPreset(preset)}
                    className={`flex items-start gap-2.5 p-2.5 rounded-lg border text-left text-xs transition-colors focus:outline-none focus-visible:ring-1 focus-visible:ring-[#5BF0B8] ${
                      isSelected
                        ? 'border-[#9B77F5] bg-[#9B77F5]/10 text-white'
                        : 'border-slate-800 bg-[#0E141C] text-slate-400 hover:border-slate-700 hover:text-slate-200'
                    }`}
                  >
                    <div
                      className={`h-4 w-4 rounded-full border mt-0.5 flex items-center justify-center shrink-0 ${
                        isSelected ? 'border-[#9B77F5] bg-[#9B77F5]' : 'border-slate-600'
                      }`}
                    >
                      {isSelected && <div className="h-1.5 w-1.5 rounded-full bg-white" />}
                    </div>
                    <div className="flex flex-col">
                      <span className="font-medium">{preset.title}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Title Edit */}
          <div>
            <label
              htmlFor="rule-title-input"
              className="text-xs font-medium text-slate-300 block mb-1"
            >
              Название правила:
            </label>
            <input
              id="rule-title-input"
              type="text"
              value={ruleTitle}
              onChange={(e) => setRuleTitle(e.target.value)}
              className="w-full rounded-md border border-slate-700 bg-[#0E141C] px-3 py-1.5 text-xs text-white placeholder-slate-500 focus:border-[#5BF0B8] focus:outline-none"
            />
          </div>

          {/* Instruction Textarea */}
          <div>
            <label
              htmlFor="rule-instruction-input"
              className="text-xs font-medium text-slate-300 block mb-1"
            >
              Инструкция для нейросети (как избегать ошибки):
            </label>
            <textarea
              id="rule-instruction-input"
              rows={4}
              value={instruction}
              onChange={(e) => {
                setInstruction(e.target.value);
                setErrorMessage(null);
              }}
              placeholder="Опишите, как избежать ошибки..."
              className="w-full rounded-md border border-slate-700 bg-[#0E141C] p-2.5 text-xs text-white placeholder-slate-500 focus:border-[#5BF0B8] focus:outline-none"
            />
            {errorMessage && (
              <span className="text-[11px] text-rose-400 mt-1 block">{errorMessage}</span>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="mt-6 flex items-center justify-between border-t border-slate-800 pt-4">
          <span className="text-[11px] text-slate-500 flex items-center gap-1">
            <Lightbulb className="h-3 w-3 text-amber-400" />
            Будет добавлено в project.db (learned_rules)
          </span>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={closeLearnModal}
              disabled={isSaving}
              className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-400 hover:bg-slate-800 hover:text-white transition-colors focus:outline-none focus-visible:ring-1 focus-visible:ring-slate-500"
            >
              Пропустить
            </button>
            <button
              type="button"
              onClick={handleSave}
              disabled={isSaving || successSaved}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#9B77F5] bg-[#9B77F5] px-4 py-1.5 text-xs font-medium text-white cursor-pointer active:scale-[0.97] active:bg-[#7a52db] hover:bg-[#8b65e8] hover:shadow-[0_0_16px_rgba(155,119,245,0.45)] hover:border-[#b494fc] transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-[#9B77F5] disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {successSaved ? (
                <>
                  <Check className="h-3.5 w-3.5 text-white" />
                  <span>Сохранено в @rules!</span>
                </>
              ) : isSaving ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>Сохранение...</span>
                </>
              ) : (
                <span>Запомнить правило в @rules</span>
              )}
            </button>
          </div>
        </div>
      </div>
    </dialog>
  );
};
