import {
  type AppearanceSettings,
  DEFAULT_APP_CONFIG,
  type EditorSettings,
  type ThemeId,
} from '@/core/ipc/settingsTypes';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  LOCALGHOST_DARK_MONACO_THEME,
  LOCALGHOST_GRAPHITE_MONACO_THEME,
  MONACO_THEME_MAP,
  applyMonacoTheme,
  buildCustomMonacoTheme,
} from './monacoThemePresets';
import {
  THEME_PRESETS,
  applyAppearanceHotReload,
  applyEditorOptionsHotReload,
  calculateContrastRatio,
  deriveCustomThemeVariables,
  generateRandomHarmoniousTheme,
  normalizeHexColor,
  parseHexToRgb,
  resolveThemeVariables,
  sanitizeWallpaperUrl,
} from './themeEngine';

interface MockMonacoGlobal {
  editor: {
    defineTheme: ReturnType<typeof vi.fn>;
    setTheme: ReturnType<typeof vi.fn>;
    getEditors: ReturnType<typeof vi.fn>;
  };
}

describe('themeEngine (TASK-034.2)', () => {
  let mockMonaco: MockMonacoGlobal;

  beforeEach(() => {
    document.documentElement.removeAttribute('data-theme');
    document.documentElement.removeAttribute('data-wallpaper');
    document.documentElement.removeAttribute('data-compact-mode');
    document.documentElement.style.cssText = '';

    mockMonaco = {
      editor: {
        defineTheme: vi.fn(),
        setTheme: vi.fn(),
        getEditors: vi.fn(() => []),
      },
    };
    (window as unknown as { monaco?: MockMonacoGlobal }).monaco = mockMonaco;
  });

  afterEach(() => {
    Reflect.deleteProperty(window as unknown as Record<string, unknown>, 'monaco');
    vi.restoreAllMocks();
  });

  it('defines all 4 static presets with exact design-system tokens and forbids #000000 in dark presets', () => {
    expect(THEME_PRESETS['dark-default']['--background']).toBe('#0E141C');
    expect(THEME_PRESETS['dark-default']['--card']).toBe('#151D25');
    expect(THEME_PRESETS['dark-default']['--foreground']).toBe('#E1E9EF');
    expect(THEME_PRESETS['dark-default']['--primary']).toBe('#5BF0B8');

    expect(THEME_PRESETS['deep-graphite']['--background']).toBe('#070A0F');
    expect(THEME_PRESETS['deep-graphite']['--card']).toBe('#0F141C');
    expect(THEME_PRESETS['deep-graphite']['--foreground']).toBe('#DCE5EE');
    expect(THEME_PRESETS['deep-graphite']['--primary']).toBe('#5BF0B8');

    expect(THEME_PRESETS['light-paper']['--background']).toBe('#F9FAFB');
    expect(THEME_PRESETS['light-paper']['--card']).toBe('#FFFFFF');
    expect(THEME_PRESETS['light-paper']['--foreground']).toBe('#18202A');
    expect(THEME_PRESETS['light-paper']['--primary']).toBe('#0F9D75');

    expect(THEME_PRESETS['beige-gold-warm']['--background']).toBe('#F5F1E6');
    expect(THEME_PRESETS['beige-gold-warm']['--card']).toBe('#FDFBF7');
    expect(THEME_PRESETS['beige-gold-warm']['--muted']).toBe('#EDE8D9');
    expect(THEME_PRESETS['beige-gold-warm']['--foreground']).toBe('#2C2A24');
    expect(THEME_PRESETS['beige-gold-warm']['--primary']).toBe('#B8964C');

    // Invariant (Rule 05): no pure #000000 in preset dark themes or Monaco dark themes
    const darkValues = [
      ...Object.values(THEME_PRESETS['dark-default']),
      ...Object.values(THEME_PRESETS['deep-graphite']),
      ...Object.values(LOCALGHOST_DARK_MONACO_THEME.colors),
      ...Object.values(LOCALGHOST_GRAPHITE_MONACO_THEME.colors),
    ];
    for (const val of darkValues) {
      expect(val.toLowerCase()).not.toBe('#000000');
      expect(val.toLowerCase()).not.toBe('#000');
    }
  });

  it('calculates WCAG 2.1 contrast ratio accurately and all presets meet >= 4.5:1 text contrast', () => {
    expect(calculateContrastRatio('#000000', '#FFFFFF')).toBeCloseTo(21, 1);
    expect(calculateContrastRatio('#123456', '#123456')).toBeCloseTo(1, 2);
    expect(parseHexToRgb('#FFF')).toEqual({ r: 255, g: 255, b: 255 });
    expect(parseHexToRgb('invalid')).toBeNull();

    for (const preset of Object.values(THEME_PRESETS)) {
      const ratio = calculateContrastRatio(preset['--background'], preset['--foreground']);
      expect(ratio).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('generateRandomHarmoniousTheme always produces valid HEX colors with >= 4.5:1 contrast', () => {
    const hexPattern = /^#[0-9A-F]{6}$/;
    for (let i = 0; i < 40; i += 1) {
      const palette = generateRandomHarmoniousTheme();
      expect(palette.backgroundHex).toMatch(hexPattern);
      expect(palette.textHex).toMatch(hexPattern);
      expect(palette.primaryButtonHex).toMatch(hexPattern);

      const contrast = calculateContrastRatio(palette.backgroundHex, palette.textHex);
      expect(contrast).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('derives custom theme surfaces for both dark and light custom palettes', () => {
    const darkDerived = deriveCustomThemeVariables({
      backgroundHex: '#101820',
      textHex: '#EDF2F7',
      primaryButtonHex: '#38BDF8',
    });
    expect(darkDerived['--background']).toBe('#101820');
    expect(darkDerived['--foreground']).toBe('#EDF2F7');
    expect(darkDerived['--primary']).toBe('#38BDF8');
    expect(darkDerived['--card']).not.toBe('#101820');
    expect(darkDerived['--muted']).not.toBe('#101820');

    const lightDerived = deriveCustomThemeVariables({
      backgroundHex: '#F4F1EA',
      textHex: '#201E1A',
      primaryButtonHex: '#1D4ED8',
    });
    expect(lightDerived['--background']).toBe('#F4F1EA');
    expect(lightDerived['--primary-foreground']).toBe('#F8FAFC');

    const fallbackCustom = resolveThemeVariables('custom', null);
    expect(fallbackCustom['--background']).toBe('#0E141C');
  });

  it('applyAppearanceHotReload applies all 5 themes, scale, and wallpaper CSS vars without reloading', () => {
    const reloadSpy = vi.fn();
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { ...window.location, reload: reloadSpy },
    });

    const themeIds: ThemeId[] = [
      'dark-default',
      'deep-graphite',
      'light-paper',
      'beige-gold-warm',
      'custom',
    ];

    for (const themeId of themeIds) {
      const appearance: AppearanceSettings = {
        ...DEFAULT_APP_CONFIG.appearance,
        themeId,
        uiScale: 1.2,
        compactMode: themeId === 'deep-graphite',
        customColors:
          themeId === 'custom'
            ? { backgroundHex: '#1A1625', textHex: '#F3EFFA', primaryButtonHex: '#D97706' }
            : null,
        wallpaper: {
          enabled: themeId === 'custom',
          customImagePath: themeId === 'custom' ? 'file:///C:/wallpapers/nebula.png' : null,
          dimmingOpacity: 0.35,
          blurRadiusPx: 8,
        },
      };

      applyAppearanceHotReload(appearance);

      const root = document.documentElement;
      expect(root.getAttribute('data-theme')).toBe(themeId);
      expect(root.style.getPropertyValue('--ui-scale')).toBe('1.2');
      expect(root.style.fontSize).toBe('120%');
      expect(mockMonaco.editor.setTheme).toHaveBeenLastCalledWith(MONACO_THEME_MAP[themeId]);

      if (themeId === 'custom') {
        expect(root.getAttribute('data-wallpaper')).toBe('enabled');
        expect(root.style.getPropertyValue('--wallpaper-url')).toBe(
          'url("file:///C:/wallpapers/nebula.png")',
        );
        expect(root.style.getPropertyValue('--wallpaper-dimming')).toBe('0.35');
        expect(root.style.getPropertyValue('--wallpaper-blur')).toBe('8px');
        expect(mockMonaco.editor.defineTheme).toHaveBeenCalledWith(
          'localghost-custom',
          expect.objectContaining({ base: 'vs-dark' }),
        );
      } else {
        expect(root.getAttribute('data-wallpaper')).toBe('disabled');
        expect(root.style.getPropertyValue('--wallpaper-url')).toBe('none');
      }
    }

    expect(reloadSpy).not.toHaveBeenCalled();
  });

  it('clamps out-of-range uiScale and wallpaper dimming/blur values safely', () => {
    const appearance: AppearanceSettings = {
      ...DEFAULT_APP_CONFIG.appearance,
      uiScale: 5.0,
      wallpaper: {
        enabled: true,
        customImagePath: 'C:/bg.jpg',
        dimmingOpacity: 0.99,
        blurRadiusPx: 100,
      },
    };

    applyAppearanceHotReload(appearance);
    const root = document.documentElement;
    expect(root.style.getPropertyValue('--ui-scale')).toBe('1.5');
    expect(root.style.getPropertyValue('--wallpaper-dimming')).toBe('0.5');
    expect(root.style.getPropertyValue('--wallpaper-blur')).toBe('20px');
  });

  it('applyEditorOptionsHotReload updates all open Monaco editor instances reactively', () => {
    const updateOptionsA = vi.fn();
    const updateOptionsB = vi.fn();
    mockMonaco.editor.getEditors.mockReturnValue([
      { updateOptions: updateOptionsA },
      { updateOptions: updateOptionsB },
    ]);

    const editorConfig: EditorSettings = {
      fontSize: 16,
      fontFamily: 'Fira Code, monospace',
      fontLigatures: false,
      lineHeight: 1.6,
      tabSize: 4,
      wordWrap: 'on',
      minimapEnabled: false,
      cursorBlinking: 'phase',
    };

    applyEditorOptionsHotReload(editorConfig);

    const expectedOptions = {
      fontSize: 16,
      fontFamily: 'Fira Code, monospace',
      fontLigatures: false,
      lineHeight: 26,
      tabSize: 4,
      wordWrap: 'on',
      minimap: { enabled: false },
      cursorBlinking: 'phase',
    };

    expect(updateOptionsA).toHaveBeenCalledWith(expectedOptions);
    expect(updateOptionsB).toHaveBeenCalledWith(expectedOptions);
  });

  it('applyEditorOptionsHotReload is a safe no-op when window.monaco is unavailable', () => {
    Reflect.deleteProperty(window as unknown as Record<string, unknown>, 'monaco');
    expect(() => applyEditorOptionsHotReload(DEFAULT_APP_CONFIG.editor)).not.toThrow();
  });

  it('sanitizeWallpaperUrl blocks external URLs, scripts, CSS injection, control chars, and path traversal', () => {
    const blockedCases = [
      'https://evil.com/x.png',
      'http://evil.com/tracker.jpg',
      'javascript:alert(1)',
      'vbscript:msgbox(1)',
      'data:text/html,<script>alert(1)</script>',
      'foo") ; background: url(https://evil.com/x.png)',
      '../../x.png',
      'C:\\wallpapers\\..\\..\\secret.png',
      'C:/wallpapers/bg.png\n',
      '//evil.com/share/bg.png',
      '',
    ];

    for (const raw of blockedCases) {
      expect(sanitizeWallpaperUrl(raw)).toBeNull();
    }

    applyAppearanceHotReload({
      ...DEFAULT_APP_CONFIG.appearance,
      wallpaper: {
        enabled: true,
        customImagePath: 'https://evil.com/x.png',
        dimmingOpacity: 0.25,
        blurRadiusPx: 6,
      },
    });
    expect(document.documentElement.getAttribute('data-wallpaper')).toBe('disabled');
    expect(document.documentElement.style.getPropertyValue('--wallpaper-url')).toBe('none');
  });

  it('sanitizeWallpaperUrl allows safe local sources and normalizes Windows paths with escaping', () => {
    expect(sanitizeWallpaperUrl('C:\\wallpapers\\bg.png')).toBe('C:/wallpapers/bg.png');
    expect(sanitizeWallpaperUrl('C:\\wallpapers\\my (1).png')).toBe('C:/wallpapers/my \\(1\\).png');
    expect(sanitizeWallpaperUrl('/home/user/bg.webp')).toBe('/home/user/bg.webp');
    expect(sanitizeWallpaperUrl('file:///C:/wallpapers/bg.png')).toBe(
      'file:///C:/wallpapers/bg.png',
    );
    expect(sanitizeWallpaperUrl('asset://localhost/bg.png')).toBe('asset://localhost/bg.png');
    expect(sanitizeWallpaperUrl('https://asset.localhost/bg.png')).toBe(
      'https://asset.localhost/bg.png',
    );
    expect(sanitizeWallpaperUrl('http://asset.localhost/bg.png')).toBe(
      'http://asset.localhost/bg.png',
    );
    expect(sanitizeWallpaperUrl('tauri://localhost/bg.png')).toBe('tauri://localhost/bg.png');
    expect(sanitizeWallpaperUrl('blob:null/1234-5678')).toBe('blob:null/1234-5678');
    expect(sanitizeWallpaperUrl('data:image/png;base64,iVBORw0KGgo=')).toBe(
      'data:image/png;base64,iVBORw0KGgo=',
    );

    applyAppearanceHotReload({
      ...DEFAULT_APP_CONFIG.appearance,
      wallpaper: {
        enabled: true,
        customImagePath: 'C:\\wallpapers\\bg.png',
        dimmingOpacity: 0.2,
        blurRadiusPx: 4,
      },
    });
    expect(document.documentElement.getAttribute('data-wallpaper')).toBe('enabled');
    expect(document.documentElement.style.getPropertyValue('--wallpaper-url')).toBe(
      'url("C:/wallpapers/bg.png")',
    );
  });

  it('normalizeHexColor sanitizes invalid HEX injections, expands 3-char HEX, and Monaco falls back safely', () => {
    expect(normalizeHexColor('#fff', '#0E141C')).toBe('#FFFFFF');
    expect(normalizeHexColor('abc', '#0E141C')).toBe('#AABBCC');
    expect(normalizeHexColor('url(https://evil.com)', '#0E141C')).toBe('#0E141C');
    expect(normalizeHexColor('invalid', '#5BF0B8')).toBe('#5BF0B8');

    const safeVars = deriveCustomThemeVariables({
      backgroundHex: 'url(https://evil.com)',
      textHex: 'invalid',
      primaryButtonHex: '#0f0',
    });
    expect(safeVars['--background']).toBe('#0E141C');
    expect(safeVars['--foreground']).toBe('#E1E9EF');
    expect(safeVars['--primary']).toBe('#00FF00');

    const lightMonaco = buildCustomMonacoTheme({
      backgroundHex: '#FFF',
      textHex: '#111',
      primaryButtonHex: 'url(https://evil.com)',
    });
    expect(lightMonaco.base).toBe('vs');
    expect(lightMonaco.colors['editor.background']).toBe('#FFFFFF');
    expect(lightMonaco.colors['editor.foreground']).toBe('#111111');
    expect(lightMonaco.colors['editorCursor.foreground']).toBe('#5BF0B8');

    applyMonacoTheme('unknown-theme' as ThemeId, null);
    expect(mockMonaco.editor.setTheme).toHaveBeenLastCalledWith('localghost-dark');
  });
});
