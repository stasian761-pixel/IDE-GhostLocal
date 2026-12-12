import {
  type AppConfigSchema,
  DEFAULT_APP_CONFIG,
  type EffectiveSettingsPayload,
  type JsonObject,
  type KeybindingConflict,
  type KeybindingEntry,
  type SettingsCategory,
  type SettingsScope,
} from '@/core/ipc/settingsTypes';
import {
  applyAppearanceHotReload,
  applyEditorOptionsHotReload,
} from '@/features/settings/themeEngine';
import { invoke } from '@tauri-apps/api/core';
import { create } from 'zustand';

const FORBIDDEN_PATH_SEGMENTS = new Set(['__proto__', 'constructor', 'prototype']);

function extractErrorMessage(err: unknown, fallback: string): string {
  if (typeof err === 'string' && err.trim().length > 0) return err;
  if (err instanceof Error && err.message.trim().length > 0) return err.message;
  return fallback;
}

function isPlainObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Immutably sets a nested property by dot-delimited path (e.g. "appearance.wallpaper.blurRadiusPx").
 * Guards against prototype pollution segments.
 */
export function setNestedValue(source: JsonObject, dotPath: string, value: unknown): JsonObject {
  const segments = dotPath.split('.').filter((s) => s.length > 0);
  if (segments.length === 0 || segments.some((s) => FORBIDDEN_PATH_SEGMENTS.has(s))) {
    return { ...source };
  }

  const [head, ...rest] = segments;
  if (rest.length === 0) {
    return { ...source, [head]: value };
  }

  const existingChild = source[head];
  const childObject: JsonObject = isPlainObject(existingChild) ? existingChild : {};
  return {
    ...source,
    [head]: setNestedValue(childObject, rest.join('.'), value),
  };
}

function applyHotReloadFromConfig(config: AppConfigSchema): void {
  applyAppearanceHotReload(config.appearance);
  applyEditorOptionsHotReload(config.editor);
}

export interface SettingsState {
  isOpen: boolean;
  scope: SettingsScope;
  activeCategory: SettingsCategory;
  searchQuery: string;
  effectiveSettings: AppConfigSchema;
  userGlobal: JsonObject;
  workspace: JsonObject | null;
  overriddenKeys: string[];
  keybindings: KeybindingEntry[];
  conflicts: KeybindingConflict[];
  monospaceFonts: string[];
  jsonSchema: string | null;
  isLoading: boolean;
  isSaving: boolean;
  saveSuccess: boolean;
  error: string | null;
  recoveredFromCorruption: boolean;
  corruptedBackupPath: string | null;
  rawJsonMode: boolean;

  openSettings: (workspacePath?: string | null) => Promise<void>;
  closeSettings: () => void;
  setScope: (scope: SettingsScope) => void;
  setActiveCategory: (category: SettingsCategory) => void;
  setSearchQuery: (query: string) => void;
  setRawJsonMode: (enabled: boolean) => void;
  loadSettings: (workspacePath?: string | null) => Promise<void>;
  updateSettingValue: (
    path: string,
    value: unknown,
    workspacePath?: string | null,
  ) => Promise<void>;
  saveRawJson: (jsonText: string, workspacePath?: string | null) => Promise<boolean>;
  resetSettingKey: (path: string, workspacePath: string) => Promise<void>;
  loadKeybindings: () => Promise<void>;
  saveKeybinding: (entry: KeybindingEntry) => Promise<void>;
  loadMonospaceFonts: () => Promise<void>;
  loadJsonSchema: () => Promise<void>;
  dismissRecoveryBanner: () => void;
}

function mapPayloadToState(payload: EffectiveSettingsPayload) {
  return {
    effectiveSettings: payload.effective,
    userGlobal: isPlainObject(payload.userGlobal) ? payload.userGlobal : {},
    workspace: isPlainObject(payload.workspace) ? payload.workspace : null,
    overriddenKeys: payload.overriddenKeys ?? [],
    recoveredFromCorruption: payload.recoveredFromCorruption,
    corruptedBackupPath: payload.corruptedBackupPath,
  };
}

