import type { AppearanceSettings, ThemeId } from '@/core/ipc/settingsTypes';
import { DEFAULT_CUSTOM_COLORS, THEME_PRESETS } from '@/features/settings/themeEngine';
import { Check } from 'lucide-react';
import type React from 'react';
import { CustomThemePanel } from './CustomThemePanel';
import { SettingRow } from './SettingRow';
import { WallpaperControls } from './WallpaperControls';
import { THEME_CARDS, matchesSearchQuery } from './settingsCatalog';

interface AppearanceSettingsSectionProps {
  appearance: AppearanceSettings;
  overriddenKeys: string[];
  canReset: boolean;
  searchQuery: string;
  onUpdate: (path: string, value: unknown) => void;
  onReset: (path: string) => void;
}

function getPreviewColors(themeId: ThemeId, appearance: AppearanceSettings) {
  if (themeId === 'custom') {
    const custom = appearance.customColors ?? DEFAULT_CUSTOM_COLORS;
    return {
      bg: custom.backgroundHex,
      text: custom.textHex,
      primary: custom.primaryButtonHex,
    };
  }
  const preset = THEME_PRESETS[themeId];
  return {
    bg: preset['--background'],
    text: preset['--foreground'],
    primary: preset['--primary'],
  };
}

interface ThemeCardButtonProps {
  id: ThemeId;
  title: string;
  description: string;
  isSelected: boolean;
  preview: { bg: string; text: string; primary: string };
  onSelect: (id: ThemeId) => void;
}

const ThemeCardButton: React.FC<ThemeCardButtonProps> = ({
  id,
  title,
  description,
  isSelected,
  preview,
  onSelect,
}) => (
  <button
    type="button"
    onClick={() => onSelect(id)}
    aria-pressed={isSelected}
    className={`flex flex-col gap-2 rounded-xl border p-3 text-left transition-all focus-visible:ring-2 focus-visible:ring-[var(--primary)] ${
      isSelected
        ? 'border-[var(--primary)] bg-[var(--primary)]/10 shadow-sm'
        : 'border-[var(--border)] bg-[var(--card)] hover:border-[var(--primary)]/50'
    }`}
  >
    <div
      className="flex h-12 w-full items-end justify-between rounded-lg border border-[var(--border)] p-2"
      style={{ backgroundColor: preview.bg }}
    >
      <span className="font-mono text-[10px] font-semibold" style={{ color: preview.text }}>
        Aa
      </span>
      <span className="h-3.5 w-8 rounded-full" style={{ backgroundColor: preview.primary }} />
    </div>
    <div className="flex items-center justify-between gap-1">
      <span className="text-xs font-semibold text-[var(--foreground)]">{title}</span>
      {isSelected && <Check className="h-3.5 w-3.5 text-[var(--primary)]" />}
    </div>
    <span className="text-[11px] leading-tight text-[var(--muted-foreground)]">{description}</span>
  </button>
);

export const AppearanceSettingsSection: React.FC<AppearanceSettingsSectionProps> = ({
  appearance,
  overriddenKeys,
  canReset,
  searchQuery,
  onUpdate,
  onReset,
}) => {
  const showThemes = matchesSearchQuery(
    searchQuery,
    'тема оформление темная графитовая светлая бежево золотистая пользовательская custom',
  );
  const showWallpaper = matchesSearchQuery(
    searchQuery,
    'фоновые обои изображение затемнение размытие wallpaper',
  );
  const showScale = matchesSearchQuery(searchQuery, 'масштаб интерфейса scale zoom');
  const showCompact = matchesSearchQuery(searchQuery, 'компактный режим compact');

  return (
    <div className="space-y-5">
      {showThemes && (
        <div className="space-y-3">
          <SettingRow
            settingKey="appearance.themeId"
            label="Тема оформления"
            description="Выберите одну из 5 встроенных или пользовательскую тему с мгновенным применением"
            overriddenKeys={overriddenKeys}
            canReset={canReset}
            onReset={onReset}
          >
            <span className="font-mono text-xs text-[var(--muted-foreground)]">
              {appearance.themeId}
            </span>
          </SettingRow>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {THEME_CARDS.map((card) => (
              <ThemeCardButton
                key={card.id}
                id={card.id}
                title={card.title}
                description={card.description}
                isSelected={appearance.themeId === card.id}
                preview={getPreviewColors(card.id, appearance)}
                onSelect={(id) => onUpdate('appearance.themeId', id)}
              />
            ))}
          </div>

          {appearance.themeId === 'custom' && (
            <CustomThemePanel
              colors={appearance.customColors}
              onChange={(nextColors) => onUpdate('appearance.customColors', nextColors)}
            />
          )}
        </div>
      )}

      {showWallpaper && <WallpaperControls wallpaper={appearance.wallpaper} onUpdate={onUpdate} />}

      {showScale && (
        <SettingRow
          settingKey="appearance.uiScale"
          label="Масштаб интерфейса"
          description="Масштабирование элементов управления и текста (0.85 – 1.50)"
          overriddenKeys={overriddenKeys}
          canReset={canReset}
          onReset={onReset}
        >
          <div className="flex items-center gap-3">
            <input
              type="range"
              min={0.85}
              max={1.5}
              step={0.05}
              value={appearance.uiScale}
              aria-label="Масштаб интерфейса"
              onChange={(e) => onUpdate('appearance.uiScale', Number(e.target.value))}
              className="w-32 accent-[var(--primary)]"
            />
            <span className="w-12 text-right font-mono text-xs text-[var(--foreground)]">
              {Math.round(appearance.uiScale * 100)}%
            </span>
          </div>
        </SettingRow>
      )}

      {showCompact && (
        <SettingRow
          settingKey="appearance.compactMode"
          label="Компактный режим"
          description="Уменьшает отступы панелей и списков для большего рабочего пространства"
          overriddenKeys={overriddenKeys}
          canReset={canReset}
          onReset={onReset}
        >
          <input
            type="checkbox"
            checked={appearance.compactMode}
            aria-label="Компактный режим"
            onChange={(e) => onUpdate('appearance.compactMode', e.target.checked)}
            className="h-4 w-4 accent-[var(--primary)]"
          />
        </SettingRow>
      )}
    </div>
  );
};
