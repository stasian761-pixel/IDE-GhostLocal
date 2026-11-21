import { ArrowRight, Check, Lock, Shield, ShieldCheck } from 'lucide-react';
import type React from 'react';
import { useWizardStore } from '../../stores/wizardStore';

export interface PrivacyStepProps {
  onComplete: () => void;
}

export const PrivacyStep: React.FC<PrivacyStepProps> = ({ onComplete }) => {
  const { selectedMode, setSelectedMode } = useWizardStore();

  const handleSelect = (mode: 'air_gapped' | 'hybrid') => {
    setSelectedMode(mode);
  };

  return (
    <section
      aria-label="Выбор режима сетевой изоляции и приватности"
      className="flex flex-col gap-6"
    >
      <div className="flex flex-col gap-1">
        <h2 className="text-base font-semibold text-[var(--foreground)] flex items-center gap-2">
          <Shield className="h-4 w-4 text-[var(--primary)]" />
          <span>Шаг 1: Контур безопасности и приватность данных</span>
        </h2>
        <p className="text-xs text-[var(--muted-foreground)]">
          LocalGhost IDE гарантирует 100% локальный инференс без утечки кода в облако. Выберите
          предпочитаемый режим работы сетевого экрана.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Option 1: 100% Air-Gapped Shield */}
        <button
          type="button"
          onClick={() => handleSelect('air_gapped')}
          aria-pressed={selectedMode === 'air_gapped'}
          className={`flex flex-col gap-3 p-5 rounded-xl border text-left transition-all relative ${
            selectedMode === 'air_gapped'
              ? 'border-[var(--primary)] bg-[var(--primary)]/10 ring-1 ring-[var(--primary)]'
              : 'border-[var(--border)] bg-[var(--card)] hover:border-[var(--border)]/80 hover:bg-[var(--card)]/80'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-2 text-sm font-bold text-[var(--foreground)]">
              <ShieldCheck className="h-4 w-4 text-emerald-400" />
              <span>100% Air-Gapped Shield</span>
            </span>
            {selectedMode === 'air_gapped' && (
              <Check className="h-4 w-4 text-[var(--primary)] shrink-0" />
            )}
          </div>

          <p className="text-xs text-[var(--muted-foreground)] leading-relaxed">
            Полная сетевая изоляция. Доступ разрешен исключительно к локальному сокету{' '}
            <code className="px-1 py-0.5 rounded bg-[var(--background)] font-mono text-[var(--primary)]">
              127.0.0.1
            </code>
            . Любые попытки внешних исходящих соединений блокируются ядром на аппаратном уровне.
          </p>

          <div className="mt-auto pt-2 flex items-center gap-2 text-[11px] font-semibold text-emerald-400">
            <Lock className="h-3.5 w-3.5" />
            <span>Максимальная безопасность коммерческого кода</span>
          </div>
        </button>

        {/* Option 2: Hybrid Gateway */}
        <button
          type="button"
          onClick={() => handleSelect('hybrid')}
          aria-pressed={selectedMode === 'hybrid'}
          className={`flex flex-col gap-3 p-5 rounded-xl border text-left transition-all relative ${
            selectedMode === 'hybrid'
              ? 'border-[var(--primary)] bg-[var(--primary)]/10 ring-1 ring-[var(--primary)]'
              : 'border-[var(--border)] bg-[var(--card)] hover:border-[var(--border)]/80 hover:bg-[var(--card)]/80'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-2 text-sm font-bold text-[var(--foreground)]">
              <Shield className="h-4 w-4 text-cyan-400" />
              <span>Гибридный шлюз (С подтверждением)</span>
            </span>
            {selectedMode === 'hybrid' && (
              <Check className="h-4 w-4 text-[var(--primary)] shrink-0" />
            )}
          </div>

          <p className="text-xs text-[var(--muted-foreground)] leading-relaxed">
            Локальный инференс по умолчанию с возможностью разовой авторизации загрузки моделей с
            Hugging Face и Git push/pull по прямому явному согласию пользователя.
          </p>

          <div className="mt-auto pt-2 flex items-center gap-2 text-[11px] font-semibold text-cyan-400">
            <span>Контролируемые шлюзы интеграции</span>
          </div>
        </button>
      </div>

      <div className="flex justify-end pt-2">
        <button
          type="button"
          onClick={onComplete}
          className="flex items-center gap-2 px-6 py-2.5 rounded-xl bg-[var(--primary)] hover:opacity-90 text-xs font-semibold text-[var(--background)] transition-all shadow-md focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
        >
          <span>Продолжить к аудиту железа</span>
          <ArrowRight className="h-4 w-4" />
        </button>
      </div>
    </section>
  );
};
