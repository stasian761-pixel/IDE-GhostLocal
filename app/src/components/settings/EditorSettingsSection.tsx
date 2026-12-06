import type { EditorSettings } from '@/core/ipc/settingsTypes';
import type React from 'react';
import { SettingRow } from './SettingRow';
import { matchesSearchQuery } from './settingsCatalog';

interface EditorSettingsSectionProps {
  editor: EditorSettings;
  monospaceFonts: string[];
  overriddenKeys: string[];
  canReset: boolean;
  searchQuery: string;
  onUpdate: (path: string, value: unknown) => void;
  onReset: (path: string) => void;
}

const FALLBACK_FONTS = [
  'JetBrains Mono, Consolas, monospace',
  'Fira Code, Consolas, monospace',
  'Cascadia Code, Consolas, monospace',
  'Consolas, monospace',
];

const WORD_WRAP_OPTIONS = [
  { value: 'off', label: 'Отключён (off)' },
  { value: 'on', label: 'Включён (on)' },
  { value: 'wordWrapColumn', label: 'По ширине колонки (wordWrapColumn)' },
];

const CURSOR_BLINKING_OPTIONS = [
  { value: 'smooth', label: 'Плавный (smooth)' },
  { value: 'blink', label: 'Классический (blink)' },
  { value: 'phase', label: 'Затухание (phase)' },
  { value: 'expand', label: 'Расширение (expand)' },
  { value: 'solid', label: 'Статичный (solid)' },
];

const INPUT_CLASS =
  'rounded-lg border border-[var(--input)] bg-[var(--background)] px-2.5 py-1.5 text-xs text-[var(--foreground)] focus-visible:ring-2 focus-visible:ring-[var(--primary)]';

export const EditorSettingsSection: React.FC<EditorSettingsSectionProps> = ({
  editor,
  monospaceFonts,
  overriddenKeys,
  canReset,
  searchQuery,
  onUpdate,
  onReset,
}) => {
  const fontOptions = Array.from(
    new Set([editor.fontFamily, ...monospaceFonts, ...FALLBACK_FONTS]),
  );

  return (
    <div className="space-y-3">
      {matchesSearchQuery(searchQuery, 'размер шрифта редактора fontSize 8 48') && (
        <SettingRow
          settingKey="editor.fontSize"
          label="Размер шрифта"
          description="Размер шрифта в редакторе Monaco (8 – 48 px)"
          overriddenKeys={overriddenKeys}
          canReset={canReset}
          onReset={onReset}
        >
          <input
            type="number"
            min={8}
            max={48}
            value={editor.fontSize}
            aria-label="Размер шрифта"
            onChange={(e) => onUpdate('editor.fontSize', Number(e.target.value))}
            className={`${INPUT_CLASS} w-20 font-mono`}
          />
        </SettingRow>
      )}

      {matchesSearchQuery(searchQuery, 'семейство моноширинного шрифта fontFamily') && (
        <SettingRow
          settingKey="editor.fontFamily"
          label="Семейство моноширинного шрифта"
          description="Используется для исходного кода, Diff и терминала"
          overriddenKeys={overriddenKeys}
          canReset={canReset}
          onReset={onReset}
        >
          <select
            value={editor.fontFamily}
            aria-label="Семейство моноширинного шрифта"
            onChange={(e) => onUpdate('editor.fontFamily', e.target.value)}
            className={`${INPUT_CLASS} max-w-xs font-mono`}
          >
            {fontOptions.map((font) => (
              <option key={font} value={font}>
                {font}
              </option>
            ))}
          </select>
        </SettingRow>
      )}

      {matchesSearchQuery(searchQuery, 'лигатуры шрифта fontLigatures') && (
        <SettingRow
          settingKey="editor.fontLigatures"
          label="Лигатуры шрифта"
          description="Объединение составных операторов (=>, !==, ->) при поддержке шрифтом"
          overriddenKeys={overriddenKeys}
          canReset={canReset}
          onReset={onReset}
        >
          <input
            type="checkbox"
            checked={editor.fontLigatures}
            aria-label="Лигатуры шрифта"
            onChange={(e) => onUpdate('editor.fontLigatures', e.target.checked)}
            className="h-4 w-4 accent-[var(--primary)]"
          />
        </SettingRow>
      )}

      {matchesSearchQuery(searchQuery, 'высота строки lineHeight') && (
        <SettingRow
          settingKey="editor.lineHeight"
          label="Высота строки"
          description="Множитель межстрочного интервала (1.0 – 2.5)"
          overriddenKeys={overriddenKeys}
          canReset={canReset}
          onReset={onReset}
        >
          <input
            type="number"
            min={1}
            max={2.5}
            step={0.1}
            value={editor.lineHeight}
            aria-label="Высота строки"
            onChange={(e) => onUpdate('editor.lineHeight', Number(e.target.value))}
            className={`${INPUT_CLASS} w-20 font-mono`}
          />
        </SettingRow>
      )}

      {matchesSearchQuery(searchQuery, 'размер табуляции отступ tabSize') && (
        <SettingRow
          settingKey="editor.tabSize"
          label="Размер табуляции"
          description="Количество пробелов на один уровень отступа (1 – 8)"
          overriddenKeys={overriddenKeys}
          canReset={canReset}
          onReset={onReset}
        >
          <input
            type="number"
            min={1}
            max={8}
            value={editor.tabSize}
            aria-label="Размер табуляции"
            onChange={(e) => onUpdate('editor.tabSize', Number(e.target.value))}
            className={`${INPUT_CLASS} w-20 font-mono`}
          />
        </SettingRow>
      )}

      {matchesSearchQuery(searchQuery, 'перенос строк wordWrap') && (
        <SettingRow
          settingKey="editor.wordWrap"
          label="Перенос строк"
          description="Способ переноса длинных строк в области редактора"
          overriddenKeys={overriddenKeys}
          canReset={canReset}
          onReset={onReset}
        >
          <select
            value={editor.wordWrap}
            aria-label="Перенос строк"
            onChange={(e) => onUpdate('editor.wordWrap', e.target.value)}
            className={INPUT_CLASS}
          >
            {WORD_WRAP_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </SettingRow>
      )}

      {matchesSearchQuery(searchQuery, 'миникарта кода minimapEnabled') && (
        <SettingRow
          settingKey="editor.minimapEnabled"
          label="Миникарта кода"
          description="Отображать обзорную карту файла справа в редакторе"
          overriddenKeys={overriddenKeys}
          canReset={canReset}
          onReset={onReset}
        >
          <input
            type="checkbox"
            checked={editor.minimapEnabled}
            aria-label="Миникарта кода"
            onChange={(e) => onUpdate('editor.minimapEnabled', e.target.checked)}
            className="h-4 w-4 accent-[var(--primary)]"
          />
        </SettingRow>
      )}

      {matchesSearchQuery(searchQuery, 'стиль курсора мигание cursorBlinking') && (
        <SettingRow
          settingKey="editor.cursorBlinking"
          label="Стиль курсора"
          description="Анимация мигания текстового курсора в Monaco"
          overriddenKeys={overriddenKeys}
          canReset={canReset}
          onReset={onReset}
        >
          <select
            value={editor.cursorBlinking}
            aria-label="Стиль курсора"
            onChange={(e) => onUpdate('editor.cursorBlinking', e.target.value)}
            className={INPUT_CLASS}
          >
            {CURSOR_BLINKING_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </SettingRow>
      )}
    </div>
  );
};
