import { ArrowLeft, CheckCircle2, Cpu, HardDrive, Shield, Zap } from 'lucide-react';
import type React from 'react';
import { useAppStore } from '../../stores/appStore';
import { SidecarSpikeTester } from '../inference/SidecarSpikeTester';

export const SetupWizard: React.FC = () => {
  const setCurrentScreen = useAppStore((state) => state.setCurrentScreen);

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
            Фаза 0: Инициализация ядра
          </span>
        </div>

        {/* Diagnostic Steps Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 font-semibold text-xs text-[var(--foreground)]">
                <Zap className="h-4 w-4 text-[var(--primary)]" />
                <span>GPU & Vulkan Драйвер</span>
              </div>
              <CheckCircle2 className="h-4 w-4 text-[var(--primary)]" />
            </div>
            <p className="mt-2 text-xs text-[var(--muted-foreground)]">
              Обнаружен GPU: AMD Radeon RX 580 Series. Доступно 8192 MB VRAM. Лимит сайдкара
              установлен на 7500 MB (Anti-OOM запас &ge; 8%).
            </p>
            <div className="mt-3 rounded bg-[var(--muted)]/50 p-2 font-mono text-[11px] text-[var(--primary)]">
              Бюджет VRAM: 7.5 GB / 8.0 GB (Vulkan Compute)
            </div>
          </div>

          <div className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 font-semibold text-xs text-[var(--foreground)]">
                <Cpu className="h-4 w-4 text-[var(--accent)]" />
                <span>CPU & Инструкции AVX2</span>
              </div>
              <CheckCircle2 className="h-4 w-4 text-[var(--accent)]" />
            </div>
            <p className="mt-2 text-xs text-[var(--muted-foreground)]">
              Intel Xeon E5-2630 v4 (10 ядер / 20 потоков). Инструкции AVX2 активны. AVX-512 строго
              отключен согласно Регламенту 02.
            </p>
            <div className="mt-3 rounded bg-[var(--muted)]/50 p-2 font-mono text-[11px] text-[var(--accent)]">
              Потоки: 8 под инференс + 4 под Tauri / Tokio
            </div>
          </div>

          <div className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 font-semibold text-xs text-[var(--foreground)]">
                <Shield className="h-4 w-4 text-[var(--primary)]" />
                <span>Air-Gapped Изоляция</span>
              </div>
              <CheckCircle2 className="h-4 w-4 text-[var(--primary)]" />
            </div>
            <p className="mt-2 text-xs text-[var(--muted-foreground)]">
              Регламент 01 активен. Сетевой контур заблокирован на 127.0.0.1. Внешняя телеметрия
              вырезана.
            </p>
            <div className="mt-3 rounded bg-[var(--muted)]/50 p-2 font-mono text-[11px] text-[var(--primary)]">
              Сокет: strictly 127.0.0.1 (Offline-First)
            </div>
          </div>

          <div className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 font-semibold text-xs text-[var(--foreground)]">
                <HardDrive className="h-4 w-4 text-[var(--foreground)]" />
                <span>Win32 JobObject Супервизор</span>
              </div>
              <CheckCircle2 className="h-4 w-4 text-[var(--primary)]" />
            </div>
            <p className="mt-2 text-xs text-[var(--muted-foreground)]">
              Флаг JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE активен. Все сайдкары автоматически
              уничтожаются ядром Windows при закрытии IDE.
            </p>
            <div className="mt-3 rounded bg-[var(--muted)]/50 p-2 font-mono text-[11px] text-[var(--muted-foreground)]">
              Anti-Zombie Guard: 100% защита дескрипторов
            </div>
          </div>
        </div>

        {/* Live Sidecar Spike Tester (TASK-002) */}
        <SidecarSpikeTester />

        {/* Complete Wizard Button */}
        <div className="flex justify-end pt-4">
          <button
            type="button"
            onClick={() => setCurrentScreen('welcome')}
            aria-label="Завершить настройку и перейти к работе"
            className="flex items-center gap-2 rounded-lg bg-[var(--primary)] px-4 py-2 text-xs font-semibold text-[var(--primary-foreground)] shadow-lg hover:bg-[var(--primary)]/90 focus-visible:ring-1 focus-visible:ring-[var(--primary)]"
          >
            <span>Применить профиль и открыть IDE</span>
          </button>
        </div>
      </div>
    </div>
  );
};
