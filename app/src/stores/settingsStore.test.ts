import {
  DEFAULT_APP_CONFIG,
  type EffectiveSettingsPayload,
  type KeybindingConflict,
  type KeybindingEntry,
} from '@/core/ipc/settingsTypes';
import * as themeEngine from '@/features/settings/themeEngine';
import { invoke } from '@tauri-apps/api/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { setNestedValue, useSettingsStore } from './settingsStore';

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(),
}));

function createPayload(
  overrides: Partial<EffectiveSettingsPayload> = {},
): EffectiveSettingsPayload {
  return {
    effective: {
      editor: { ...DEFAULT_APP_CONFIG.editor },
      appearance: {
        ...DEFAULT_APP_CONFIG.appearance,
        wallpaper: { ...DEFAULT_APP_CONFIG.appearance.wallpaper },
      },
      ai: { ...DEFAULT_APP_CONFIG.ai },
    },
    userGlobal: {
      appearance: { themeId: 'dark-default' },
      editor: { fontSize: 14 },
    },
    workspace: null,
    overriddenKeys: [],
    recoveredFromCorruption: false,
    corruptedBackupPath: null,
    ...overrides,
  };
}

describe('settingsStore (TASK-034.2)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useSettingsStore.setState({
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
    });
  });

  it('setNestedValue updates deeply nested paths immutably and blocks prototype pollution', () => {
    const initial = { appearance: { themeId: 'dark-default' } };
    const updated = setNestedValue(initial, 'appearance.wallpaper.blurRadiusPx', 12);

    expect(updated).toEqual({
      appearance: {
        themeId: 'dark-default',
        wallpaper: { blurRadiusPx: 12 },
      },
    });
    expect(initial).toEqual({ appearance: { themeId: 'dark-default' } });

    const polluted = setNestedValue({}, '__proto__.polluted', true);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(polluted).toEqual({});
  });

  it('loadSettings fetches effective payload, triggers Hot-Reload, and records corruption recovery banner', async () => {
    const appearanceSpy = vi.spyOn(themeEngine, 'applyAppearanceHotReload');
    const editorSpy = vi.spyOn(themeEngine, 'applyEditorOptionsHotReload');

    const payload = createPayload({
      effective: {
        ...DEFAULT_APP_CONFIG,
        appearance: { ...DEFAULT_APP_CONFIG.appearance, themeId: 'beige-gold-warm' },
      },
      overriddenKeys: ['editor.tabSize'],
      recoveredFromCorruption: true,
      corruptedBackupPath: 'C:/project/.localghost/settings.corrupted.json',
    });
    vi.mocked(invoke).mockResolvedValueOnce(payload);

    await useSettingsStore.getState().openSettings('C:/project');

    const state = useSettingsStore.getState();
    expect(state.isOpen).toBe(true);
    expect(state.isLoading).toBe(false);
    expect(state.effectiveSettings.appearance.themeId).toBe('beige-gold-warm');
    expect(state.overriddenKeys).toEqual(['editor.tabSize']);
    expect(state.recoveredFromCorruption).toBe(true);
    expect(state.corruptedBackupPath).toBe('C:/project/.localghost/settings.corrupted.json');
    expect(invoke).toHaveBeenCalledWith('cmd_settings_get_effective', {
      workspacePath: 'C:/project',
    });
    expect(appearanceSpy).toHaveBeenCalledWith(payload.effective.appearance);
    expect(editorSpy).toHaveBeenCalledWith(payload.effective.editor);

    useSettingsStore.getState().dismissRecoveryBanner();
    expect(useSettingsStore.getState().recoveredFromCorruption).toBe(false);
    expect(useSettingsStore.getState().corruptedBackupPath).toBeNull();

    useSettingsStore.getState().closeSettings();
    expect(useSettingsStore.getState().isOpen).toBe(false);
  });

  it('loadSettings handles IPC errors gracefully', async () => {
    vi.mocked(invoke).mockRejectedValueOnce('SQLite busy');

    await useSettingsStore.getState().loadSettings();

    const state = useSettingsStore.getState();
    expect(state.isLoading).toBe(false);
    expect(state.error).toBe('SQLite busy');
  });

  it('updateSettingValue saves scoped JSON for user and workspace scopes and triggers Hot-Reload', async () => {
    const appearanceSpy = vi.spyOn(themeEngine, 'applyAppearanceHotReload');

    useSettingsStore.setState({
      scope: 'user',
      userGlobal: { appearance: { themeId: 'dark-default' } },
    });

    const userSavedPayload = createPayload({
      effective: {
        ...DEFAULT_APP_CONFIG,
        appearance: { ...DEFAULT_APP_CONFIG.appearance, themeId: 'deep-graphite' },
      },
      userGlobal: { appearance: { themeId: 'deep-graphite' } },
    });
    vi.mocked(invoke).mockResolvedValueOnce(userSavedPayload);

    await useSettingsStore.getState().updateSettingValue('appearance.themeId', 'deep-graphite');

    expect(invoke).toHaveBeenCalledWith('cmd_settings_save_scoped', {
      scope: 'user',
      settingsJson: JSON.stringify({ appearance: { themeId: 'deep-graphite' } }, null, 2),
      workspacePath: null,
    });
    expect(useSettingsStore.getState().saveSuccess).toBe(true);
    expect(appearanceSpy).toHaveBeenCalledWith(userSavedPayload.effective.appearance);

    // Switch to workspace scope
    useSettingsStore.getState().setScope('workspace');
    const wsSavedPayload = createPayload({
      workspace: { editor: { tabSize: 4 } },
      overriddenKeys: ['editor.tabSize'],
    });
    vi.mocked(invoke).mockResolvedValueOnce(wsSavedPayload);

    await useSettingsStore.getState().updateSettingValue('editor.tabSize', 4, 'C:/repo');

    expect(invoke).toHaveBeenLastCalledWith('cmd_settings_save_scoped', {
      scope: 'workspace',
      settingsJson: JSON.stringify({ editor: { tabSize: 4 } }, null, 2),
      workspacePath: 'C:/repo',
    });
    expect(useSettingsStore.getState().overriddenKeys).toEqual(['editor.tabSize']);
  });

  it('updateSettingValue handles IPC error without crashing', async () => {
    vi.mocked(invoke).mockRejectedValueOnce(new Error('Disk full'));

    await useSettingsStore.getState().updateSettingValue('editor.fontSize', 18);

    const state = useSettingsStore.getState();
    expect(state.isSaving).toBe(false);
    expect(state.saveSuccess).toBe(false);
    expect(state.error).toBe('Disk full');
  });

  it('saveRawJson validates JSON syntax and object root before calling IPC', async () => {
    const invalidSyntax = await useSettingsStore.getState().saveRawJson('{ bad json');
    expect(invalidSyntax).toBe(false);
    expect(useSettingsStore.getState().error).toBe('Синтаксическая ошибка в JSON настроек');
    expect(invoke).not.toHaveBeenCalled();

    const invalidRoot = await useSettingsStore.getState().saveRawJson('[1, 2, 3]');
    expect(invalidRoot).toBe(false);
    expect(useSettingsStore.getState().error).toBe(
      'Корневой элемент настроек JSON должен быть объектом',
    );
    expect(invoke).not.toHaveBeenCalled();

    const validJson = '{"editor":{"fontSize":16}}';
    vi.mocked(invoke).mockResolvedValueOnce(createPayload());
    const saved = await useSettingsStore.getState().saveRawJson(validJson, 'C:/repo');
    expect(saved).toBe(true);
    expect(useSettingsStore.getState().saveSuccess).toBe(true);
    expect(invoke).toHaveBeenCalledWith('cmd_settings_save_scoped', {
      scope: 'user',
      settingsJson: validJson,
      workspacePath: 'C:/repo',
    });
  });

  it('resetSettingKey invokes cmd_settings_reset_key and applies Hot-Reload', async () => {
    const editorSpy = vi.spyOn(themeEngine, 'applyEditorOptionsHotReload');
    const payload = createPayload({ overriddenKeys: [] });
    vi.mocked(invoke).mockResolvedValueOnce(payload);

    await useSettingsStore.getState().resetSettingKey('editor.tabSize', 'C:/repo');

    expect(invoke).toHaveBeenCalledWith('cmd_settings_reset_key', {
      keyPath: 'editor.tabSize',
      workspacePath: 'C:/repo',
    });
    expect(useSettingsStore.getState().overriddenKeys).toEqual([]);
    expect(editorSpy).toHaveBeenCalledWith(payload.effective.editor);

    vi.mocked(invoke).mockRejectedValueOnce('Reset failed');
    await useSettingsStore.getState().resetSettingKey('editor.tabSize', 'C:/repo');
    expect(useSettingsStore.getState().error).toBe('Reset failed');
  });

  it('loadKeybindings and saveKeybinding sync entries and conflicts with backend', async () => {
    const entry: KeybindingEntry = {
      commandId: 'workbench.action.openSettings',
      key: 'Ctrl+,',
      when: null,
      isUserDefined: true,
    };
    const conflict: KeybindingConflict = {
      key: 'Ctrl+,',
      commands: ['workbench.action.openSettings', 'editor.action.custom'],
      whenContexts: [null, null],
    };

    vi.mocked(invoke).mockResolvedValueOnce([entry]).mockResolvedValueOnce([conflict]);

    await useSettingsStore.getState().loadKeybindings();
    expect(useSettingsStore.getState().keybindings).toEqual([entry]);
    expect(useSettingsStore.getState().conflicts).toEqual([conflict]);

    const updatedEntry: KeybindingEntry = { ...entry, key: 'Ctrl+Alt+S' };
    vi.mocked(invoke)
      .mockResolvedValueOnce([]) // cmd_settings_save_keybinding -> KeybindingConflict[]
      .mockResolvedValueOnce([updatedEntry]); // cmd_settings_get_keybindings -> KeybindingEntry[]

    await useSettingsStore.getState().saveKeybinding(updatedEntry);
    expect(invoke).toHaveBeenCalledWith('cmd_settings_save_keybinding', { entry: updatedEntry });
    expect(useSettingsStore.getState().conflicts).toEqual([]);
    expect(useSettingsStore.getState().keybindings).toEqual([updatedEntry]);
    expect(useSettingsStore.getState().saveSuccess).toBe(true);
  });

  it('loadMonospaceFonts, loadJsonSchema, and UI setters update store state cleanly', async () => {
    useSettingsStore.getState().setActiveCategory('ai');
    useSettingsStore.getState().setSearchQuery('fontSize');
    useSettingsStore.getState().setRawJsonMode(true);
    expect(useSettingsStore.getState().activeCategory).toBe('ai');
    expect(useSettingsStore.getState().searchQuery).toBe('fontSize');
    expect(useSettingsStore.getState().rawJsonMode).toBe(true);

    vi.mocked(invoke).mockResolvedValueOnce(['JetBrains Mono', 'Consolas']);
    await useSettingsStore.getState().loadMonospaceFonts();
    expect(useSettingsStore.getState().monospaceFonts).toEqual(['JetBrains Mono', 'Consolas']);

    vi.mocked(invoke).mockResolvedValueOnce(
      '{"$schema":"https://json-schema.org/draft/2020-12/schema"}',
    );
    await useSettingsStore.getState().loadJsonSchema();
    expect(useSettingsStore.getState().jsonSchema).toContain('json-schema.org');
  });

  it('handles IPC error branches in saveRawJson, loadKeybindings, and saveKeybinding', async () => {
    vi.mocked(invoke).mockRejectedValueOnce('Permission denied');
    const saved = await useSettingsStore.getState().saveRawJson('{"editor":{"fontSize":15}}');
    expect(saved).toBe(false);
    expect(useSettingsStore.getState().isSaving).toBe(false);
    expect(useSettingsStore.getState().saveSuccess).toBe(false);
    expect(useSettingsStore.getState().error).toBe('Permission denied');

    vi.mocked(invoke).mockRejectedValueOnce('Keybindings table locked');
    await useSettingsStore.getState().loadKeybindings();
    expect(useSettingsStore.getState().isLoading).toBe(false);
    expect(useSettingsStore.getState().error).toBe('Keybindings table locked');

    vi.mocked(invoke).mockRejectedValueOnce('Conflict save error');
    await useSettingsStore.getState().saveKeybinding({
      commandId: 'workbench.action.openSettings',
      key: 'Ctrl+,',
      when: null,
      isUserDefined: true,
    });
    expect(useSettingsStore.getState().isSaving).toBe(false);
    expect(useSettingsStore.getState().saveSuccess).toBe(false);
    expect(useSettingsStore.getState().error).toBe('Conflict save error');
  });
});
