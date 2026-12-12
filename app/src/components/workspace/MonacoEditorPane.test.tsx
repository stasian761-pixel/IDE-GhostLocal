import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_APP_CONFIG } from '../../core/ipc/settingsTypes';
import { useSettingsStore } from '../../stores/settingsStore';
import { useWorkspaceStore } from '../../stores/workspaceStore';
import { MonacoEditorPane } from './MonacoEditorPane';

let capturedEditorOptions: Record<string, unknown> | undefined;

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('@monaco-editor/react', () => ({
  default: ({ options }: { options?: Record<string, unknown> }) => {
    capturedEditorOptions = options;
    return <div data-testid="monaco-editor" />;
  },
  loader: {
    config: vi.fn(),
  },
}));

describe('MonacoEditorPane', () => {
  beforeEach(() => {
    capturedEditorOptions = undefined;
    useSettingsStore.setState({
      effectiveSettings: DEFAULT_APP_CONFIG,
      userGlobal: {},
      workspace: null,
    });
    useWorkspaceStore.setState({
      openTabs: [
        {
          id: 'tab-1',
          filePath: 'C:/TestWorkspace/README.md',
          fileName: 'README.md',
          content: '# Привет мир\nКириллица без жёлтой обводки',
          savedContent: '# Привет мир\nКириллица без жёлтой обводки',
          mtimeMs: 0,
          isDirty: false,
        },
      ],
      activeTabId: 'tab-1',
    });
  });

  it('disables unicodeHighlight homoglyph warnings and enables wordWrap by default', () => {
    render(<MonacoEditorPane />);

    expect(screen.getByTestId('monaco-editor')).toBeInTheDocument();
    expect(capturedEditorOptions).toBeDefined();
    expect(capturedEditorOptions?.unicodeHighlight).toEqual({
      ambiguousCharacters: false,
      invisibleCharacters: false,
      nonBasicASCII: false,
    });
    expect(capturedEditorOptions?.wordWrap).toBe('on');
  });

  it('respects explicit user editor.wordWrap=off setting', () => {
    useSettingsStore.setState({
      effectiveSettings: {
        ...DEFAULT_APP_CONFIG,
        editor: {
          ...DEFAULT_APP_CONFIG.editor,
          wordWrap: 'off',
        },
      },
      userGlobal: {
        editor: {
          wordWrap: 'off',
        },
      },
      workspace: null,
    });

    render(<MonacoEditorPane />);

    expect(capturedEditorOptions?.wordWrap).toBe('off');
  });
});
