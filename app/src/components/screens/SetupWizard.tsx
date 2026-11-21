import { ArrowLeft, Sparkles } from 'lucide-react';
import type React from 'react';
import { useState } from 'react';
import { useAppStore } from '../../stores/appStore';
import { HardwareAuditStep } from '../hardware/HardwareAuditStep';
import { LiveSmokeBenchmarkStep } from '../hardware/LiveSmokeBenchmarkStep';
import { VramCalculatorWidget } from '../hardware/VramCalculatorWidget';
import { SidecarSpikeTester } from '../inference/SidecarSpikeTester';

export const SetupWizard: React.FC = () => {
  const setCurrentScreen = useAppStore((state) => state.setCurrentScreen);
  const [activeTab, setActiveTab] = useState<'audit' | 'vram' | 'benchmark' | 'spike'>('audit');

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
              <span>Назад</span>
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
          <span className="rounded bg-[var(--primary)]/10 px-2.5 py-1 text-xs font-semibold text-[var(--primary)]">
            Фаза 1: Авто-тюнер железа
          </span>
        </div>

        {/* Wizard Step Selector Bar */}
        <div className="flex items-center gap-2 border-b border-[var(--border)] pb-2 text-xs">
          <button
            type="button"
            onClick={() => setActiveTab('audit')}
            className={`rounded-lg px-3 py-1.5 font-medium transition-colors ${
              activeTab === 'audit'
                ? 'bg-[var(--primary)]/15 text-[var(--primary)] border border-[var(--primary)]/30'
                : 'text-[var(--muted-foreground)] hover:text-[var(--foreground)]'
            }`}
          >
            1. Скрининг железа (TASK-006)
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('vram')}
            className={`rounded-lg px-3 py-1.5 font-medium transition-colors ${
              activeTab === 'vram'
                ? 'bg-[var(--primary)]/15 text-[var(--primary)] border border-[var(--primary)]/30'
                : 'text-[var(--muted-foreground)] hover:text-[var(--foreground)]'
            }`}
          >
            2. Модель & VRAM (TASK-007)
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('benchmark')}
            className={`rounded-lg px-3 py-1.5 font-medium transition-colors ${
              activeTab === 'benchmark'
                ? 'bg-[var(--primary)]/15 text-[var(--primary)] border border-[var(--primary)]/30'
                : 'text-[var(--muted-foreground)] hover:text-[var(--foreground)]'
            }`}
          >
            3. Smoke-бенчмарк (TASK-008)
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('spike')}
            className={`rounded-lg px-3 py-1.5 font-medium transition-colors ${
              activeTab === 'spike'
                ? 'bg-[var(--primary)]/15 text-[var(--primary)] border border-[var(--primary)]/30'
                : 'text-[var(--muted-foreground)] hover:text-[var(--foreground)]'
            }`}
          >
            4. Ручной инференс (TASK-002)
          </button>
        </div>

        {/* Step Content */}
        {activeTab === 'audit' && (
          <HardwareAuditStep
            onComplete={() => setActiveTab('vram')}
            onBack={() => setCurrentScreen('welcome')}
          />
        )}

        {activeTab === 'vram' && (
          <VramCalculatorWidget
            onComplete={() => setActiveTab('benchmark')}
            onBack={() => setActiveTab('audit')}
          />
        )}

        {activeTab === 'benchmark' && (
          <LiveSmokeBenchmarkStep
            onComplete={() => setCurrentScreen('welcome')}
            onBack={() => setActiveTab('vram')}
          />
        )}

        {activeTab === 'spike' && (
          <div className="flex flex-col gap-6">
            <SidecarSpikeTester />
            <div className="flex justify-between pt-2">
              <button
                type="button"
                onClick={() => setActiveTab('benchmark')}
                className="rounded-lg border border-[var(--border)] bg-[var(--card)] px-4 py-2 text-xs font-medium text-[var(--foreground)] hover:border-[var(--primary)] focus-visible:ring-1 focus-visible:ring-[var(--primary)]"
              >
                Вернуться к бенчмарку
              </button>
              <button
                type="button"
                onClick={() => setCurrentScreen('welcome')}
                aria-label="Завершить настройку и перейти к работе"
                className="flex items-center gap-2 rounded-xl bg-[var(--primary)] px-5 py-2.5 text-xs font-semibold text-[var(--background)] hover:opacity-90 focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
              >
                <Sparkles className="h-4 w-4" />
                <span>Применить профиль и открыть IDE</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
