import type {
  AppearanceSettings,
  CustomThemeColors,
  EditorSettings,
  ThemeId,
  WallpaperSettings,
} from '@/core/ipc/settingsTypes';
import { applyMonacoTheme, normalizeHexColor } from './monacoThemePresets';

export { normalizeHexColor };

export interface ThemeCssVariables {
  '--background': string;
  '--foreground': string;
  '--card': string;
  '--card-foreground': string;
  '--popover': string;
  '--popover-foreground': string;
  '--primary': string;
  '--primary-foreground': string;
  '--secondary': string;
  '--secondary-foreground': string;
  '--muted': string;
  '--muted-foreground': string;
  '--accent': string;
  '--accent-foreground': string;
  '--destructive': string;
  '--destructive-foreground': string;
  '--border': string;
  '--input': string;
  '--ring': string;
}

interface RgbColor {
  r: number;
  g: number;
  b: number;
}

interface MonacoEditorInstanceLike {
  updateOptions: (options: Record<string, unknown>) => void;
}

interface WindowWithMonaco {
  monaco?: {
    editor?: {
      getEditors?: () => MonacoEditorInstanceLike[];
    };
  };
}

export const DEFAULT_CUSTOM_COLORS: CustomThemeColors = {
  backgroundHex: '#0E141C',
  textHex: '#E1E9EF',
  primaryButtonHex: '#5BF0B8',
};

