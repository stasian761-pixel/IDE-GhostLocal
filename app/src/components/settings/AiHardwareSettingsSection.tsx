import type { AiInferenceSettings } from '@/core/ipc/settingsTypes';
import { AlertTriangle } from 'lucide-react';
import type React from 'react';
import { SettingRow } from './SettingRow';
import { matchesSearchQuery } from './settingsCatalog';

interface AiHardwareSettingsSectionProps {
  ai: AiInferenceSettings;
  overriddenKeys: string[];
  canReset: boolean;
  searchQuery: string;
  onUpdate: (path: string, value: unknown) => void;
  onReset: (path: string) => void;
}

const INPUT_CLASS =
  'rounded-lg border border-[var(--input)] bg-[var(--background)] px-2.5 py-1.5 font-mono text-xs text-[var(--foreground)] focus-visible:ring-2 focus-visible:ring-[var(--primary)]';

export const AiHardwareSettingsSection: React.FC<AiHardwareSettingsSectionProps> = ({
  ai,
  overriddenKeys,
  canReset,
  searchQuery,
  onUpdate,
  onReset,
}) => {
  const exceedsRx580Budget = ai.gpuNglLayers > 35 || ai.contextWindowTokens > 16384;

  return (
    <div className="space-y-3">
      {exceedsRx580Budget && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-lg border border-[var(--destructive)]/40 bg-[var(--destructive)]/10 p-3 text-xs text-[var(--destructive)]"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            Внимание: выбранные значения слоёв GPU (-ngl) или контекстного окна превышают
            рекомендованный порог для AMD RX 580 8GB (VRAM ≤ 7500 МБ). Возможен риск OOM.
          </span>
        </div>
      )}

      {matchesSearchQuery(searchQuery, 'слои gpu ngl rx 580 8gb vram') && (
        <SettingRow
          settingKey="ai.gpuNglLayers"
          label="Слои GPU (-ngl)"
          description="Количество слоёв на видеокарте (0 – 99). Подсказка для AMD RX 580 8GB: 28 слоёв для 7B"
          overriddenKeys={overriddenKeys}
          canReset={canReset}
          onReset={onReset}
        >
          <input
            type="number"
            min={0}
            max={99}
            value={ai.gpuNglLayers}
            aria-label="Слои GPU (-ngl)"
            onChange={(e) => onUpdate('ai.gpuNglLayers', Number(e.target.value))}
            className={`${INPUT_CLASS} w-24`}
          />
        </SettingRow>
      )}

      {matchesSearchQuery(searchQuery, 'контекстное окно токены contextWindowTokens') && (
        <SettingRow
          settingKey="ai.contextWindowTokens"
          label="Контекстное окно (токены)"
          description="Размер контекста модели (2048 – 32768 токенов, оптимум 16384)"
          overriddenKeys={overriddenKeys}
          canReset={canReset}
          onReset={onReset}
        >
          <input
            type="number"
            min={2048}
            max={32768}
            step={1024}
            value={ai.contextWindowTokens}
            aria-label="Контекстное окно (токены)"
            onChange={(e) => onUpdate('ai.contextWindowTokens', Number(e.target.value))}
            className={`${INPUT_CLASS} w-28`}
          />
        </SettingRow>
      )}

      {matchesSearchQuery(searchQuery, 'потоки cpu xeon avx2 cpuThreads') && (
        <SettingRow
          settingKey="ai.cpuThreads"
          label="Потоки CPU (Xeon)"
          description="Число потоков CPU для гибридного инференса и AVX2 (1 – 64, по умолчанию 10)"
          overriddenKeys={overriddenKeys}
          canReset={canReset}
          onReset={onReset}
        >
          <input
            type="number"
            min={1}
            max={64}
            value={ai.cpuThreads}
            aria-label="Потоки CPU (Xeon)"
            onChange={(e) => onUpdate('ai.cpuThreads', Number(e.target.value))}
            className={`${INPUT_CLASS} w-24`}
          />
        </SettingRow>
      )}

      {matchesSearchQuery(searchQuery, 'flash attention ускорение vram') && (
        <SettingRow
          settingKey="ai.flashAttention"
          label="Flash Attention"
          description="Снижает расход VRAM KV-кэша при длинном контексте"
          overriddenKeys={overriddenKeys}
          canReset={canReset}
          onReset={onReset}
        >
          <input
            type="checkbox"
            checked={ai.flashAttention}
            aria-label="Flash Attention"
            onChange={(e) => onUpdate('ai.flashAttention', e.target.checked)}
            className="h-4 w-4 accent-[var(--primary)]"
          />
        </SettingRow>
      )}

      {matchesSearchQuery(searchQuery, 'температура temperature генерация') && (
        <SettingRow
          settingKey="ai.temperature"
          label="Temperature"
          description="Степень детерминизма генерации кода (0.0 – 2.0, рекомендуется 0.2)"
          overriddenKeys={overriddenKeys}
          canReset={canReset}
          onReset={onReset}
        >
          <div className="flex items-center gap-2">
            <input
              type="range"
              min={0}
              max={2}
              step={0.05}
              value={ai.temperature}
              aria-label="Temperature"
              onChange={(e) => onUpdate('ai.temperature', Number(e.target.value))}
              className="w-28 accent-[var(--primary)]"
            />
            <span className="w-10 text-right font-mono text-xs text-[var(--foreground)]">
              {ai.temperature.toFixed(2)}
            </span>
          </div>
        </SettingRow>
      )}

      {matchesSearchQuery(searchQuery, 'top-p topP выборка') && (
        <SettingRow
          settingKey="ai.topP"
          label="Top-P"
          description="Порог вероятностной выборки токенов (0.0 – 1.0)"
          overriddenKeys={overriddenKeys}
          canReset={canReset}
          onReset={onReset}
        >
          <div className="flex items-center gap-2">
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={ai.topP}
              aria-label="Top-P"
              onChange={(e) => onUpdate('ai.topP', Number(e.target.value))}
              className="w-28 accent-[var(--primary)]"
            />
            <span className="w-10 text-right font-mono text-xs text-[var(--foreground)]">
              {ai.topP.toFixed(2)}
            </span>
          </div>
        </SettingRow>
      )}
    </div>
  );
};
