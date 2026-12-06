import { Bot, Loader2, Plus, Sparkles, Trash2 } from 'lucide-react';
import type React from 'react';
import { useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import {
  type AiSkillRecord,
  type AiSkillTargetAgent,
  MAX_AI_SKILL_TOKENS_BUDGET,
  type UpsertAiSkillRequest,
} from '../../core/ipc/mcpSupervisorTypes';
import { useMcpSupervisorStore } from '../../stores/mcpSupervisorStore';

const TARGET_AGENT_LABELS: Record<AiSkillTargetAgent, string> = {
  coder: 'Кодер',
  reviewer: 'Ревьюер',
  both: 'Оба',
};

function validateSkillDraft(
  name: string,
  triggerSymbol: string,
  maxTokensBudget: number,
): string | null {
  if (!name.trim()) {
    return 'Укажите название AI-навыка.';
  }
  const trigger = triggerSymbol.trim();
  if (!trigger.startsWith('/') || trigger.length < 2 || /\s/.test(trigger)) {
    return 'Триггер должен начинаться с «/» и не содержать пробелов (например, /audit).';
  }
  if (
    !Number.isFinite(maxTokensBudget) ||
    maxTokensBudget < 1 ||
    maxTokensBudget > MAX_AI_SKILL_TOKENS_BUDGET
  ) {
    return `Бюджет токенов должен быть от 1 до ${MAX_AI_SKILL_TOKENS_BUDGET}.`;
  }
  return null;
}

const SkillCard: React.FC<{
  skill: AiSkillRecord;
  isBusy: boolean;
  onToggle: (id: string, enabled: boolean) => void;
  onDelete: (id: string) => void;
}> = ({ skill, isBusy, onToggle, onDelete }) => (
  <li className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-4">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0 flex-1 space-y-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-semibold text-[var(--foreground)]">{skill.name}</span>
          <span className="rounded-md bg-[var(--primary)]/15 px-2 py-0.5 font-mono text-[11px] font-medium text-[var(--primary)]">
            {skill.triggerSymbol}
          </span>
          <span className="rounded-md bg-[var(--accent)]/15 px-2 py-0.5 text-[11px] font-medium text-[var(--accent)]">
            {TARGET_AGENT_LABELS[skill.targetAgent]}
          </span>
          <span className="rounded-md border border-[var(--border)] bg-[var(--background)] px-2 py-0.5 text-[11px] text-[var(--muted-foreground)]">
            {skill.maxTokensBudget} / {MAX_AI_SKILL_TOKENS_BUDGET} токенов
          </span>
        </div>
        {skill.systemPrompt && (
          <p className="line-clamp-2 text-xs text-[var(--muted-foreground)]">
            {skill.systemPrompt}
          </p>
        )}
        {skill.rules.length > 0 && (
          <p className="text-[11px] text-[var(--muted-foreground)]">
            Правил: {skill.rules.length} • {skill.rules.join(' · ')}
          </p>
        )}
      </div>

      <div className="flex items-center gap-2">
        <button
          type="button"
          role="switch"
          aria-checked={skill.isEnabled}
          aria-label={`Переключить навык ${skill.name}`}
          disabled={isBusy}
          onClick={() => onToggle(skill.id, !skill.isEnabled)}
          className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] disabled:opacity-50 ${
            skill.isEnabled ? 'bg-[var(--primary)]' : 'bg-[var(--muted)]'
          }`}
        >
          <span
            className={`inline-block h-3.5 w-3.5 rounded-full bg-[var(--background)] transition-transform ${
              skill.isEnabled ? 'translate-x-4' : 'translate-x-1'
            }`}
          />
        </button>

        <button
          type="button"
          disabled={isBusy}
          aria-label={`Удалить навык ${skill.name}`}
          onClick={() => onDelete(skill.id)}
          className="rounded-lg p-1.5 text-[var(--muted-foreground)] hover:bg-[var(--destructive)]/15 hover:text-[var(--destructive)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--destructive)] disabled:opacity-50"
        >
          <Trash2 className="h-4 w-4" />
        </button>
      </div>
    </div>
  </li>
);

const CreateSkillForm: React.FC<{
  isBusy: boolean;
  onSubmit: (req: UpsertAiSkillRequest) => Promise<AiSkillRecord | null>;
}> = ({ isBusy, onSubmit }) => {
  const [name, setName] = useState('');
  const [triggerSymbol, setTriggerSymbol] = useState('/skill');
  const [targetAgent, setTargetAgent] = useState<AiSkillTargetAgent>('both');
  const [maxTokensBudget, setMaxTokensBudget] = useState('1200');
  const [systemPrompt, setSystemPrompt] = useState('');
  const [rulesText, setRulesText] = useState('');
  const [validationError, setValidationError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const parsedTokens = Number(maxTokensBudget);
    const err = validateSkillDraft(name, triggerSymbol, parsedTokens);
    if (err) {
      setValidationError(err);
      return;
    }
    setValidationError(null);
    const rules = rulesText
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);
    const saved = await onSubmit({
      name: name.trim(),
      triggerSymbol: triggerSymbol.trim(),
      targetAgent,
      systemPrompt: systemPrompt.trim(),
      rules,
      maxTokensBudget: Math.trunc(parsedTokens),
      isEnabled: true,
    });
    if (saved) {
      setName('');
      setTriggerSymbol('/skill');
      setSystemPrompt('');
      setRulesText('');
      setMaxTokensBudget('1200');
    }
  };

  return (
    <form
      onSubmit={(e) => void handleSubmit(e)}
      className="space-y-3 rounded-xl border border-[var(--border)] bg-[var(--card)] p-4"
    >
      <div className="flex items-center gap-2 text-xs font-semibold text-[var(--foreground)]">
        <Plus className="h-4 w-4 text-[var(--primary)]" />
        <span>Новый оркестрационный AI-навык</span>
      </div>

      {validationError && (
        <div
          role="alert"
          className="rounded-lg border border-[var(--destructive)]/40 bg-[var(--destructive)]/10 px-3 py-2 text-xs text-[var(--destructive)]"
        >
          {validationError}
        </div>
      )}

      <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
        <label className="space-y-1 text-[11px] text-[var(--muted-foreground)]">
          <span>Название</span>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Аудит безопасности"
            className="h-8 w-full rounded-lg border border-[var(--input)] bg-[var(--background)] px-2.5 text-xs text-[var(--foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
          />
        </label>

        <label className="space-y-1 text-[11px] text-[var(--muted-foreground)]">
          <span>Триггер (/skill)</span>
          <input
            type="text"
            value={triggerSymbol}
            onChange={(e) => setTriggerSymbol(e.target.value)}
            placeholder="/security-audit"
            className="h-8 w-full rounded-lg border border-[var(--input)] bg-[var(--background)] px-2.5 font-mono text-xs text-[var(--foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
          />
        </label>

        <label className="space-y-1 text-[11px] text-[var(--muted-foreground)]">
          <span>Субагент</span>
          <select
            value={targetAgent}
            onChange={(e) => setTargetAgent(e.target.value as AiSkillTargetAgent)}
            className="h-8 w-full rounded-lg border border-[var(--input)] bg-[var(--background)] px-2 text-xs text-[var(--foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
          >
            <option value="coder">Кодер</option>
            <option value="reviewer">Ревьюер</option>
            <option value="both">Оба</option>
          </select>
        </label>

        <label className="space-y-1 text-[11px] text-[var(--muted-foreground)]">
          <span>Лимит токенов (≤ 2000)</span>
          <input
            type="number"
            min={1}
            value={maxTokensBudget}
            onChange={(e) => setMaxTokensBudget(e.target.value)}
            className="h-8 w-full rounded-lg border border-[var(--input)] bg-[var(--background)] px-2.5 text-xs text-[var(--foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
          />
        </label>
      </div>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <label className="space-y-1 text-[11px] text-[var(--muted-foreground)]">
          <span>Системная инструкция</span>
          <textarea
            rows={2}
            value={systemPrompt}
            onChange={(e) => setSystemPrompt(e.target.value)}
            placeholder="Проверяй инварианты Air-Gapped Shield и отсутствие .unwrap()"
            className="w-full rounded-lg border border-[var(--input)] bg-[var(--background)] p-2 text-xs text-[var(--foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
          />
        </label>

        <label className="space-y-1 text-[11px] text-[var(--muted-foreground)]">
          <span>Правила (по одному на строку)</span>
          <textarea
            rows={2}
            value={rulesText}
            onChange={(e) => setRulesText(e.target.value)}
            placeholder="Запретить any в TypeScript"
            className="w-full rounded-lg border border-[var(--input)] bg-[var(--background)] p-2 text-xs text-[var(--foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
          />
        </label>
      </div>

      <div className="flex justify-end">
        <button
          type="submit"
          disabled={isBusy}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--primary)] px-3 text-xs font-semibold text-[var(--primary-foreground)] hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] disabled:opacity-50"
        >
          <Sparkles className="h-3.5 w-3.5" />
          <span>Создать AI-навык</span>
        </button>
      </div>
    </form>
  );
};

export const AiSkillsManagerTab: React.FC = () => {
  const { skills, isLoading, isBusy } = useMcpSupervisorStore(
    useShallow((s) => ({
      skills: s.skills,
      isLoading: s.isLoading,
      isBusy: s.isBusy,
    })),
  );
  const upsertSkill = useMcpSupervisorStore((s) => s.upsertSkill);
  const toggleSkill = useMcpSupervisorStore((s) => s.toggleSkill);
  const deleteSkill = useMcpSupervisorStore((s) => s.deleteSkill);

  return (
    <div className="flex h-full flex-col gap-4 overflow-y-auto p-5">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-[var(--foreground)]">
            Реестр оркестрационных AI-навыков
          </h3>
          <p className="text-xs text-[var(--muted-foreground)]">
            Привязка команд «/skill» к субагентам «Кодер» / «Ревьюер» с жёстким лимитом контекста ≤{' '}
            {MAX_AI_SKILL_TOKENS_BUDGET} токенов.
          </p>
        </div>
        <span className="rounded-md bg-[var(--card)] px-2.5 py-1 text-xs text-[var(--muted-foreground)]">
          Всего навыков: {skills.length}
        </span>
      </div>

      <CreateSkillForm isBusy={isBusy} onSubmit={upsertSkill} />

      {isLoading ? (
        <div
          role="status"
          className="flex flex-1 items-center justify-center gap-2 text-xs text-[var(--muted-foreground)]"
        >
          <Loader2 className="h-4 w-4 animate-spin text-[var(--primary)]" />
          <span>Загрузка реестра AI-навыков...</span>
        </div>
      ) : skills.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center rounded-xl border border-dashed border-[var(--border)] p-8 text-center text-xs text-[var(--muted-foreground)]">
          <Bot className="mb-2 h-6 w-6 opacity-60" />
          <p className="font-medium text-[var(--foreground)]">AI-навыки пока не добавлены</p>
          <p className="mt-1">Создайте первый навык с префиксом «/» выше.</p>
        </div>
      ) : (
        <ul className="space-y-2.5" aria-label="Список AI-навыков">
          {skills.map((skill) => (
            <SkillCard
              key={skill.id}
              skill={skill}
              isBusy={isBusy}
              onToggle={(id, enabled) => void toggleSkill(id, enabled)}
              onDelete={(id) => void deleteSkill(id)}
            />
          ))}
        </ul>
      )}
    </div>
  );
};