export const THEME_PRESETS: Record<Exclude<ThemeId, 'custom'>, ThemeCssVariables> = {
  'dark-default': {
    '--background': '#0E141C',
    '--foreground': '#E1E9EF',
    '--card': '#151D25',
    '--card-foreground': '#E1E9EF',
    '--popover': '#18212C',
    '--popover-foreground': '#E1E9EF',
    '--primary': '#5BF0B8',
    '--primary-foreground': '#0E1A17',
    '--secondary': '#1D2733',
    '--secondary-foreground': '#DCE5EE',
    '--muted': '#1F2A35',
    '--muted-foreground': '#8EA0B5',
    '--accent': '#9B77F5',
    '--accent-foreground': '#141024',
    '--destructive': '#F05050',
    '--destructive-foreground': '#FAFAFA',
    '--border': 'rgba(225, 233, 239, 0.08)',
    '--input': 'rgba(225, 233, 239, 0.12)',
    '--ring': 'rgba(91, 240, 184, 0.6)',
  },
  'deep-graphite': {
    '--background': '#070A0F',
    '--foreground': '#DCE5EE',
    '--card': '#0F141C',
    '--card-foreground': '#DCE5EE',
    '--popover': '#121822',
    '--popover-foreground': '#DCE5EE',
    '--primary': '#5BF0B8',
    '--primary-foreground': '#081410',
    '--secondary': '#151C26',
    '--secondary-foreground': '#D2DDE8',
    '--muted': '#18202B',
    '--muted-foreground': '#7E91A6',
    '--accent': '#9B77F5',
    '--accent-foreground': '#120E20',
    '--destructive': '#F05050',
    '--destructive-foreground': '#FAFAFA',
    '--border': 'rgba(220, 229, 238, 0.08)',
    '--input': 'rgba(220, 229, 238, 0.12)',
    '--ring': 'rgba(91, 240, 184, 0.6)',
  },
  'light-paper': {
    '--background': '#F9FAFB',
    '--foreground': '#18202A',
    '--card': '#FFFFFF',
    '--card-foreground': '#18202A',
    '--popover': '#FFFFFF',
    '--popover-foreground': '#18202A',
    '--primary': '#0F9D75',
    '--primary-foreground': '#FFFFFF',
    '--secondary': '#EEF2F6',
    '--secondary-foreground': '#1E293B',
    '--muted': '#F1F5F9',
    '--muted-foreground': '#526071',
    '--accent': '#6D4AE2',
    '--accent-foreground': '#FFFFFF',
    '--destructive': '#DC2626',
    '--destructive-foreground': '#FFFFFF',
    '--border': 'rgba(24, 32, 42, 0.10)',
    '--input': 'rgba(24, 32, 42, 0.14)',
    '--ring': 'rgba(15, 157, 117, 0.5)',
  },
  'beige-gold-warm': {
    '--background': '#F5F1E6',
    '--foreground': '#2C2A24',
    '--card': '#FDFBF7',
    '--card-foreground': '#2C2A24',
    '--popover': '#FDFBF7',
    '--popover-foreground': '#2C2A24',
    '--primary': '#B8964C',
    '--primary-foreground': '#1E1B14',
    '--secondary': '#EDE8D9',
    '--secondary-foreground': '#2C2A24',
    '--muted': '#EDE8D9',
    '--muted-foreground': '#6E6859',
    '--accent': '#6F8769',
    '--accent-foreground': '#FDFBF7',
    '--destructive': '#C8433B',
    '--destructive-foreground': '#FDFBF7',
    '--border': 'rgba(44, 42, 36, 0.12)',
    '--input': 'rgba(44, 42, 36, 0.16)',
    '--ring': 'rgba(184, 150, 76, 0.55)',
  },
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function parseHexToRgb(hex: string): RgbColor | null {
  const normalized = hex.trim().replace(/^#/, '');
  const full =
    normalized.length === 3
      ? normalized
          .split('')
          .map((ch) => ch + ch)
          .join('')
      : normalized;

  if (!/^[0-9a-fA-F]{6}$/.test(full)) return null;

  return {
    r: Number.parseInt(full.slice(0, 2), 16),
    g: Number.parseInt(full.slice(2, 4), 16),
    b: Number.parseInt(full.slice(4, 6), 16),
  };
}

export function rgbToHex({ r, g, b }: RgbColor): string {
  const toHex = (n: number) => clamp(Math.round(n), 0, 255).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`.toUpperCase();
}

function linearizeChannel(channel: number): number {
  const s = channel / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

export function getRelativeLuminance(hex: string): number {
  const rgb = parseHexToRgb(hex);
  if (!rgb) return 0;
  return (
    0.2126 * linearizeChannel(rgb.r) +
    0.7152 * linearizeChannel(rgb.g) +
    0.0722 * linearizeChannel(rgb.b)
  );
}

/**
 * Calculates WCAG 2.1 contrast ratio between two HEX colors (1.0 .. 21.0).
 */
export function calculateContrastRatio(hex1: string, hex2: string): number {
  const l1 = getRelativeLuminance(hex1);
  const l2 = getRelativeLuminance(hex2);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

function mixHex(baseHex: string, targetHex: string, ratio: number): string {
  const base = parseHexToRgb(baseHex);
  const target = parseHexToRgb(targetHex);
  if (!base || !target) return baseHex;
  const weight = clamp(ratio, 0, 1);
  return rgbToHex({
    r: base.r + (target.r - base.r) * weight,
    g: base.g + (target.g - base.g) * weight,
    b: base.b + (target.b - base.b) * weight,
  });
}

function hexWithAlpha(hex: string, alpha: number): string {
  const rgb = parseHexToRgb(hex);
  if (!rgb) return `rgba(225, 233, 239, ${alpha})`;
  return `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${alpha})`;
}

function pickContrastingText(backgroundHex: string): string {
  const darkCandidate = '#10161E';
  const lightCandidate = '#F8FAFC';
  const darkRatio = calculateContrastRatio(backgroundHex, darkCandidate);
  const lightRatio = calculateContrastRatio(backgroundHex, lightCandidate);
  return darkRatio >= lightRatio ? darkCandidate : lightCandidate;
}

export function deriveCustomThemeVariables(colors: CustomThemeColors): ThemeCssVariables {
  const backgroundHex = normalizeHexColor(
    colors.backgroundHex,
    DEFAULT_CUSTOM_COLORS.backgroundHex,
  );
  const textHex = normalizeHexColor(colors.textHex, DEFAULT_CUSTOM_COLORS.textHex);
  const primaryButtonHex = normalizeHexColor(
    colors.primaryButtonHex,
    DEFAULT_CUSTOM_COLORS.primaryButtonHex,
  );

  const isLight = getRelativeLuminance(backgroundHex) > 0.35;
  const shiftTarget = isLight ? textHex : '#FFFFFF';
  const card = mixHex(backgroundHex, '#FFFFFF', isLight ? 0.55 : 0.06);
  const popover = mixHex(card, shiftTarget, 0.04);
  const muted = mixHex(backgroundHex, shiftTarget, isLight ? 0.08 : 0.11);
  const secondary = mixHex(backgroundHex, shiftTarget, isLight ? 0.06 : 0.09);
  const mutedForeground = mixHex(textHex, backgroundHex, 0.38);
  const primaryForeground = pickContrastingText(primaryButtonHex);
  const accent = mixHex(primaryButtonHex, isLight ? '#4F46E5' : '#9B77F5', 0.35);

  return {
    '--background': backgroundHex,
    '--foreground': textHex,
    '--card': card,
    '--card-foreground': textHex,
    '--popover': popover,
    '--popover-foreground': textHex,
    '--primary': primaryButtonHex,
    '--primary-foreground': primaryForeground,
    '--secondary': secondary,
    '--secondary-foreground': textHex,
    '--muted': muted,
    '--muted-foreground': mutedForeground,
    '--accent': accent,
    '--accent-foreground': pickContrastingText(accent),
    '--destructive': isLight ? '#DC2626' : '#F05050',
    '--destructive-foreground': '#FAFAFA',
    '--border': hexWithAlpha(textHex, isLight ? 0.12 : 0.1),
    '--input': hexWithAlpha(textHex, isLight ? 0.16 : 0.14),
    '--ring': hexWithAlpha(primaryButtonHex, 0.55),
  };
}

function hslToHex(hue: number, saturation: number, lightness: number): string {
  const h = ((hue % 360) + 360) % 360;
  const s = clamp(saturation, 0, 100) / 100;
  const l = clamp(lightness, 0, 100) / 100;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;

  let rPrime = 0;
  let gPrime = 0;
  let bPrime = 0;

  if (h < 60) [rPrime, gPrime, bPrime] = [c, x, 0];
  else if (h < 120) [rPrime, gPrime, bPrime] = [x, c, 0];
  else if (h < 180) [rPrime, gPrime, bPrime] = [0, c, x];
  else if (h < 240) [rPrime, gPrime, bPrime] = [0, x, c];
  else if (h < 300) [rPrime, gPrime, bPrime] = [x, 0, c];
  else [rPrime, gPrime, bPrime] = [c, 0, x];

  return rgbToHex({
    r: (rPrime + m) * 255,
    g: (gPrime + m) * 255,
    b: (bPrime + m) * 255,
  });
}

/**
 * Generates a harmonious custom color palette guaranteed to satisfy WCAG AA (>= 4.5:1)
 * contrast between background and foreground text.
 */
export function generateRandomHarmoniousTheme(): CustomThemeColors {
  const baseHue = Math.floor(Math.random() * 360);
  const isLightMode = Math.random() > 0.55;
  const accentHue = (baseHue + 130 + Math.floor(Math.random() * 80)) % 360;

  const backgroundHex = isLightMode
    ? hslToHex(baseHue, 18 + Math.random() * 14, 93 + Math.random() * 4)
    : hslToHex(baseHue, 22 + Math.random() * 16, 9 + Math.random() * 6);

  let textHex = isLightMode
    ? hslToHex(baseHue, 20 + Math.random() * 12, 14 + Math.random() * 8)
    : hslToHex(baseHue, 16 + Math.random() * 14, 88 + Math.random() * 7);

  if (calculateContrastRatio(backgroundHex, textHex) < 4.5) {
    textHex = isLightMode ? '#141923' : '#EEF3F8';
  }

  const primaryButtonHex = isLightMode
    ? hslToHex(accentHue, 55 + Math.random() * 20, 36 + Math.random() * 10)
    : hslToHex(accentHue, 68 + Math.random() * 18, 60 + Math.random() * 12);

  return { backgroundHex, textHex, primaryButtonHex };
}

export function resolveThemeVariables(
  themeId: ThemeId,
  customColors?: CustomThemeColors | null,
): ThemeCssVariables {
  if (themeId === 'custom') {
    return deriveCustomThemeVariables(customColors ?? DEFAULT_CUSTOM_COLORS);
  }
  return THEME_PRESETS[themeId] ?? THEME_PRESETS['dark-default'];
}

const SAFE_LOCAL_URL_PREFIXES = [
  'file:///',
  'asset://localhost/',
  'https://asset.localhost/',
  'http://asset.localhost/',
  'tauri://localhost/',
] as const;

const SAFE_DATA_IMAGE_REGEX = /^data:image\/(png|jpeg|jpg|webp|gif|avif);base64,[A-Za-z0-9+/=]+$/i;
const WINDOWS_ABS_PATH_REGEX = /^[A-Za-z]:[\\/]/;
const POSIX_ABS_PATH_REGEX = /^\/(?!\/)/;

function hasControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

function escapeCssUrl(url: string): string {
  return url
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

/**
 * Validates and sanitizes a wallpaper path/URL against CSS Injection and Air-Gapped Shield
 * (Rule 01): blocks external http(s), javascript:, vbscript:, non-image data:, control chars,
 * and path traversal (`..`). Returns an escaped CSS-safe URL or `null` if rejected.
 */
export function sanitizeWallpaperUrl(rawPath: string): string | null {
  if (hasControlChars(rawPath)) {
    return null;
  }
  const trimmed = rawPath.trim();
  if (!trimmed || trimmed.includes('..')) {
    return null;
  }

  const lower = trimmed.toLowerCase();
  if (SAFE_DATA_IMAGE_REGEX.test(trimmed)) {
    return trimmed;
  }
  if (lower.startsWith('blob:') && !/["'\s();]/.test(trimmed)) {
    return trimmed;
  }
  if (SAFE_LOCAL_URL_PREFIXES.some((prefix) => lower.startsWith(prefix))) {
    return escapeCssUrl(trimmed);
  }
  if (WINDOWS_ABS_PATH_REGEX.test(trimmed) || POSIX_ABS_PATH_REGEX.test(trimmed)) {
    const normalized = trimmed.replace(/\\/g, '/');
    return escapeCssUrl(normalized);
  }

  return null;
}

function disableWallpaper(root: HTMLElement): void {
  root.setAttribute('data-wallpaper', 'disabled');
  root.style.setProperty('--wallpaper-url', 'none');
  root.style.setProperty('--wallpaper-dimming', '0');
  root.style.setProperty('--wallpaper-blur', '0px');
}

function applyWallpaperVariables(root: HTMLElement, wallpaper: WallpaperSettings): void {
  if (!wallpaper.enabled || !wallpaper.customImagePath) {
    disableWallpaper(root);
    return;
  }

  const safeUrl = sanitizeWallpaperUrl(wallpaper.customImagePath);
  if (!safeUrl) {
    disableWallpaper(root);
    return;
  }

  const clampedOpacity = clamp(wallpaper.dimmingOpacity, 0.05, 0.5);
  const clampedBlur = Math.round(clamp(wallpaper.blurRadiusPx, 0, 20));

  root.setAttribute('data-wallpaper', 'enabled');
  root.style.setProperty('--wallpaper-url', `url("${safeUrl}")`);
  root.style.setProperty('--wallpaper-dimming', String(clampedOpacity));
  root.style.setProperty('--wallpaper-blur', `${clampedBlur}px`);
}

/**
 * Reactively applies all appearance tokens (theme, scale, compact mode, wallpaper, Monaco theme)
 * directly to `document.documentElement` without `window.location.reload()`.
 */
export function applyAppearanceHotReload(appearance: AppearanceSettings): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const vars = resolveThemeVariables(appearance.themeId, appearance.customColors);

  root.setAttribute('data-theme', appearance.themeId);
  root.setAttribute('data-compact-mode', appearance.compactMode ? 'true' : 'false');

  for (const [cssVar, value] of Object.entries(vars)) {
    root.style.setProperty(cssVar, value);
    const tailwindColorVar = cssVar.replace(/^--/, '--color-');
    root.style.setProperty(tailwindColorVar, value);
  }

  const clampedScale = clamp(appearance.uiScale, 0.85, 1.5);
  root.style.setProperty('--ui-scale', String(clampedScale));
  root.style.fontSize = `${Math.round(clampedScale * 100)}%`;

  applyWallpaperVariables(root, appearance.wallpaper);
  applyMonacoTheme(appearance.themeId, appearance.customColors);
}

/**
 * Reactively updates all mounted Monaco Editor instances without reloading the window.
 */
export function applyEditorOptionsHotReload(editor: EditorSettings): void {
  if (typeof window === 'undefined') return;
  const monacoGlobal = (window as unknown as WindowWithMonaco).monaco;
  const editors = monacoGlobal?.editor?.getEditors?.();
  if (!editors || editors.length === 0) return;

  const computedLineHeight = Math.round(editor.fontSize * editor.lineHeight);
  const options: Record<string, unknown> = {
    fontSize: editor.fontSize,
    fontFamily: editor.fontFamily,
    fontLigatures: editor.fontLigatures,
    lineHeight: computedLineHeight,
    tabSize: editor.tabSize,
    wordWrap: editor.wordWrap,
    minimap: { enabled: editor.minimapEnabled },
    cursorBlinking: editor.cursorBlinking,
  };

  for (const instance of editors) {
    instance.updateOptions(options);
  }
}
