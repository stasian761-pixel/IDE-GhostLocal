import { MessageSquarePlus, Sparkles, X } from 'lucide-react';
import type React from 'react';
import { useState } from 'react';
import { toast } from 'sonner';
import { useRulesStore } from '../../stores/rulesStore';

interface NaturalLanguageRuleModalProps {
  isOpen: boolean;
  onClose: () => void;
  projectId: string;
}

const PRESET_IDEAS = [
  {
    title: 'Понятный язык для людей',
    text: 'Всегда пиши и отвечай простым человеческим языком, без заумных терминов и сложного технического жаргона.',
  },
  {
    title: 'Аккуратный и гармоничный дизайн',
    text: 'Делай элементы интерфейса красивыми, кнопки закругленными с приятными мягкими цветами.',
  },
  {
    title: 'Безопасность и сохранение',
    text: 'Перед любыми изменениями всегда создавай резервную копию и объясняй, что именно будет сделано.',
  },
];

export const NaturalLanguageRuleModal: React.FC<NaturalLanguageRuleModalProps> = ({
  isOpen,
  onClose,
  projectId,
}) => {
  const createRule = useRulesStore((state) => state.createRule);
  const [promptText, setPromptText] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  if (!isOpen) return null;

  const handleCreate = async () => {
    const trimmed = promptText.trim();
    if (!trimmed) {
      toast.error('Пожалуйста, напишите, чему научить ассистента');
      return;
    }

    setIsSubmitting(true);

    // Derive a clean, human-readable title from the input text
    let title = trimmed.replace(/^(?:создай|создать|запомни|добавь)\s+правило[:\s]*/i, '').trim();
    if (title.length > 50) {
      title = `${title.slice(0, 47)}...`;
    }
    // Capitalize first letter
    title = title.charAt(0).toUpperCase() + title.slice(1);

    try {
      const created = await createRule(projectId, {
        title: title || 'Новое правило пользователя',
        instruction: trimmed,
        category: 'code_style',
        priority: 'STRICT',
        scopeGlob: '**/*',
        scopeKeywordsJson: [],
      });

      if (created) {
        toast.success(`Правило «${created.title}» сохранено и уже активно!`);
        setPromptText('');
        onClose();
      } else {
        toast.error('Не удалось сохранить правило');
      }
    } catch {
      toast.error('Ошибка сохранения правила');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <dialog
      open
      aria-modal="true"
      aria-labelledby="natural-rule-modal-title"
      className="fixed inset-0 z-50 flex h-full w-full items-center justify-center bg-black/60 backdrop-blur-sm p-4 border-none m-0 max-w-none max-h-none overflow-hidden"
    >
      <div className="flex w-full max-w-lg flex-col rounded-xl border border-[#1E293B] bg-[#141B24] shadow-2xl text-[#E2E8F0] overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#1E293B] px-5 py-4 bg-[#0E141C]">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#5BF0B8]/10 text-[#5BF0B8] border border-[#5BF0B8]/20">
              <Sparkles className="h-4 w-4" />
            </div>
            <div>
              <h3 id="natural-rule-modal-title" className="text-sm font-semibold text-[#E2E8F0]">
                Научить ассистента своими словами
              </h3>
              <p className="text-xs text-[#94A3B8]">
                Напишите простым языком — ассистент поймет и настроит всё сам
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть окно"
            className="rounded p-1 text-[#94A3B8] hover:bg-[#1E293B] hover:text-[#E2E8F0] transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex flex-col gap-4 p-5">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="human-rule-prompt" className="text-xs font-medium text-[#E2E8F0]">
              Чему научить ассистента?
            </label>
            <textarea
              id="human-rule-prompt"
              rows={4}
              value={promptText}
              onChange={(e) => setPromptText(e.target.value)}
              placeholder="Например: Всегда пиши понятным русским языком для обычных людей, без технических терминов и заумностей..."
              aria-label="Описание правила своими словами"
              className="w-full rounded-lg bg-[#0E141C] border border-[#1E293B] p-3 text-xs text-[#E2E8F0] placeholder-[#64748B] focus:border-[#5BF0B8] focus:outline-none resize-none leading-relaxed"
            />
          </div>

          {/* Quick presets */}
          <div className="flex flex-col gap-2">
            <span className="text-[11px] font-medium text-[#94A3B8]">
              Или выберите готовый пример в один клик:
            </span>
            <div className="flex flex-col gap-1.5">
              {PRESET_IDEAS.map((preset) => (
                <button
                  key={preset.title}
                  type="button"
                  onClick={() => setPromptText(preset.text)}
                  className="flex items-start gap-2 rounded-lg border border-[#1E293B] bg-[#0E141C]/60 p-2 text-left text-xs text-[#94A3B8] hover:border-[#5BF0B8]/40 hover:bg-[#1E293B]/40 hover:text-[#E2E8F0] transition-all"
                >
                  <MessageSquarePlus className="h-3.5 w-3.5 text-[#5BF0B8] mt-0.5 shrink-0" />
                  <div className="flex flex-col min-w-0">
                    <span className="font-medium text-[#E2E8F0]">{preset.title}</span>
                    <span className="text-[11px] text-[#64748B] line-clamp-1">{preset.text}</span>
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 border-t border-[#1E293B] bg-[#0E141C] px-5 py-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg px-3 py-1.5 text-xs font-medium text-[#94A3B8] hover:bg-[#1E293B] hover:text-[#E2E8F0] transition-colors"
          >
            Отмена
          </button>
          <button
            type="button"
            onClick={handleCreate}
            disabled={isSubmitting || !promptText.trim()}
            className={`flex items-center gap-1.5 rounded-lg px-4 py-1.5 text-xs font-semibold text-[#0E141C] transition-all ${
              promptText.trim() && !isSubmitting
                ? 'bg-[#5BF0B8] hover:bg-[#5BF0B8]/90 shadow-lg shadow-[#5BF0B8]/20 cursor-pointer'
                : 'bg-[#5BF0B8]/40 text-[#0E141C]/50 cursor-not-allowed'
            }`}
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>{isSubmitting ? 'Сохранение...' : 'Запомнить правило'}</span>
          </button>
        </div>
      </div>
    </dialog>
  );
};
