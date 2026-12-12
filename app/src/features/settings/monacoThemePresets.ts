import type { CustomThemeColors, ThemeId } from '@/core/ipc/settingsTypes';

export interface MonacoTokenThemeRule {
  token: string;
  foreground?: string;
  fontStyle?: string;
}

export interface MonacoThemeDefinition {
  base: 'vs' | 'vs-dark' | 'hc-black' | 'hc-light';
  inherit: boolean;
  rules: MonacoTokenThemeRule[];
  colors: Record<string, string>;
}

export interface MonacoEditorNamespace {
  defineTheme: (themeName: string, themeData: MonacoThemeDefinition) => void;
  setTheme: (themeName: string) => void;
}

export interface MonacoGlobalLike {
  editor?: MonacoEditorNamespace;
}

export const MONACO_THEME_MAP: Record<ThemeId, string> = {
  'dark-default': 'localghost-dark',
  'deep-graphite': 'localghost-graphite',
  'light-paper': 'localghost-light',
  'beige-gold-warm': 'localghost-beige-gold',
  custom: 'localghost-custom',
};

export const LOCALGHOST_DARK_MONACO_THEME: MonacoThemeDefinition = {
  base: 'vs-dark',
  inherit: true,
  rules: [
    { token: 'comment', foreground: '64748B', fontStyle: 'italic' },
    { token: 'keyword', foreground: '9B77F5', fontStyle: 'bold' },
    { token: 'string', foreground: '5BF0B8' },
    { token: 'number', foreground: 'F6AD55' },
    { token: 'type', foreground: '38BDF8' },
    { token: 'function', foreground: '60A5FA' },
    { token: 'variable', foreground: 'E2E8F0' },
  ],
  colors: {
    'editor.background': '#0E141C',
    'editor.foreground': '#E2E8F0',
    'editorCursor.foreground': '#5BF0B8',
    'editor.lineHighlightBackground': '#141B2480',
    'editorLineNumber.foreground': '#475569',
    'editorLineNumber.activeForeground': '#5BF0B8',
    'editor.selectionBackground': '#9B77F540',
    'editorWidget.background': '#141B24',
    'editorWidget.border': '#1E293B',
    'editorSuggestWidget.background': '#141B24',
    'editorSuggestWidget.border': '#1E293B',
    'editorSuggestWidget.selectedBackground': '#1E293B',
    'scrollbarSlider.background': '#1E293B80',
    'scrollbarSlider.hoverBackground': '#283548',
    'scrollbarSlider.activeBackground': '#334155',
    'diffEditor.insertedTextBackground': '#123b2e80',
    'diffEditor.removedTextBackground': '#4a1d2480',
    'diffEditor.insertedLineBackground': '#123b2e40',
    'diffEditor.removedLineBackground': '#4a1d2440',
    'diffEditor.diagonalFill': '#141B24',
    'diffEditorGutter.insertedLineBackground': '#5BF0B830',
    'diffEditorGutter.removedLineBackground': '#F8717130',
    'diffEditorOverview.insertedForeground': '#5BF0B880',
    'diffEditorOverview.removedForeground': '#F8717180',
  },
};

export const LOCALGHOST_GRAPHITE_MONACO_THEME: MonacoThemeDefinition = {
  base: 'vs-dark',
  inherit: true,
  rules: [
    { token: 'comment', foreground: '64748B', fontStyle: 'italic' },
    { token: 'keyword', foreground: '9B77F5', fontStyle: 'bold' },
    { token: 'string', foreground: '5BF0B8' },
    { token: 'number', foreground: 'F6AD55' },
    { token: 'type', foreground: '38BDF8' },
    { token: 'function', foreground: '60A5FA' },
    { token: 'variable', foreground: 'DCE5EE' },
  ],
  colors: {
    'editor.background': '#070A0F',
    'editor.foreground': '#DCE5EE',
    'editorCursor.foreground': '#5BF0B8',
    'editor.lineHighlightBackground': '#0F141C90',
    'editorLineNumber.foreground': '#475569',
    'editorLineNumber.activeForeground': '#5BF0B8',
    'editor.selectionBackground': '#9B77F545',
    'editorWidget.background': '#0F141C',
    'editorWidget.border': '#1A2330',
    'editorSuggestWidget.background': '#0F141C',
    'editorSuggestWidget.border': '#1A2330',
    'editorSuggestWidget.selectedBackground': '#1A2330',
  },
};

export const LOCALGHOST_LIGHT_MONACO_THEME: MonacoThemeDefinition = {
  base: 'vs',
  inherit: true,
  rules: [
    { token: 'comment', foreground: '64748B', fontStyle: 'italic' },
    { token: 'keyword', foreground: '6D4AE2', fontStyle: 'bold' },
    { token: 'string', foreground: '0F9D75' },
    { token: 'number', foreground: 'C25E00' },
    { token: 'type', foreground: '0284C7' },
    { token: 'function', foreground: '2563EB' },
    { token: 'variable', foreground: '18202A' },
  ],
  colors: {
    'editor.background': '#F9FAFB',
    'editor.foreground': '#18202A',
    'editorCursor.foreground': '#0F9D75',
    'editor.lineHighlightBackground': '#EEF2F690',
    'editorLineNumber.foreground': '#94A3B8',
    'editorLineNumber.activeForeground': '#0F9D75',
    'editor.selectionBackground': '#0F9D7530',
    'editorWidget.background': '#FFFFFF',
    'editorWidget.border': '#E2E8F0',
    'editorSuggestWidget.background': '#FFFFFF',
    'editorSuggestWidget.border': '#E2E8F0',
    'editorSuggestWidget.selectedBackground': '#EEF2F6',
  },
};

