/**
 * Strict TypeScript DTOs for Settings, Multi-Theme Cascade, and Keybindings (TASK-034.2).
 * Mirrors Rust models in `app/src-tauri/src/settings/models.rs` (strict camelCase).
 */

export type ThemeId =
  | 'dark-default'
  | 'deep-graphite'
  | 'light-paper'
  | 'beige-gold-warm'
  | 'custom';

export const VALID_THEME_IDS: readonly ThemeId[] = [
  'dark-default',
  'deep-graphite',
  'light-paper',
  'beige-gold-warm',
  'custom',
] as const;

export type SettingsScope = 'user' | 'workspace';

export type SettingsCategory = 'appearance' | 'editor' | 'ai' | 'keybindings' | 'advanced';

export type JsonObject = Record<string, unknown>;

export interface CustomThemeColors {
  backgroundHex: string;
  textHex: string;
  primaryButtonHex: string;
}

export interface WallpaperSettings {
  enabled: boolean;
  customImagePath: string | null;
  dimmingOpacity: number;
  blurRadiusPx: number;
}

export interface EditorSettings {
  fontSize: number;
  fontFamily: string;
  fontLigatures: boolean;
  lineHeight: number;
  tabSize: number;
  wordWrap: string;
  minimapEnabled: boolean;
  cursorBlinking: string;
}

export interface AppearanceSettings {
  themeId: ThemeId;
  uiScale: number;
  accentColor: string;
  customColors: CustomThemeColors | null;
  fontColorScale: string | null;
  compactMode: boolean;
  wallpaper: WallpaperSettings;
}

export interface AiInferenceSettings {
  defaultModelPath: string | null;
  gpuNglLayers: number;
  contextWindowTokens: number;
  cpuThreads: number;
  flashAttention: boolean;
  temperature: number;
  topP: number;
}

export interface AppConfigSchema {
  editor: EditorSettings;
  appearance: AppearanceSettings;
  ai: AiInferenceSettings;
}

export interface EffectiveSettingsPayload {
  effective: AppConfigSchema;
  userGlobal: JsonObject;
  workspace: JsonObject | null;
  overriddenKeys: string[];
  recoveredFromCorruption: boolean;
  corruptedBackupPath: string | null;
}

export interface KeybindingEntry {
  commandId: string;
  key: string;
  when: string | null;
  isUserDefined: boolean;
}

export interface KeybindingConflict {
  key: string;
  commands: string[];
  whenContexts: (string | null)[];
}

export const DEFAULT_APP_CONFIG: AppConfigSchema = {
  editor: {
    fontSize: 14,
    fontFamily: 'JetBrains Mono, Consolas, monospace',
    fontLigatures: true,
    lineHeight: 1.5,
    tabSize: 2,
    wordWrap: 'off',
    minimapEnabled: true,
    cursorBlinking: 'smooth',
  },
  appearance: {
    themeId: 'dark-default',
    uiScale: 1.0,
    accentColor: '#5BF0B8',
    customColors: null,
    fontColorScale: null,
    compactMode: false,
    wallpaper: {
      enabled: false,
      customImagePath: null,
      dimmingOpacity: 0.2,
      blurRadiusPx: 4,
    },
  },
  ai: {
    defaultModelPath: null,
    gpuNglLayers: 28,
    contextWindowTokens: 16384,
    cpuThreads: 10,
    flashAttention: true,
    temperature: 0.2,
    topP: 0.9,
  },
};
