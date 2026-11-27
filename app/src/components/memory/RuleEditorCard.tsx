import { Check, ChevronDown, ChevronRight, Code2, Lock, Save, Trash2, Unlock } from 'lucide-react';
import type React from 'react';
import { useEffect, useState } from 'react';
import {
  type LearnedRule,
  type RuleCategory,
  type RulePriority,
  useRulesStore,
} from '../../stores/rulesStore';

interface RuleEditorCardProps {
  rule: LearnedRule | null;
  onDeleteSuccess?: () => void;
}

export const RuleEditorCard: React.FC<RuleEditorCardProps> = ({ rule, onDeleteSuccess }) => {
  const updateRule = useRulesStore((state) => state.updateRule);
  const deleteRule = useRulesStore((state) => state.deleteRule);
  const isSaving = useRulesStore((state) => state.isSaving);

  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<RuleCategory>('code_style');
  const [priority, setPriority] = useState<RulePriority>('PREFERRED');
  const [instruction, setInstruction] = useState('');
  const [scopeGlob, setScopeGlob] = useState('**/*');
  const [keywords, setKeywords] = useState('');
  const [examplesBad, setExamplesBad] = useState('');
  const [examplesGood, setExamplesGood] = useState('');
  const [isPrivate, setIsPrivate] = useState(false);
  const [isDirty, setIsDirty] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);

  useEffect(() => {
    if (rule) {
      setTitle(rule.title);
      setCategory(rule.category);
      setPriority(rule.priority);
      setInstruction(rule.instruction);
      setScopeGlob(rule.scopeGlob);
      setKeywords(rule.scopeKeywordsJson.join(', '));
      setExamplesBad(rule.examplesBad || '');
      setExamplesGood(rule.examplesGood || '');
      setIsPrivate(rule.isPrivate);
      setIsDirty(false);
      setSaveSuccess(false);
    }
  }, [rule]);

  if (!rule) {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center p-8 text-center text-[#64748B] bg-[#0E141C]">
        <Code2 className="h-10 w-10 mb-3 opacity-30 text-[#5BF0B8]" />
        <h3 className="text-sm font-semibold text-[#E2E8F0]">Правило не выбрано</h3>
        <p className="text-xs text-[#64748B] mt-1 max-w-sm">
          Выберите правило из списка слева для просмотра и редактирования, либо создайте новое
          правило своими словами по кнопке «Создать».
        </p>
      </div>
    );
  }

  const handleSave = async () => {
    const kwList = keywords
      .split(',')
      .map((k) => k.trim())
      .filter((k) => k.length > 0);

    const updated: LearnedRule = {
      ...rule,
      title,
      category,
      priority,
      instruction,
      scopeGlob,
      scopeKeywordsJson: kwList,
      examplesBad: examplesBad.trim() ? examplesBad : undefined,
      examplesGood: examplesGood.trim() ? examplesGood : undefined,
      isPrivate,
    };

    await updateRule(rule.projectId, updated);
    setIsDirty(false);
    setSaveSuccess(true);
    setTimeout(() => setSaveSuccess(false), 2500);
  };

  const handleDelete = async () => {
    if (
      window.confirm(`Вы уверены, что хотите удалить правило #${rule.ruleCode}: "${rule.title}"?`)
    ) {
      await deleteRule(rule.projectId, rule.id, true);
      onDeleteSuccess?.();
    }
  };

  return (
    <div className="flex h-full w-full flex-col overflow-y-auto bg-[#0E141C] p-4 text-[#E2E8F0]">
      {/* Header bar */}
      <div className="flex items-center justify-between pb-3 border-b border-[#1E293B]">
        <div className="flex items-center gap-2 min-w-0">
          <span className="font-mono text-xs font-bold text-[#5BF0B8] shrink-0">
            #{rule.ruleCode}
          </span>
          <span className="text-xs text-[#94A3B8]">Ревизия v{rule.revision}</span>
          {rule.contentHash && (
            <span className="text-[10px] font-mono text-[#64748B] truncate max-w-[120px]">
              {rule.contentHash.slice(0, 10)}...
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          {saveSuccess && (
            <span className="flex items-center gap-1 text-[11px] text-emerald-400 font-medium">
              <Check className="h-3.5 w-3.5" />
              <span>Сохранено!</span>
            </span>
          )}
          <button
            type="button"
            onClick={handleDelete}
            aria-label="Удалить правило"
            title="Удалить правило"
            className="flex items-center gap-1 rounded bg-red-500/10 border border-red-500/20 px-2 py-1 text-[11px] font-medium text-red-400 hover:bg-red-500/20 focus-visible:ring-1 focus-visible:ring-red-400"
          >
            <Trash2 className="h-3 w-3" />
            <span>Удалить</span>
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={isSaving || !isDirty}
            aria-label="Сохранить изменения правила"
            className={`flex items-center gap-1 rounded px-3 py-1 text-[11px] font-semibold text-[#0E141C] transition-all focus-visible:ring-1 focus-visible:ring-[#5BF0B8] ${
              isDirty
                ? 'bg-[#5BF0B8] hover:bg-[#5BF0B8]/90 cursor-pointer shadow-md'
                : 'bg-[#5BF0B8]/40 text-[#0E141C]/60 cursor-not-allowed'
            }`}
          >
            <Save className="h-3 w-3" />
            <span>{isSaving ? 'Сохранение...' : 'Сохранить'}</span>
          </button>
        </div>
      </div>

      {/* Main form */}
      <div className="flex flex-col gap-4 py-4">
        {/* Title */}
        <div className="flex flex-col gap-1">
          <label htmlFor="rule-title-input" className="text-xs font-medium text-[#94A3B8]">
            Название правила:
          </label>
          <input
            id="rule-title-input"
            type="text"
            value={title}
            onChange={(e) => {
              setTitle(e.target.value);
              setIsDirty(true);
            }}
            placeholder="Например: Полный запрет использования типа any"
            aria-label="Название правила"
            className="rounded bg-[#141B24] border border-[#1E293B] px-3 py-1.5 text-xs text-[#E2E8F0] placeholder-[#64748B] focus:border-[#5BF0B8] focus:outline-none"
          />
        </div>

        {/* Instruction textarea */}
        <div className="flex flex-col gap-1">
          <div className="flex items-center justify-between">
            <label
              htmlFor="rule-instruction-textarea"
              className="text-xs font-medium text-[#94A3B8]"
            >
              Чему научить ассистента (описание правила простыми словами):
            </label>
            <span className="text-[10px] text-[#64748B]">
              Учитывается ассистентом при каждом ответе
            </span>
          </div>
          <textarea
            id="rule-instruction-textarea"
            rows={4}
            value={instruction}
            onChange={(e) => {
              setInstruction(e.target.value);
              setIsDirty(true);
            }}
            placeholder="Опишите четкую директиву: что модель обязана или не имеет права делать..."
            aria-label="Инструкция правила"
            className="w-full rounded bg-[#141B24] border border-[#1E293B] p-2.5 text-xs text-[#E2E8F0] placeholder-[#64748B] focus:border-[#5BF0B8] focus:outline-none resize-none leading-relaxed"
          />
        </div>

        {/* Category & Priority grid */}
        <div className="grid grid-cols-2 gap-3">
          <div className="flex flex-col gap-1">
            <label htmlFor="rule-category-select" className="text-xs font-medium text-[#94A3B8]">
              К чему относится:
            </label>
            <select
              id="rule-category-select"
              value={category}
              onChange={(e) => {
                setCategory(e.target.value as RuleCategory);
                setIsDirty(true);
              }}
              aria-label="Категория правила"
              className="rounded bg-[#141B24] border border-[#1E293B] px-2.5 py-1.5 text-xs text-[#E2E8F0] focus:border-[#5BF0B8] focus:outline-none"
            >
              <option value="code_style">Код и оформление</option>
              <option value="architecture">Архитектура и структура</option>
              <option value="antipattern_rollback">Антипаттерн из отката</option>
              <option value="testing_nfr">Тестирование и качество</option>
              <option value="security_offline">Безопасность и Offline</option>
            </select>
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor="rule-priority-select" className="text-xs font-medium text-[#94A3B8]">
              Насколько строго соблюдать:
            </label>
            <select
              id="rule-priority-select"
              value={priority}
              onChange={(e) => {
                setPriority(e.target.value as RulePriority);
                setIsDirty(true);
              }}
              aria-label="Приоритет правила"
              className="rounded bg-[#141B24] border border-[#1E293B] px-2.5 py-1.5 text-xs text-[#E2E8F0] focus:border-[#5BF0B8] focus:outline-none"
            >
              <option value="STRICT">🔴 Обязательно (строгий запрет)</option>
              <option value="PREFERRED">🟡 Желательно (по возможности)</option>
              <option value="ADVISORY">🔵 Рекомендация (совет)</option>
            </select>
          </div>
        </div>

        {/* Examples (Side-by-side) */}
        <div className="flex flex-col gap-2 pt-2 border-t border-[#1E293B]">
          <span className="text-xs font-semibold text-[#9B77F5] tracking-wide">
            💡 Примеры для ассистента («Как надо» и «Как не надо»):
          </span>

          <div className="grid grid-cols-2 gap-3">
            {/* Bad Example */}
            <div className="flex flex-col gap-1">
              <label
                htmlFor="rule-examples-bad-textarea"
                className="text-[11px] font-medium text-red-400 flex items-center gap-1"
              >
                <span>❌ КАК НЕЛЬЗЯ:</span>
              </label>
              <textarea
                id="rule-examples-bad-textarea"
                rows={4}
                value={examplesBad}
                onChange={(e) => {
                  setExamplesBad(e.target.value);
                  setIsDirty(true);
                }}
                placeholder="Пример нежелательного действия..."
                aria-label="Пример как нельзя"
                className="w-full rounded bg-[#141B24] border border-red-500/20 text-[11px] text-red-300 p-2 focus:border-red-400 focus:outline-none resize-none"
              />
            </div>

            {/* Good Example */}
            <div className="flex flex-col gap-1">
              <label
                htmlFor="rule-examples-good-textarea"
                className="text-[11px] font-medium text-emerald-400 flex items-center gap-1"
              >
                <span>✅ КАК НАДО:</span>
              </label>
              <textarea
                id="rule-examples-good-textarea"
                rows={4}
                value={examplesGood}
                onChange={(e) => {
                  setExamplesGood(e.target.value);
                  setIsDirty(true);
                }}
                placeholder="Пример правильного действия..."
                aria-label="Пример как надо"
                className="w-full rounded bg-[#141B24] border border-emerald-500/20 text-[11px] text-emerald-300 p-2 focus:border-emerald-400 focus:outline-none resize-none"
              />
            </div>
          </div>
        </div>

        {/* Advanced settings accordion (for tech users) */}
        <div className="border border-[#1E293B] rounded-lg overflow-hidden bg-[#141B24]/40 mt-1">
          <button
            type="button"
            onClick={() => setShowAdvanced(!showAdvanced)}
            className="flex items-center justify-between w-full p-2.5 text-xs text-[#94A3B8] hover:text-[#E2E8F0] hover:bg-[#1E293B]/30 transition-colors"
          >
            <span className="flex items-center gap-1.5 font-medium">
              {showAdvanced ? (
                <ChevronDown className="h-3.5 w-3.5 text-[#5BF0B8]" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5 text-[#94A3B8]" />
              )}
              ⚙️ Дополнительные технические параметры (для разработчиков)
            </span>
            <span className="text-[10px] text-[#64748B]">
              {showAdvanced ? 'Свернуть' : 'Развернуть'}
            </span>
          </button>

          {showAdvanced && (
            <div className="p-3 border-t border-[#1E293B] flex flex-col gap-3 bg-[#0E141C]/50">
              <div className="grid grid-cols-2 gap-3">
                <div className="flex flex-col gap-1">
                  <label
                    htmlFor="rule-scope-glob-input"
                    className="text-xs font-medium text-[#94A3B8]"
                  >
                    Область файлов (Glob):
                  </label>
                  <input
                    id="rule-scope-glob-input"
                    type="text"
                    value={scopeGlob}
                    onChange={(e) => {
                      setScopeGlob(e.target.value);
                      setIsDirty(true);
                    }}
                    placeholder="**/*"
                    aria-label="Область применения glob"
                    className="rounded bg-[#141B24] border border-[#1E293B] px-3 py-1.5 font-mono text-xs text-[#5BF0B8] placeholder-[#64748B] focus:border-[#5BF0B8] focus:outline-none"
                  />
                </div>

                <div className="flex flex-col gap-1">
                  <label
                    htmlFor="rule-keywords-input"
                    className="text-xs font-medium text-[#94A3B8]"
                  >
                    Ключевые слова:
                  </label>
                  <input
                    id="rule-keywords-input"
                    type="text"
                    value={keywords}
                    onChange={(e) => {
                      setKeywords(e.target.value);
                      setIsDirty(true);
                    }}
                    placeholder="слова через запятую"
                    aria-label="Ключевые слова через запятую"
                    className="rounded bg-[#141B24] border border-[#1E293B] px-3 py-1.5 text-xs text-[#E2E8F0] placeholder-[#64748B] focus:border-[#5BF0B8] focus:outline-none"
                  />
                </div>
              </div>

              {/* Private toggle */}
              <div className="flex items-center gap-2 pt-1">
                <input
                  id="rule-is-private-checkbox"
                  type="checkbox"
                  checked={isPrivate}
                  onChange={(e) => {
                    setIsPrivate(e.target.checked);
                    setIsDirty(true);
                  }}
                  className="rounded border-[#1E293B] text-[#5BF0B8] focus:ring-[#5BF0B8]"
                />
                <label
                  htmlFor="rule-is-private-checkbox"
                  className="text-xs text-[#94A3B8] cursor-pointer flex items-center gap-1"
                >
                  {isPrivate ? (
                    <Lock className="h-3 w-3 text-amber-400" />
                  ) : (
                    <Unlock className="h-3 w-3 text-[#64748B]" />
                  )}
                  <span>Приватное правило (не экспортировать в командный Git-репозиторий)</span>
                </label>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