export const LOCALGHOST_BEIGE_GOLD_MONACO_THEME: MonacoThemeDefinition = {
  base: 'vs',
  inherit: true,
  rules: [
    { token: 'comment', foreground: '827B6A', fontStyle: 'italic' },
    { token: 'keyword', foreground: '8C6B28', fontStyle: 'bold' },
    { token: 'string', foreground: '4D7253' },
    { token: 'number', foreground: 'B25A2A' },
    { token: 'type', foreground: '4A6B82' },
    { token: 'function', foreground: '7A5C24' },
    { token: 'variable', foreground: '2C2A24' },
  ],
  colors: {
    'editor.background': '#F5F1E6',
    'editor.foreground': '#2C2A24',
    'editorCursor.foreground': '#B8964C',
    'editor.lineHighlightBackground': '#EDE8D9A0',
    'editorLineNumber.foreground': '#9E9684',
    'editorLineNumber.activeForeground': '#B8964C',
    'editor.selectionBackground': '#B8964C35',
    'editorWidget.background': '#FDFBF7',
    'editorWidget.border': '#DED6C2',
    'editorSuggestWidget.background': '#FDFBF7',
    'editorSuggestWidget.border': '#DED6C2',
    'editorSuggestWidget.selectedBackground': '#EDE8D9',
  },
};

const STATIC_MONACO_THEMES: ReadonlyArray<readonly [string, MonacoThemeDefinition]> = [
  ['localghost-dark', LOCALGHOST_DARK_MONACO_THEME],
  ['localghost-graphite', LOCALGHOST_GRAPHITE_MONACO_THEME],
  ['localghost-light', LOCALGHOST_LIGHT_MONACO_THEME],
  ['localghost-beige-gold', LOCALGHOST_BEIGE_GOLD_MONACO_THEME],
];

export function normalizeHexColor(hex: string, fallback: string): string {
  const cleaned = hex.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{3}$/.test(cleaned)) {
    const expanded = cleaned
      .split('')
      .map((ch) => ch + ch)
      .join('');
    return `#${expanded.toUpperCase()}`;
  }
  if (/^[0-9a-fA-F]{6}$/.test(cleaned)) {
    return `#${cleaned.toUpperCase()}`;
  }
  return fallback;
}

function isLightHexSimple(hex: string): boolean {
  const cleaned = hex.replace('#', '');
  if (cleaned.length !== 6) return false;
  const r = Number.parseInt(cleaned.slice(0, 2), 16);
  const g = Number.parseInt(cleaned.slice(2, 4), 16);
  const b = Number.parseInt(cleaned.slice(4, 6), 16);
  if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) return false;
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.55;
}

export function buildCustomMonacoTheme(colors: CustomThemeColors): MonacoThemeDefinition {
  const backgroundHex = normalizeHexColor(colors.backgroundHex, '#0E141C');
  const textHex = normalizeHexColor(colors.textHex, '#E1E9EF');
  const primaryButtonHex = normalizeHexColor(colors.primaryButtonHex, '#5BF0B8');
  const isLight = isLightHexSimple(backgroundHex);
  const accentClean = primaryButtonHex.slice(1);
  const textClean = textHex.slice(1);
  return {
    base: isLight ? 'vs' : 'vs-dark',
    inherit: true,
    rules: [
      { token: 'keyword', foreground: accentClean, fontStyle: 'bold' },
      { token: 'variable', foreground: textClean },
    ],
    colors: {
      'editor.background': backgroundHex,
      'editor.foreground': textHex,
      'editorCursor.foreground': primaryButtonHex,
      'editorLineNumber.activeForeground': primaryButtonHex,
      'editor.selectionBackground': `${primaryButtonHex}38`,
    },
  };
}

export function registerStaticMonacoThemes(editorNs: MonacoEditorNamespace): void {
  for (const [name, definition] of STATIC_MONACO_THEMES) {
    editorNs.defineTheme(name, definition);
  }
}

export function applyMonacoTheme(
  themeId: ThemeId,
  customColors?: CustomThemeColors | null,
  monacoOverride?: MonacoGlobalLike,
): void {
  const winMonaco =
    typeof window !== 'undefined'
      ? (window as unknown as { monaco?: MonacoGlobalLike }).monaco
      : undefined;
  const editorNs = monacoOverride?.editor ?? winMonaco?.editor;
  if (!editorNs) return;

  registerStaticMonacoThemes(editorNs);

  if (themeId === 'custom') {
    const resolvedColors: CustomThemeColors = customColors ?? {
      backgroundHex: '#0E141C',
      textHex: '#E1E9EF',
      primaryButtonHex: '#5BF0B8',
    };
    editorNs.defineTheme('localghost-custom', buildCustomMonacoTheme(resolvedColors));
  }

  editorNs.setTheme(MONACO_THEME_MAP[themeId] ?? 'localghost-dark');
}
