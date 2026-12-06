import { DEFAULT_APP_CONFIG } from '@/core/ipc/settingsTypes';
import { useAppStore } from '@/stores/appStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { invoke } from '@tauri-apps/api/core';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SettingsModal } from './SettingsModal';

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn().mockResolvedValue([]),
}));

vi.mock('@/components/workspace/monacoConfig', () => ({}));

vi.mock('@monaco-editor/react', () => ({
  default: ({ value, onChange }: { value?: string; onChange?: (val: string) => void }) => (
    <textarea
      data-testid="mock-monaco-json"
      value={value}
      onChange={(e) => onChange?.(e.target.value)}
    />
  ),
}));

function resetStores(overrides: Partial<ReturnType<typeof useSettingsStore.getState>> = {}) {
  useAppStore.setState({
    activeProjectPath: 'C:\\Projects\\LocalGhost',
    activeProjectId: 'proj-1',
    activeProjectName: 'LocalGhost',
  });

  useSettingsStore.setState({
    isOpen: true,
    scope: 'user',
    activeCategory: 'appearance',
    searchQuery: '',
    effectiveSettings: structuredClone(DEFAULT_APP_CONFIG),
    userGlobal: {},
    workspace: {},
    overriddenKeys: [],
    keybindings: [],
    conflicts: [],
    monospaceFonts: ['JetBrains Mono, Consolas, monospace'],
    jsonSchema: '{"type":"object"}',
    isLoading: false,
    isSaving: false,
    saveSuccess: false,
    error: null,
    recoveredFromCorruption: false,
    corruptedBackupPath: null,
    rawJsonMode: false,
    updateSettingValue: vi.fn().mockResolvedValue(undefined),
    resetSettingKey: vi.fn().mockResolvedValue(undefined),
    loadSettings: vi.fn().mockResolvedValue(undefined),
    loadKeybindings: vi.fn().mockResolvedValue(undefined),
    loadMonospaceFonts: vi.fn().mockResolvedValue(undefined),
    loadJsonSchema: vi.fn().mockResolvedValue(undefined),
    saveKeybinding: vi.fn().mockResolvedValue(undefined),
    saveRawJson: vi.fn().mockResolvedValue(true),
    dismissRecoveryBanner: vi.fn(),
    closeSettings: vi.fn(),
    ...overrides,
  });
}

