import { CheckCircle2, Cpu, FileCode2, Loader2, SkipForward, Sparkles, Square } from 'lucide-react';
import type React from 'react';
import type { GeneratedFileArtifact } from '../../core/ipc/projectWizardTypes';

const QUICK_PROMPTS: ReadonlyArray<{ label: string; prompt: string }> = [
  {
    label: 'Калькулятор себестоимости',
    prompt:
      'Создать типизированный калькулятор себестоимости рецептов с расчётом маржи и юнит-тестами.',
  },
  {
    label: 'Канбан-доска',
    prompt: 'Создать локальную Канбан-доску с колонками задач, подсчётом WIP-лимитов и тестами.',
  },
  {
    label: 'Учёт финансов',
    prompt: 'Создать модуль учёта личных доходов и расходов в микродолларах с балансом и тестами.',
  },
];

const ARTIFACT_TYPE_LABELS: Record<string, string> = {
  types: 'Типы',
  component: 'Модуль',
  test: 'Тест',
};

export interface AiKickstartStepProps {
  promptText: string;
  generatedArtifacts: GeneratedFileArtifact[];
  isGeneratingAi: boolean;
  onChangePrompt: (text: string) => void;
  onRunKickstart: () => void;
  onAbortKickstart: () => void;
  onSkipAi: () => void;
}

const GeneratedArtifactsList: React.FC<{ artifacts: GeneratedFileArtifact[] }> = ({
  artifacts,
}) => {
  if (artifacts.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-[var(--border)] bg-[var(--card)]/40 p-4 text-center text-xs text-[var(--muted-foreground)]">
        <FileCode2 className="mx-auto mb-1.5 h-5 w-5 opacity-60" />
        <p>Сгенерированные стартовые файлы (types, component, test) появятся здесь.</p>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between text-xs font-semibold text-[var(--foreground)]">
        <span>Сгенерированные артефакты ({artifacts.length})</span>
        <span className="text-[11px] font-normal text-[var(--primary)]">
          0 байт внешнего трафика (127.0.0.1)
        </span>
      </div>
      <ul className="space-y-2" aria-label="Сгенерированные файлы AI Kickstart">
        {artifacts.map((artifact) => (
          <li
            key={artifact.relativePath}
            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border)] bg-[var(--card)] px-3 py-2.5 text-xs"
          >
            <div className="flex items-center gap-2">
              <FileCode2 className="h-4 w-4 shrink-0 text-[var(--primary)]" />
              <span className="font-mono text-[var(--foreground)]">{artifact.relativePath}</span>
              <span className="rounded bg-[var(--muted)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--muted-foreground)]">
                {ARTIFACT_TYPE_LABELS[artifact.fileType] ?? artifact.fileType}
              </span>
            </div>
            {artifact.syntaxValid && (
              <span className="inline-flex items-center gap-1 rounded-full bg-[var(--primary)]/15 px-2 py-0.5 text-[10px] font-medium text-[var(--primary)]">
                <CheckCircle2 className="h-3 w-3" />
                Синтаксис проверен ✓
              </span>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
};

export const AiKickstartStep: React.FC<AiKickstartStepProps> = ({
  promptText,
  generatedArtifacts,
  isGeneratingAi,
  onChangePrompt,
  onRunKickstart,
  onAbortKickstart,
  onSkipAi,
}) => (
  <div className="flex h-full flex-col gap-4 overflow-y-auto pr-1">
    <div>
      <h3 className="text-sm font-semibold text-[var(--foreground)]">
        AI Project Kickstart (Локальный инференс)
      </h3>
      <p className="text-xs text-[var(--muted-foreground)]">
        Опишите задачу — локальный AI сгенерирует строго типизированный код без any и автотесты.
      </p>
    </div>

    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-[11px] text-[var(--muted-foreground)]">Быстрые задачи:</span>
        {QUICK_PROMPTS.map((chip) => (
          <button
            key={chip.label}
            type="button"
            disabled={isGeneratingAi}
            onClick={() => onChangePrompt(chip.prompt)}
            className="rounded-full border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 text-[11px] font-medium text-[var(--foreground)] transition-colors hover:border-[var(--primary)]/60 hover:bg-[var(--primary)]/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] disabled:opacity-50 cursor-pointer"
          >
            {chip.label}
          </button>
        ))}
      </div>

      <label htmlFor="wizard-ai-prompt" className="sr-only">
        Описание задачи для AI Project Kickstart
      </label>
      <textarea
        id="wizard-ai-prompt"
        rows={3}
        value={promptText}
        disabled={isGeneratingAi}
        onChange={(e) => onChangePrompt(e.target.value)}
        placeholder="Например: Калькулятор себестоимости кондитерских изделий с экспортом сметы..."
        className="w-full resize-none rounded-xl border border-[var(--input)] bg-[var(--background)] p-3 text-xs text-[var(--foreground)] placeholder:text-[var(--muted-foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] disabled:opacity-60"
      />

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={isGeneratingAi || !promptText.trim()}
          onClick={onRunKickstart}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--primary)] px-3.5 py-2 text-xs font-semibold text-[var(--primary-foreground)] hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] disabled:opacity-50 cursor-pointer"
        >
          {isGeneratingAi ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Sparkles className="h-3.5 w-3.5" />
          )}
          <span>Сгенерировать код (Локальный AI)</span>
        </button>

        {isGeneratingAi && (
          <button
            type="button"
            onClick={onAbortKickstart}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--destructive)]/60 bg-[var(--destructive)]/10 px-3 py-2 text-xs font-medium text-[var(--destructive)] hover:bg-[var(--destructive)]/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--destructive)] cursor-pointer"
          >
            <Square className="h-3 w-3" />
            <span>Отменить генерацию</span>
          </button>
        )}

        <button
          type="button"
          disabled={isGeneratingAi}
          onClick={onSkipAi}
          className="ml-auto inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--card)] px-3 py-2 text-xs font-medium text-[var(--muted-foreground)] hover:bg-[var(--muted)] hover:text-[var(--foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] disabled:opacity-50 cursor-pointer"
        >
          <SkipForward className="h-3.5 w-3.5" />
          <span>Пропустить AI</span>
        </button>
      </div>
    </div>

    <div className="flex items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--muted)]/40 px-3 py-2 text-[11px] text-[var(--muted-foreground)]">
      <Cpu className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
      <span>
        Генерация выполняется локально на 127.0.0.1 или через детерминированный оффлайн-генератор.
      </span>
    </div>

    <GeneratedArtifactsList artifacts={generatedArtifacts} />
  </div>
);
