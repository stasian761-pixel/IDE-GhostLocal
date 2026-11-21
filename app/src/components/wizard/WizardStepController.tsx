import { Award, Check, Cpu, Layers, PlayCircle, Shield } from 'lucide-react';
import type React from 'react';
import { type WizardStepNumber, useWizardStore } from '../../stores/wizardStore';

export interface StepItem {
  step: WizardStepNumber;
  title: string;
  icon: React.ComponentType<{ className?: string }>;
}

export const WIZARD_STEPS: StepItem[] = [
  { step: 1, title: 'Приватность', icon: Shield },
  { step: 2, title: 'Аудит железа', icon: Cpu },
  { step: 3, title: 'Модель & VRAM', icon: Layers },
  { step: 4, title: 'Бенчмарк', icon: PlayCircle },
  { step: 5, title: 'Готовность', icon: Award },
];

export const WizardStepController: React.FC = () => {
  const { currentStep, completedSteps, setStep, canGoToStep } = useWizardStore();

  return (
    <nav
      aria-label="Навигация по шагам мастера настройки"
      className="w-full flex items-center justify-between px-6 py-3.5 bg-[var(--card)] border border-[var(--border)] rounded-xl"
    >
      {WIZARD_STEPS.map(({ step, title, icon: Icon }, index) => {
        const isCurrent = currentStep === step;
        const isDone = completedSteps.includes(step);
        const canClick = canGoToStep(step);

        return (
          <div key={step} className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => canClick && setStep(step)}
              disabled={!canClick}
              aria-current={isCurrent ? 'step' : undefined}
              aria-label={`Шаг ${step}: ${title}${isDone ? ' (Завершен)' : ''}`}
              className={`flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs font-semibold transition-all focus-visible:ring-1 focus-visible:ring-[var(--primary)] ${
                isDone
                  ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-400 hover:bg-emerald-500/25 cursor-pointer'
                  : isCurrent
                    ? 'bg-[var(--primary)]/15 border-[var(--primary)] text-[var(--primary)] ring-2 ring-[var(--primary)]/30'
                    : 'bg-[var(--background)] border-[var(--border)] text-[var(--muted-foreground)] opacity-50 cursor-not-allowed'
              }`}
            >
              <span className="flex items-center justify-center w-4 h-4 rounded-full text-[10px]">
                {isDone ? <Check className="w-3.5 h-3.5" /> : <Icon className="w-3.5 h-3.5" />}
              </span>
              <span className="hidden sm:inline font-medium">{title}</span>
            </button>

            {index < WIZARD_STEPS.length - 1 && (
              <div
                aria-hidden="true"
                className={`hidden md:block w-8 lg:w-12 h-[1px] transition-colors ${
                  isDone ? 'bg-emerald-500/40' : 'bg-[var(--border)]'
                }`}
              />
            )}
          </div>
        );
      })}
    </nav>
  );
};
