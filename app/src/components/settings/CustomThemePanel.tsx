import type { CustomThemeColors } from '@/core/ipc/settingsTypes';
import {
  DEFAULT_CUSTOM_COLORS,
  calculateContrastRatio,
  generateRandomHarmoniousTheme,
  normalizeHexColor,
} from '@/features/settings/themeEngine';
import { Dices } from 'lucide-react';
import type React from 'react';
import { useEffect, useState } from 'react';

interface CustomThemePanelProps {
  colors: CustomThemeColors | null;
  onChange: (nextColors: CustomThemeColors) => void;
}

interface ColorFieldProps {
  id: string;
  label: string;
  value: string;
  onChange: (hex: string) => void;
}

const FULL_HEX_REGEX = /^#?[0-9a-fA-F]{6}$/;

const ColorField: React.FC<ColorFieldProps> = ({ id, label, value, onChange }) => {
  const [draft, setDraft] = useState(value);

  useEffect(() => {
    setDraft(value);
  }, [value]);

  const handleTextChange = (raw: string) => {
    setDraft(raw);
    if (FULL_HEX_REGEX.test(raw.trim())) {
      onChange(normalizeHexColor(raw, value));
    }
  };

  const commitDraft = () => {
    const normalized = normalizeHexColor(draft, value);
    setDraft(normalized);
    if (normalized !== value) {
      onChange(normalized);
    }
  };

  return (
    <label
      htmlFor={id}
      className="flex flex-col gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--muted)]/50 p-2.5"
    >
      <span className="text-xs font-medium text-[var(--foreground)]">{label}</span>
      <div className="flex items-center gap-2">
        <input
          id={id}
          type="color"
          value={value}
          aria-label={label}
          onChange={(e) => onChange(e.target.value.toUpperCase())}
          className="h-8 w-10 cursor-pointer rounded border border-[var(--border)] bg-transparent"
        />
        <input
          type="text"
          value={draft}
          aria-label={`${label} HEX`}
          onChange={(e) => handleTextChange(e.target.value)}
          onBlur={commitDraft}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              commitDraft();
            }
          }}
          className="w-24 rounded border border-[var(--input)] bg-[var(--background)] px-2 py-1 font-mono text-xs text-[var(--foreground)] focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
        />
      </div>
    </label>
  );
};

export const CustomThemePanel: React.FC<CustomThemePanelProps> = ({ colors, onChange }) => {
  const activeColors = colors ?? DEFAULT_CUSTOM_COLORS;
  const contrast = calculateContrastRatio(activeColors.backgroundHex, activeColors.textHex);
  const passesWcag = contrast >= 4.5;

  const updateField = (field: keyof CustomThemeColors, hex: string) => {
    onChange({ ...activeColors, [field]: hex });
  };

  const handleRandomize = () => {
    onChange(generateRandomHarmoniousTheme());
  };

  return (
    <div className="space-y-3 rounded-xl border border-[var(--primary)]/40 bg-[var(--card)] p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h4 className="text-xs font-semibold uppercase tracking-wide text-[var(--foreground)]">
            Пользовательская палитра
          </h4>
          <span
            className={`rounded-full px-2 py-0.5 font-mono text-[11px] font-medium ${
              passesWcag
                ? 'bg-[var(--primary)]/15 text-[var(--primary)]'
                : 'bg-[var(--destructive)]/15 text-[var(--destructive)]'
            }`}
          >
            Контраст: {contrast.toFixed(1)}:1 {passesWcag ? '✓' : '⚠'}
          </span>
        </div>
        <button
          type="button"
          onClick={handleRandomize}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--primary)] px-3 py-1.5 text-xs font-semibold text-[var(--primary-foreground)] transition-opacity hover:opacity-90 focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
        >
          <Dices className="h-3.5 w-3.5" />
          <span>Случайная гармоничная палитра</span>
        </button>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <ColorField
          id="custom-bg-color"
          label="Цвет фона"
          value={activeColors.backgroundHex}
          onChange={(hex) => updateField('backgroundHex', hex)}
        />
        <ColorField
          id="custom-text-color"
          label="Цвет текста"
          value={activeColors.textHex}
          onChange={(hex) => updateField('textHex', hex)}
        />
        <ColorField
          id="custom-primary-color"
          label="Цвет основных кнопок"
          value={activeColors.primaryButtonHex}
          onChange={(hex) => updateField('primaryButtonHex', hex)}
        />
      </div>
    </div>
  );
};