export const useSettingsStore = create<SettingsState>((set, get) => ({
  isOpen: false,
  scope: 'user',
  activeCategory: 'appearance',
  searchQuery: '',
  effectiveSettings: DEFAULT_APP_CONFIG,
  userGlobal: {},
  workspace: null,
  overriddenKeys: [],
  keybindings: [],
  conflicts: [],
  monospaceFonts: [],
  jsonSchema: null,
  isLoading: false,
  isSaving: false,
  saveSuccess: false,
  error: null,
  recoveredFromCorruption: false,
  corruptedBackupPath: null,
  rawJsonMode: false,

  openSettings: async (workspacePath?: string | null) => {
    set({ isOpen: true, error: null, saveSuccess: false });
    await get().loadSettings(workspacePath);
  },

  closeSettings: () => {
    set({ isOpen: false, saveSuccess: false });
  },

  setScope: (scope: SettingsScope) => {
    set({ scope, error: null, saveSuccess: false });
  },

  setActiveCategory: (activeCategory: SettingsCategory) => {
    set({ activeCategory });
  },

  setSearchQuery: (searchQuery: string) => {
    set({ searchQuery });
  },

  setRawJsonMode: (rawJsonMode: boolean) => {
    set({ rawJsonMode, error: null, saveSuccess: false });
  },

  loadSettings: async (workspacePath?: string | null) => {
    set({ isLoading: true, error: null });
    try {
      const payload = await invoke<EffectiveSettingsPayload>('cmd_settings_get_effective', {
        workspacePath: workspacePath ?? null,
      });
      set({ ...mapPayloadToState(payload), isLoading: false });
      applyHotReloadFromConfig(payload.effective);
    } catch (err) {
      set({
        isLoading: false,
        error: extractErrorMessage(err, 'Не удалось загрузить настройки приложения'),
      });
    }
  },

  updateSettingValue: async (path: string, value: unknown, workspacePath?: string | null) => {
    const { scope, userGlobal, workspace } = get();
    const baseObject = scope === 'workspace' ? (workspace ?? {}) : userGlobal;
    const updatedObject = setNestedValue(baseObject, path, value);
    const settingsJson = JSON.stringify(updatedObject, null, 2);

    set({ isSaving: true, saveSuccess: false, error: null });
    try {
      const payload = await invoke<EffectiveSettingsPayload>('cmd_settings_save_scoped', {
        scope,
        settingsJson,
        workspacePath: workspacePath ?? null,
      });
      set({ ...mapPayloadToState(payload), isSaving: false, saveSuccess: true });
      applyHotReloadFromConfig(payload.effective);
    } catch (err) {
      set({
        isSaving: false,
        saveSuccess: false,
        error: extractErrorMessage(err, 'Не удалось сохранить изменение настройки'),
      });
    }
  },

  saveRawJson: async (jsonText: string, workspacePath?: string | null) => {
    try {
      const parsed: unknown = JSON.parse(jsonText);
      if (!isPlainObject(parsed)) {
        set({ error: 'Корневой элемент настроек JSON должен быть объектом', saveSuccess: false });
        return false;
      }
    } catch {
      set({ error: 'Синтаксическая ошибка в JSON настроек', saveSuccess: false });
      return false;
    }

    const { scope } = get();
    set({ isSaving: true, saveSuccess: false, error: null });
    try {
      const payload = await invoke<EffectiveSettingsPayload>('cmd_settings_save_scoped', {
        scope,
        settingsJson: jsonText,
        workspacePath: workspacePath ?? null,
      });
      set({ ...mapPayloadToState(payload), isSaving: false, saveSuccess: true });
      applyHotReloadFromConfig(payload.effective);
      return true;
    } catch (err) {
      set({
        isSaving: false,
        saveSuccess: false,
        error: extractErrorMessage(err, 'Не удалось сохранить JSON настроек'),
      });
      return false;
    }
  },

  resetSettingKey: async (path: string, workspacePath: string) => {
    set({ isSaving: true, saveSuccess: false, error: null });
    try {
      const payload = await invoke<EffectiveSettingsPayload>('cmd_settings_reset_key', {
        keyPath: path,
        workspacePath,
      });
      set({ ...mapPayloadToState(payload), isSaving: false, saveSuccess: true });
      applyHotReloadFromConfig(payload.effective);
    } catch (err) {
      set({
        isSaving: false,
        saveSuccess: false,
        error: extractErrorMessage(err, 'Не удалось сбросить переопределение настройки'),
      });
    }
  },

  loadKeybindings: async () => {
    set({ isLoading: true, error: null });
    try {
      const [keybindings, conflicts] = await Promise.all([
        invoke<KeybindingEntry[]>('cmd_settings_get_keybindings'),
        invoke<KeybindingConflict[]>('cmd_settings_check_keybinding_conflicts'),
      ]);
      set({ keybindings, conflicts, isLoading: false });
    } catch (err) {
      set({
        isLoading: false,
        error: extractErrorMessage(err, 'Не удалось загрузить горячие клавиши'),
      });
    }
  },

  saveKeybinding: async (entry: KeybindingEntry) => {
    set({ isSaving: true, saveSuccess: false, error: null });
    try {
      const conflicts = await invoke<KeybindingConflict[]>('cmd_settings_save_keybinding', {
        entry,
      });
      const keybindings = await invoke<KeybindingEntry[]>('cmd_settings_get_keybindings');
      set({ keybindings, conflicts, isSaving: false, saveSuccess: true });
    } catch (err) {
      set({
        isSaving: false,
        saveSuccess: false,
        error: extractErrorMessage(err, 'Не удалось сохранить горячую клавишу'),
      });
    }
  },

  loadMonospaceFonts: async () => {
    try {
      const monospaceFonts = await invoke<string[]>('cmd_settings_get_monospace_fonts');
      set({ monospaceFonts });
    } catch (err) {
      set({ error: extractErrorMessage(err, 'Не удалось загрузить список моноширинных шрифтов') });
    }
  },

  loadJsonSchema: async () => {
    try {
      const jsonSchema = await invoke<string>('cmd_settings_get_json_schema');
      set({ jsonSchema });
    } catch (err) {
      set({ error: extractErrorMessage(err, 'Не удалось загрузить JSON-схему настроек') });
    }
  },

  dismissRecoveryBanner: () => {
    set({ recoveredFromCorruption: false, corruptedBackupPath: null });
  },
}));
