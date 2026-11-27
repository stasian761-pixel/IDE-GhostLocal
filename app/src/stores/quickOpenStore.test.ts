import { invoke } from '@tauri-apps/api/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useQuickOpenStore } from './quickOpenStore';

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(),
}));

describe('quickOpenStore', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useQuickOpenStore.setState({
      isOpen: false,
      query: '',
      mode: 'files',
      selectedIndex: 0,
      fileResults: [],
      commandResults: [],
      symbolResults: [],
      checkpointResults: [],
      ragResults: [],
      isLoading: false,
      error: null,
    });
  });

  it('opens and closes overlay with prefix routing', () => {
    useQuickOpenStore.getState().open('>');
    expect(useQuickOpenStore.getState().isOpen).toBe(true);
    expect(useQuickOpenStore.getState().query).toBe('>');

    useQuickOpenStore.getState().close();
    expect(useQuickOpenStore.getState().isOpen).toBe(false);
    expect(useQuickOpenStore.getState().query).toBe('');
  });

  it('routes query to commands mode when starting with >', async () => {
    const mockCommands = [
      {
        id: 'editor.save',
        title: 'Файл: Сохранить',
        category: 'IDE',
        shortcut: 'Ctrl+S',
        description: null,
      },
    ];
    vi.mocked(invoke).mockResolvedValueOnce(mockCommands);

    await useQuickOpenStore.getState().setQuery('test_proj', '>сохранить');

    expect(useQuickOpenStore.getState().mode).toBe('commands');
    expect(useQuickOpenStore.getState().commandResults).toHaveLength(1);
    expect(useQuickOpenStore.getState().commandResults[0].id).toBe('editor.save');
  });

  it('routes query to symbols mode when starting with @', async () => {
    const mockSymbols = [
      {
        name: 'calculateMargin',
        kind: 'function',
        line_number: 42,
        detail: 'export function calculateMargin()',
      },
    ];
    vi.mocked(invoke).mockResolvedValueOnce(mockSymbols);

    await useQuickOpenStore
      .getState()
      .setQuery('test_proj', '@calc', 'function calculateMargin() {}', 'src/billing.ts');

    expect(useQuickOpenStore.getState().mode).toBe('symbols');
    expect(useQuickOpenStore.getState().symbolResults).toHaveLength(1);
    expect(useQuickOpenStore.getState().symbolResults[0].line_number).toBe(42);
  });

  it('routes query to checkpoints mode when starting with #', async () => {
    const mockCheckpoints = [
      {
        id: '#CHK-042',
        title: 'Refactor store',
        file_count: 3,
        is_pinned: true,
        trigger_type: 'manual',
        created_at: '2026-11-22T12:00:00Z',
      },
    ];
    vi.mocked(invoke).mockResolvedValueOnce(mockCheckpoints);

    await useQuickOpenStore.getState().setQuery('test_proj', '#CHK');

    expect(useQuickOpenStore.getState().mode).toBe('checkpoints');
    expect(useQuickOpenStore.getState().checkpointResults).toHaveLength(1);
  });
});