describe('SettingsModal (SCR-07)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetStores();
  });

  it('does not render when isOpen is false', () => {
    resetStores({ isOpen: false });
    const { container } = render(<SettingsModal />);
    expect(container.firstChild).toBeNull();
  });

  it('renders UI states matrix: loading, error, recovery, success', () => {
    const dismissSpy = vi.fn();
    resetStores({
      isLoading: true,
      error: 'Ошибка записи settings.json',
      recoveredFromCorruption: true,
      corruptedBackupPath: 'settings.corrupted.json',
      saveSuccess: true,
      dismissRecoveryBanner: dismissSpy,
    });

    render(<SettingsModal />);

    expect(screen.getByRole('dialog')).toBeDefined();
    expect(screen.getByLabelText('Загрузка настроек')).toBeDefined();
    expect(screen.getByRole('alert').textContent).toContain('Ошибка записи settings.json');
    expect(screen.getByRole('status').textContent).toContain(
      'Обнаружен повреждённый файл настроек',
    );
    expect(screen.getByText('Сохранено')).toBeDefined();

    fireEvent.click(screen.getByLabelText('Скрыть уведомление о восстановлении'));
    expect(dismissSpy).toHaveBeenCalledTimes(1);
  });

  it('shows empty state on unmatched search and resets search on button click', () => {
    resetStores({ searchQuery: 'несуществующая_настройка_xyz' });

    render(<SettingsModal />);

    expect(screen.getByText(/ничего не найдено/i)).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Сбросить поиск' }));
    expect(useSettingsStore.getState().searchQuery).toBe('');
  });

  it('renders cross-category search results regardless of activeCategory (BLOCKER-3)', () => {
    resetStores({
      activeCategory: 'appearance',
      searchQuery: 'миникарта',
    });

    render(<SettingsModal />);

    expect(screen.getByText('Миникарта кода')).toBeDefined();
  });

  it('switches among all 5 themes including deep-graphite, beige-gold-warm, and custom', () => {
    const updateSpy = vi.fn().mockResolvedValue(undefined);
    resetStores({ updateSettingValue: updateSpy });

    render(<SettingsModal />);

    expect(screen.getByText('Тёмная')).toBeDefined();
    expect(screen.getByText('Графитовая')).toBeDefined();
    expect(screen.getByText('Светлая')).toBeDefined();
    expect(screen.getByText('Бежево-золотистая')).toBeDefined();
    expect(screen.getByText('Пользовательская')).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: /Бежево-золотистая/i }));
    expect(updateSpy).toHaveBeenCalledWith(
      'appearance.themeId',
      'beige-gold-warm',
      'C:\\Projects\\LocalGhost',
    );

    fireEvent.click(screen.getByRole('button', { name: /Графитовая/i }));
    expect(updateSpy).toHaveBeenCalledWith(
      'appearance.themeId',
      'deep-graphite',
      'C:\\Projects\\LocalGhost',
    );
  });

  it('allows manual HEX keyboard editing and randomizer in CustomThemePanel (BLOCKER-2)', () => {
    const updateSpy = vi.fn().mockResolvedValue(undefined);
    const customConfig = structuredClone(DEFAULT_APP_CONFIG);
    customConfig.appearance.themeId = 'custom';
    customConfig.appearance.customColors = {
      backgroundHex: '#0E141C',
      textHex: '#E1E9EF',
      primaryButtonHex: '#5BF0B8',
    };

    resetStores({
      effectiveSettings: customConfig,
      updateSettingValue: updateSpy,
    });

    render(<SettingsModal />);

    const bgHexInput = screen.getByLabelText('Цвет фона HEX') as HTMLInputElement;
    // Partial typing stays in draft without immediate overwrite
    fireEvent.change(bgHexInput, { target: { value: '#12' } });
    expect(bgHexInput.value).toBe('#12');
    expect(updateSpy).not.toHaveBeenCalled();

    // Invalid value resets on blur
    fireEvent.blur(bgHexInput);
    expect(bgHexInput.value).toBe('#0E141C');

    // Full valid 6-char HEX commits immediately
    fireEvent.change(bgHexInput, { target: { value: '#1a2b3c' } });
    expect(updateSpy).toHaveBeenCalledWith(
      'appearance.customColors',
      expect.objectContaining({ backgroundHex: '#1A2B3C' }),
      'C:\\Projects\\LocalGhost',
    );

    fireEvent.click(screen.getByRole('button', { name: /Случайная гармоничная палитра/i }));
    expect(updateSpy).toHaveBeenCalledWith(
      'appearance.customColors',
      expect.objectContaining({
        backgroundHex: expect.stringMatching(/^#[0-9A-F]{6}$/),
        textHex: expect.stringMatching(/^#[0-9A-F]{6}$/),
        primaryButtonHex: expect.stringMatching(/^#[0-9A-F]{6}$/),
      }),
      'C:\\Projects\\LocalGhost',
    );
  });

  it('handles WallpaperControls toggle, file picker, dimming, and blur sliders', async () => {
    const updateSpy = vi.fn().mockResolvedValue(undefined);
    vi.mocked(invoke).mockResolvedValueOnce(['C:\\Images\\bg.png']);

    const wpConfig = structuredClone(DEFAULT_APP_CONFIG);
    wpConfig.appearance.wallpaper.enabled = true;
    resetStores({ effectiveSettings: wpConfig, updateSettingValue: updateSpy });

    render(<SettingsModal />);

    fireEvent.click(screen.getByRole('button', { name: /Выбрать файл/i }));
    await waitFor(() => {
      expect(invoke).toHaveBeenCalledWith('cmd_dialog_pick_files');
      expect(updateSpy).toHaveBeenCalledWith(
        'appearance.wallpaper.customImagePath',
        'C:\\Images\\bg.png',
        'C:\\Projects\\LocalGhost',
      );
    });

    const dimmingSlider = screen.getByLabelText('Затемнение фона');
    fireEvent.change(dimmingSlider, { target: { value: '0.35' } });
    fireEvent.pointerUp(dimmingSlider);
    expect(updateSpy).toHaveBeenCalledWith(
      'appearance.wallpaper.dimmingOpacity',
      0.35,
      'C:\\Projects\\LocalGhost',
    );

    const blurSlider = screen.getByLabelText('Размытие фона');
    fireEvent.change(blurSlider, { target: { value: '12' } });
    fireEvent.pointerUp(blurSlider);
    expect(updateSpy).toHaveBeenCalledWith(
      'appearance.wallpaper.blurRadiusPx',
      12,
      'C:\\Projects\\LocalGhost',
    );
  });

  it('renders EditorSettingsSection controls and updates editor settings', () => {
    const updateSpy = vi.fn().mockResolvedValue(undefined);
    resetStores({ activeCategory: 'editor', updateSettingValue: updateSpy });

    render(<SettingsModal />);

    fireEvent.change(screen.getByLabelText('Размер шрифта'), { target: { value: '16' } });
    expect(updateSpy).toHaveBeenCalledWith('editor.fontSize', 16, 'C:\\Projects\\LocalGhost');

    fireEvent.change(screen.getByLabelText('Перенос строк'), { target: { value: 'on' } });
    expect(updateSpy).toHaveBeenCalledWith('editor.wordWrap', 'on', 'C:\\Projects\\LocalGhost');

    fireEvent.click(screen.getByLabelText('Миникарта кода'));
    expect(updateSpy).toHaveBeenCalledWith(
      'editor.minimapEnabled',
      false,
      'C:\\Projects\\LocalGhost',
    );
  });

  it('renders AdvancedSettingsSection and triggers JSON mode and reload', () => {
    const loadSpy = vi.fn().mockResolvedValue(undefined);
    resetStores({
      activeCategory: 'advanced',
      overriddenKeys: ['editor.fontSize'],
      loadSettings: loadSpy,
    });

    render(<SettingsModal />);

    expect(screen.getByText(/Управление конфигурацией и JSON-режим/i)).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: /Перезагрузить с диска/i }));
    expect(loadSpy).toHaveBeenCalledWith('C:\\Projects\\LocalGhost');

    fireEvent.click(screen.getByRole('button', { name: /Открыть JSON редактор/i }));
    expect(useSettingsStore.getState().rawJsonMode).toBe(true);
  });

  it('displays project override badge and calls resetSettingKey', () => {
    const resetSpy = vi.fn().mockResolvedValue(undefined);
    resetStores({
      overriddenKeys: ['appearance.themeId'],
      resetSettingKey: resetSpy,
    });

    render(<SettingsModal />);

    expect(screen.getByText('В проекте')).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: /Сбросить параметр Тема оформления/i }));
    expect(resetSpy).toHaveBeenCalledWith('appearance.themeId', 'C:\\Projects\\LocalGhost');
  });

  it('disables workspace scope tab when no project is open', () => {
    resetStores();
    useAppStore.setState({ activeProjectPath: null });

    render(<SettingsModal />);

    const workspaceTab = screen.getByRole('tab', { name: /Рабочая область/i });
    expect((workspaceTab as HTMLButtonElement).disabled).toBe(true);
  });

  it('handles keybindings conflicts, capture, reserved combo block, and Escape without closing modal (BLOCKER-4)', async () => {
    const saveKbSpy = vi.fn().mockResolvedValue(undefined);
    const closeSpy = vi.fn();
    resetStores({
      activeCategory: 'keybindings',
      saveKeybinding: saveKbSpy,
      closeSettings: closeSpy,
      keybindings: [
        {
          commandId: 'checkpoints.instantRollback',
          key: 'Ctrl+Alt+Z',
          when: 'workspace',
          isUserDefined: false,
        },
        {
          commandId: 'plugins.undoPluginInstall',
          key: 'Ctrl+Alt+Z',
          when: 'plugins',
          isUserDefined: false,
        },
      ],
      conflicts: [
        {
          key: 'Ctrl+Shift+X',
          commands: ['editor.format', 'ai.refactor'],
          whenContexts: ['workspace', 'workspace'],
        },
      ],
    });

    render(<SettingsModal />);

    expect(screen.getByText('Обнаружены конфликты горячих клавиш (1)')).toBeDefined();
    expect(screen.getByText('workspace')).toBeDefined();
    expect(screen.getByText('plugins')).toBeDefined();

    // Start capturing on first row
    const editButtons = screen.getAllByRole('button', { name: 'Изменить' });
    fireEvent.click(editButtons[0]);

    const captureInput = screen.getByLabelText('Запись комбинации для checkpoints.instantRollback');

    // Reserved OS combo Alt+F4 is blocked with warning
    fireEvent.keyDown(captureInput, { key: 'F4', altKey: true });
    expect(screen.getByText(/зарезервирована системой/i)).toBeDefined();
    expect(saveKbSpy).not.toHaveBeenCalled();

    // Pressing Escape cancels capture WITHOUT closing SettingsModal
    fireEvent.keyDown(captureInput, { key: 'Escape' });
    expect(closeSpy).not.toHaveBeenCalled();
    expect(screen.queryByLabelText('Запись комбинации для checkpoints.instantRollback')).toBeNull();

    // Capture valid combo Ctrl+Shift+K
    fireEvent.click(screen.getAllByRole('button', { name: 'Изменить' })[0]);
    const captureInput2 = screen.getByLabelText(
      'Запись комбинации для checkpoints.instantRollback',
    );
    fireEvent.keyDown(captureInput2, { key: 'k', ctrlKey: true, shiftKey: true });

    await waitFor(() => {
      expect(saveKbSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          commandId: 'checkpoints.instantRollback',
          key: 'Ctrl+Shift+K',
          isUserDefined: true,
        }),
      );
    });
  });

  it('shows RX 580 VRAM warning in AI & Hardware section when thresholds are exceeded', () => {
    const highVramConfig = structuredClone(DEFAULT_APP_CONFIG);
    highVramConfig.ai.gpuNglLayers = 48;
    resetStores({
      activeCategory: 'ai',
      effectiveSettings: highVramConfig,
    });

    render(<SettingsModal />);

    expect(screen.getByRole('alert').textContent).toContain('AMD RX 580 8GB');
  });

  it('closes modal when Escape key is pressed outside capture inputs', () => {
    const closeSpy = vi.fn();
    resetStores({ closeSettings: closeSpy });

    render(<SettingsModal />);

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(closeSpy).toHaveBeenCalledTimes(1);
  });

  it('saves modified JSON in SettingsJsonEditor mode', () => {
    const saveJsonSpy = vi.fn().mockResolvedValue(true);
    resetStores({
      rawJsonMode: true,
      userGlobal: { editor: { fontSize: 14 } },
      saveRawJson: saveJsonSpy,
    });

    render(<SettingsModal />);

    const editorArea = screen.getByTestId('mock-monaco-json');
    fireEvent.change(editorArea, { target: { value: '{"editor":{"fontSize":18}}' } });
    fireEvent.click(screen.getByRole('button', { name: /Сохранить JSON/i }));

    expect(saveJsonSpy).toHaveBeenCalledWith(
      '{"editor":{"fontSize":18}}',
      'C:\\Projects\\LocalGhost',
    );
  });
});
