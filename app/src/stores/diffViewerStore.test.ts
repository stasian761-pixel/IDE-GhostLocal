import { invoke } from '@tauri-apps/api/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { FileDiffCalculationResult } from '../core/ipc/types';
import { useDiffViewerStore } from './diffViewerStore';
import { useWorkspaceStore } from './workspaceStore';

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(),
}));

describe('diffViewerStore (TASK-014 / FEAT-SCR02-007)', () => {
  const mockCalculation: FileDiffCalculationResult = {
    filePath: 'src/main.rs',
    totalAdditions: 3,
    totalDeletions: 1,
    hunks: [
      {
        id: 'hunk-1',
        oldStart: 1,
        oldLinesCount: 5,
        newStart: 1,
        newLinesCount: 7,
        lines: [],
      },
      {
        id: 'hunk-2',
        oldStart: 10,
        oldLinesCount: 3,
        newStart: 12,
        newLinesCount: 3,
        lines: [],
      },
    ],
  };

  beforeEach(() => {
    vi.clearAllMocks();
    useDiffViewerStore.getState().reset();
    useWorkspaceStore.setState({
      projectPath: '/test/project',
      openTabs: [
        {
          id: 'tab-1',
          filePath: 'src/main.rs',
          fileName: 'main.rs',
          isDirty: false,
          mtimeMs: 1234,
          content: 'original line 1\noriginal line 2\n',
          savedContent: 'original line 1\noriginal line 2\n',
        },
      ],
      activeTabId: 'tab-1',
    });
  });

  it('initializes with default state', () => {
    const state = useDiffViewerStore.getState();
    expect(state.isOpen).toBe(false);
    expect(state.files).toHaveLength(0);
    expect(state.activeFileIndex).toBe(0);
    expect(state.renderSideBySide).toBe(true);
    expect(state.isLoading).toBe(false);
    expect(state.error).toBeNull();
  });

  it('openDiff computes hunks via Tauri IPC and initializes accepted hunks', async () => {
    vi.mocked(invoke).mockResolvedValueOnce(mockCalculation);

    await useDiffViewerStore.getState().openDiff([
      {
        filePath: 'src/main.rs',
        originalContent: 'old code',
        modifiedContent: 'new code',
      },
    ]);

    expect(invoke).toHaveBeenCalledWith('cmd_diff_compute_hunks', {
      oldContent: 'old code',
      newContent: 'new code',
      filePath: 'src/main.rs',
    });

    const state = useDiffViewerStore.getState();
    expect(state.isOpen).toBe(true);
    expect(state.files).toHaveLength(1);
    expect(state.files[0].fileName).toBe('main.rs');
    expect(state.files[0].calculation).toEqual(mockCalculation);
    expect(state.files[0].acceptedHunkIds).toEqual(['hunk-1', 'hunk-2']);
  });

  it('openDiff uses fallback if calculation fails', async () => {
    vi.mocked(invoke).mockRejectedValueOnce(new Error('Backend error'));

    await useDiffViewerStore.getState().openDiff([
      {
        filePath: 'src/utils.ts',
        originalContent: 'foo',
        modifiedContent: 'bar',
      },
    ]);

    const state = useDiffViewerStore.getState();
    expect(state.isOpen).toBe(true);
    expect(state.files).toHaveLength(1);
    expect(state.files[0].fileName).toBe('utils.ts');
    expect(state.files[0].acceptedHunkIds).toEqual(['hunk-1']);
  });

  it('closeDiff clears all files and resets session', async () => {
    vi.mocked(invoke).mockResolvedValueOnce(mockCalculation);
    await useDiffViewerStore.getState().openDiff([
      {
        filePath: 'src/main.rs',
        originalContent: 'old',
        modifiedContent: 'new',
      },
    ]);

    useDiffViewerStore.getState().closeDiff();

    const state = useDiffViewerStore.getState();
    expect(state.isOpen).toBe(false);
    expect(state.files).toHaveLength(0);
  });

  it('toggles hunk acceptance and supports selective cherry-picking', async () => {
    vi.mocked(invoke).mockResolvedValueOnce(mockCalculation);
    await useDiffViewerStore.getState().openDiff([
      {
        filePath: 'src/main.rs',
        originalContent: 'old',
        modifiedContent: 'new',
      },
    ]);

    // Initially both hunks accepted
    expect(useDiffViewerStore.getState().files[0].acceptedHunkIds).toEqual(['hunk-1', 'hunk-2']);

    // Toggle hunk-1 off
    useDiffViewerStore.getState().toggleHunk('hunk-1');
    expect(useDiffViewerStore.getState().files[0].acceptedHunkIds).toEqual(['hunk-2']);

    // Toggle hunk-1 back on
    useDiffViewerStore.getState().toggleHunk('hunk-1');
    expect(useDiffViewerStore.getState().files[0].acceptedHunkIds).toEqual(['hunk-2', 'hunk-1']);

    // Reject hunk-2
    useDiffViewerStore.getState().rejectHunk('hunk-2');
    expect(useDiffViewerStore.getState().files[0].acceptedHunkIds).toEqual(['hunk-1']);

    // Reject all hunks
    useDiffViewerStore.getState().rejectAllHunksForActiveFile();
    expect(useDiffViewerStore.getState().files[0].acceptedHunkIds).toEqual([]);

    // Accept all hunks
    useDiffViewerStore.getState().acceptAllHunksForActiveFile();
    expect(useDiffViewerStore.getState().files[0].acceptedHunkIds).toEqual(['hunk-1', 'hunk-2']);
  });

  it('toggleRenderSideBySide toggles side-by-side vs inline mode', () => {
    expect(useDiffViewerStore.getState().renderSideBySide).toBe(true);
    useDiffViewerStore.getState().toggleRenderSideBySide();
    expect(useDiffViewerStore.getState().renderSideBySide).toBe(false);
  });

  it('applyCurrentFile calls cmd_diff_apply_full when all hunks accepted', async () => {
    vi.mocked(invoke).mockResolvedValueOnce(mockCalculation); // for openDiff
    await useDiffViewerStore.getState().openDiff([
      {
        filePath: 'src/main.rs',
        originalContent: 'old',
        modifiedContent: 'new',
      },
    ]);

    vi.mocked(invoke).mockResolvedValueOnce({ id: 'cp-snap' }); // cmd_checkpoint_create
    vi.mocked(invoke).mockResolvedValueOnce(true); // for cmd_diff_apply_full

    const success = await useDiffViewerStore.getState().applyCurrentFile();
    expect(success).toBe(true);

    expect(invoke).toHaveBeenCalledWith('cmd_diff_apply_full', {
      payload: expect.objectContaining({
        filePath: 'src/main.rs',
        patchedContent: 'new',
      }),
    });

    // Verify workspace tab content was updated
    const tab = useWorkspaceStore.getState().openTabs.find((t) => t.filePath === 'src/main.rs');
    expect(tab?.content).toBe('new');

    // Should close diff since no more files remain
    expect(useDiffViewerStore.getState().isOpen).toBe(false);
  });

  it('applyCurrentFile calls cmd_diff_apply_selected_hunks when partially accepted', async () => {
    vi.mocked(invoke).mockResolvedValueOnce(mockCalculation);
    await useDiffViewerStore.getState().openDiff([
      {
        filePath: 'src/main.rs',
        originalContent: 'old',
        modifiedContent: 'new',
      },
    ]);

    // Reject hunk-2 so only hunk-1 is applied
    useDiffViewerStore.getState().rejectHunk('hunk-2');

    vi.mocked(invoke).mockResolvedValueOnce({ id: 'cp-snap' }); // cmd_checkpoint_create
    vi.mocked(invoke).mockResolvedValueOnce('merged partial content');

    const success = await useDiffViewerStore.getState().applyCurrentFile();
    expect(success).toBe(true);

    expect(invoke).toHaveBeenCalledWith('cmd_diff_apply_selected_hunks', {
      filePath: 'src/main.rs',
      originalContent: 'old',
      modifiedContent: 'new',
      acceptedHunkIds: ['hunk-1'],
    });

    const tab = useWorkspaceStore.getState().openTabs.find((t) => t.filePath === 'src/main.rs');
    expect(tab?.content).toBe('merged partial content');
  });

  it('applyAllFiles processes multiple files sequentially', async () => {
    const calc2: FileDiffCalculationResult = {
      filePath: 'src/lib.rs',
      totalAdditions: 1,
      totalDeletions: 0,
      hunks: [
        { id: 'hunk-1', oldStart: 1, oldLinesCount: 1, newStart: 1, newLinesCount: 2, lines: [] },
      ],
    };

    vi.mocked(invoke).mockResolvedValueOnce(mockCalculation);
    vi.mocked(invoke).mockResolvedValueOnce(calc2);

    await useDiffViewerStore.getState().openDiff([
      { filePath: 'src/main.rs', originalContent: 'old 1', modifiedContent: 'new 1' },
      { filePath: 'src/lib.rs', originalContent: 'old 2', modifiedContent: 'new 2' },
    ]);

    expect(useDiffViewerStore.getState().files).toHaveLength(2);

    vi.mocked(invoke).mockResolvedValue(true);
    const success = await useDiffViewerStore.getState().applyAllFiles();
    expect(success).toBe(true);
    expect(useDiffViewerStore.getState().isOpen).toBe(false);
  });

  it('handles apply failure cleanly', async () => {
    vi.mocked(invoke).mockResolvedValueOnce(mockCalculation);
    await useDiffViewerStore
      .getState()
      .openDiff([{ filePath: 'src/main.rs', originalContent: 'old', modifiedContent: 'new' }]);

    vi.mocked(invoke).mockResolvedValueOnce({ id: 'cp-snap' }); // cmd_checkpoint_create
    vi.mocked(invoke).mockRejectedValueOnce(new Error('Permission denied on disk'));

    const success = await useDiffViewerStore.getState().applyCurrentFile();
    expect(success).toBe(false);
    expect(useDiffViewerStore.getState().error).toBe('Permission denied on disk');
    expect(useDiffViewerStore.getState().isOpen).toBe(true);
  });

  it('increments sessionVersion when openDiff is called repeatedly for the same file', async () => {
    vi.mocked(invoke).mockResolvedValueOnce(mockCalculation);
    await useDiffViewerStore
      .getState()
      .openDiff([{ filePath: 'src/main.rs', originalContent: 'v1', modifiedContent: 'v2' }]);
    const firstVersion = useDiffViewerStore.getState().sessionVersion;

    vi.mocked(invoke).mockResolvedValueOnce(mockCalculation);
    await useDiffViewerStore
      .getState()
      .openDiff([{ filePath: 'src/main.rs', originalContent: 'v1', modifiedContent: 'v3' }]);

    expect(useDiffViewerStore.getState().sessionVersion).toBe(firstVersion + 1);
    expect(useDiffViewerStore.getState().files[0].modifiedContent).toBe('v3');
  });
});
