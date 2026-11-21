import { ArrowLeft, RefreshCw } from 'lucide-react';
import type React from 'react';
import { useAppStore } from '../../stores/appStore';
import { useWizardStore } from '../../stores/wizardStore';
import { HardwareAuditStep } from '../hardware/HardwareAuditStep';
import { LiveSmokeBenchmarkStep } from '../hardware/LiveSmokeBenchmarkStep';
import { VramCalculatorWidget } from '../hardware/VramCalculatorWidget';
import { FinalReadinessStep } from '../wizard/FinalReadinessStep';
import { PrivacyStep } from '../wizard/PrivacyStep';
import { WizardStepController } from '../wizard/WizardStepController';

export const SetupWizard: React.FC = () => {
  const setCurrentScreen = useAppStore((state) => state.setCurrentScreen);
  const {
    currentStep,
    setStep,
    nextStep,
    prevStep,
    setHardwareReport,
    setVramConfig,
    resetWizard,
  } = useWizardStore();

  return (
    <div className="flex h-full w-full flex-col overflow-y-auto bg-[var(--background)] p-6 text-[var(--foreground)]">
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-6">
        {/* Wizard Header */}
        <div className="flex items-center justify-between border-b border-[var(--border)] pb-4">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setCurrentScreen('welcome')}
              aria-label="Вернуться на экран приветствия"
              className="flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--card)] px-3 py-1.5 text-xs text-[var(--foreground)] hover:border-[var(--primary)] focus-visible:ring-1 focus-visible:ring-[var(--primary)]"
            >
              <ArrowLeft className="h-4 w-4" />
              <span>В главное меню</span>
            </button>
            <div>
              <h1 className="text-base font-bold font-[var(--font-display)] text-[var(--foreground)]">
                Мастер оборудования & Профиль производительности
              </h1>
              <p className="text-xs text-[var(--muted-foreground)]">
                Автоматическая настройка под AMD Radeon RX 580 (8GB) и Intel Xeon E5-2630 v4
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={resetWizard}
              title="Сбросить все шаги мастера"
              aria-label="Сбросить шаги мастера"
              className="p-1.5 rounded-lg border border-[var(--border)] text-[var(--muted-foreground)] hover:text-[var(--foreground)] hover:border-[var(--primary)]"
            >
              <RefreshCw className="h-3.5 w-3.5" />
            </button>
            <span className="rounded bg-[var(--primary)]/10 px-2.5 py-1 text-xs font-semibold text-[var(--primary)]">
              Фаза 1: Авто-тюнер железа
            </span>
          </div>
        </div>

        {/* 5-Step Navigation Controller */}
        <WizardStepController />

        {/* Step 1: Privacy / Security Mode */}
        {currentStep === 1 && (
          <PrivacyStep onComplete={nextStep} />
        )}

        {/* Step 2: Hardware Discovery & Vulkan Check (TASK-006) */}
        {currentStep === 2 && (
          <HardwareAuditStep
            onComplete={() => {
              nextStep();
            }}
            onBack={prevStep}
          />
        )}

        {/* Step 3: Model Selection & VRAM Calculator (TASK-007) */}
        {currentStep === 3 && (
          <VramCalculatorWidget
            onComplete={(config) => {
              setVramConfig(config);
              nextStep();
            }}
            onBack={prevStep}
          />
        )}

        {/* Step 4: Live Smoke Benchmark (TASK-008) */}
        {currentStep === 4 && (
          <LiveSmokeBenchmarkStep
            synthetic={true}
            onComplete={nextStep}
            onBack={prevStep}
          />
        )}

        {/* Step 5: Final Readiness Certificate (TASK-009) */}
        {currentStep === 5 && (
          <FinalReadinessStep
            onBack={prevStep}
            onFinish={() => setCurrentScreen('welcome')}
          />
        )}
      </div>
    </div>
  );
};
