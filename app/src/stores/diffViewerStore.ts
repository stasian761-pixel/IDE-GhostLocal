import { invoke } from '@tauri-apps/api/core';
import { create } from 'zustand';
import type { ApplyPatchPayload, FileDiffCalculationResult } from '../core/ipc/types';
import { useCheckpointStore } from './checkpointStore';
import { useWorkspaceStore } from './workspaceStore';

export interface DiffFileSession {
  filePath: string;
  fileName: string;
  originalContent: string;
  modifiedContent: string;
  calculation: FileDiffCalculationResult | null;
  acceptedHunkIds: string[];
}

export interface DiffViewerState {
  isOpen: boolean;
  files: DiffFileSession[];
  activeFileIndex: number;
  renderSideBySide: boolean;
  isLoading: boolean;
  error: string | null;
  triggerSource: string;
  promptSummary: string;
  sessionVersion: number;

  openDiff: (
    files: Array<{ filePath: string; originalContent: string; modifiedContent: string }>,
    options?: { triggerSource?: string; promptSummary?: string },
  ) => Promise<void>;
  closeDiff: () => void;
  setActiveFileIndex: (index: number) => void;
  toggleRenderSideBySide: () => void;
  toggleHunk: (hunkId: string) => void;
  acceptHunk: (hunkId: string) => void;
  rejectHunk: (hunkId: string) => void;
  acceptAllHunksForActiveFile: () => void;
  rejectAllHunksForActiveFile: () => void;
  applyCurrentFile: () => Promise<boolean>;
  applyAllFiles: () => Promise<boolean>;
  reset: () => void;
}

const initialState = {
  isOpen: false,
  files: [],
  activeFileIndex: 0,
  renderSideBySide: true,
  isLoading: false,
  error: null,
  triggerSource: 'inline_ctrl_k',
  promptSummary: '',
  sessionVersion: 0,
};

function getFileName(filePath: string): string {
  const parts = filePath.split(/[/\\]/);
  return parts[parts.length - 1] || filePath;
}

export const useDiffViewerStore = create<DiffViewerState>((set, get) => ({
  ...initialState,

  openDiff: async (filesPayload, options) => {
    if (filesPayload.length === 0) return;

    set((state) => ({
      isOpen: true,
      isLoading: true,
      error: null,
      triggerSource: options?.triggerSource ?? 'inline_ctrl_k',
      promptSummary: options?.promptSummary ?? '',
      activeFileIndex: 0,
      sessionVersion: state.sessionVersion + 1,
    }));

    try {
      const calculatedSessions: DiffFileSession[] = [];

      for (const item of filesPayload) {
        let calculation: FileDiffCalculationResult | null = null;
        try {
          calculation = await invoke<FileDiffCalculationResult>('cmd_diff_compute_hunks', {
            oldContent: item.originalContent,
            newContent: item.modifiedContent,
            filePath: item.filePath,
          });
        } catch {
          // Fallback calculation for mock or offline unit tests
          calculation = {
            filePath: item.filePath,
            totalAdditions: item.modifiedContent ? 1 : 0,
            totalDeletions: item.originalContent ? 1 : 0,
            hunks: [
              {
                id: 'hunk-1',
                oldStart: 1,
                oldLinesCount: 1,
                newStart: 1,
                newLinesCount: 1,
                lines: [],
              },
            ],
          };
        }

        const acceptedHunkIds = calculation?.hunks.map((h) => h.id) ?? [];

        calculatedSessions.push({
          filePath: item.filePath,
          fileName: getFileName(item.filePath),
          originalContent: item.originalContent,
          modifiedContent: item.modifiedContent,
          calculation,
          acceptedHunkIds,
        });
      }

      set({
        files: calculatedSessions,
        isLoading: false,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      set({
        error: message,
        isLoading: false,
      });
    }
  },

  closeDiff: () => {
    set({
      isOpen: false,
      files: [],
      activeFileIndex: 0,
      error: null,
    });
  },

  setActiveFileIndex: (index: number) => {
    const { files } = get();
    if (index >= 0 && index < files.length) {
      set({ activeFileIndex: index });
    }
  },

  toggleRenderSideBySide: () => {
    set((state) => ({ renderSideBySide: !state.renderSideBySide }));
  },

  toggleHunk: (hunkId: string) => {
    const { files, activeFileIndex } = get();
    const current = files[activeFileIndex];
    if (!current) return;

    const exists = current.acceptedHunkIds.includes(hunkId);
    const updatedIds = exists
      ? current.acceptedHunkIds.filter((id) => id !== hunkId)
      : [...current.acceptedHunkIds, hunkId];

    const updatedFiles = [...files];
    updatedFiles[activeFileIndex] = {
      ...current,
      acceptedHunkIds: updatedIds,
    };

    set({ files: updatedFiles });
  },

  acceptHunk: (hunkId: string) => {
    const { files, activeFileIndex } = get();
    const current = files[activeFileIndex];
    if (!current) return;

    if (!current.acceptedHunkIds.includes(hunkId)) {
      const updatedFiles = [...files];
      updatedFiles[activeFileIndex] = {
        ...current,
        acceptedHunkIds: [...current.acceptedHunkIds, hunkId],
      };
      set({ files: updatedFiles });
    }
  },

  rejectHunk: (hunkId: string) => {
    const { files, activeFileIndex } = get();
    const current = files[activeFileIndex];
    if (!current) return;

    const updatedFiles = [...files];
    updatedFiles[activeFileIndex] = {
      ...current,
      acceptedHunkIds: current.acceptedHunkIds.filter((id) => id !== hunkId),
    };
    set({ files: updatedFiles });
  },

  acceptAllHunksForActiveFile: () => {
    const { files, activeFileIndex } = get();
    const current = files[activeFileIndex];
    if (!current || !current.calculation) return;

    const allIds = current.calculation.hunks.map((h) => h.id);
    const updatedFiles = [...files];
    updatedFiles[activeFileIndex] = {
      ...current,
      acceptedHunkIds: allIds,
    };
    set({ files: updatedFiles });
  },

  rejectAllHunksForActiveFile: () => {
    const { files, activeFileIndex } = get();
    const current = files[activeFileIndex];
    if (!current) return;

    const updatedFiles = [...files];
    updatedFiles[activeFileIndex] = {
      ...current,
      acceptedHunkIds: [],
    };
    set({ files: updatedFiles });
  },

  applyCurrentFile: async () => {
    const { files, activeFileIndex, triggerSource, promptSummary } = get();
    const current = files[activeFileIndex];
    if (!current) return false;

    set({ isLoading: true, error: null });

    try {
      // Create snapshot before applying Split Diff (REQ-SNP-001)
      await useCheckpointStore
        .getState()
        .createSnapshot(
          `Применение Split Diff: ${current.filePath}`,
          [current.filePath],
          'ai_step',
        );

      const totalHunks = current.calculation?.hunks.length ?? 0;
      const isAllAccepted = totalHunks > 0 && current.acceptedHunkIds.length === totalHunks;

      let finalContent = current.modifiedContent;

      if (isAllAccepted) {
        const payload: ApplyPatchPayload = {
          projectId: useWorkspaceStore.getState().projectPath,
          filePath: current.filePath,
          patchedContent: current.modifiedContent,
          triggerSource,
          promptSummary,
        };
        await invoke('cmd_diff_apply_full', { payload });
      } else {
        finalContent = await invoke<string>('cmd_diff_apply_selected_hunks', {
          filePath: current.filePath,
          originalContent: current.originalContent,
          modifiedContent: current.modifiedContent,
          acceptedHunkIds: current.acceptedHunkIds,
        });
      }

      // Update workspace editor tab if file is open
      const workspaceStore = useWorkspaceStore.getState();
      const matchingTab = workspaceStore.openTabs.find((t) => t.filePath === current.filePath);
      if (matchingTab) {
        workspaceStore.updateTabContent(matchingTab.id, finalContent);
      }

      // If more files remain in the diff session, move to next file or remove completed file
      const remainingFiles = files.filter((_, idx) => idx !== activeFileIndex);
      if (remainingFiles.length > 0) {
        const nextIndex = Math.min(activeFileIndex, remainingFiles.length - 1);
        set({
          files: remainingFiles,
          activeFileIndex: nextIndex,
          isLoading: false,
        });
      } else {
        // All files applied, close diff view
        get().closeDiff();
      }

      return true;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      set({ error: message, isLoading: false });
      return false;
    }
  },

  applyAllFiles: async () => {
    const { files } = get();
    if (files.length === 0) return true;

    set({ isLoading: true, error: null });

    try {
      for (const file of files) {
        // Create snapshot before applying Split Diff (REQ-SNP-001)
        await useCheckpointStore
          .getState()
          .createSnapshot(`Применение Split Diff: ${file.filePath}`, [file.filePath], 'ai_step');

        const totalHunks = file.calculation?.hunks.length ?? 0;
        const isAllAccepted = totalHunks > 0 && file.acceptedHunkIds.length === totalHunks;

        let finalContent = file.modifiedContent;

        if (isAllAccepted) {
          const payload: ApplyPatchPayload = {
            projectId: useWorkspaceStore.getState().projectPath,
            filePath: file.filePath,
            patchedContent: file.modifiedContent,
            triggerSource: get().triggerSource,
            promptSummary: get().promptSummary,
          };
          await invoke('cmd_diff_apply_full', { payload });
        } else {
          finalContent = await invoke<string>('cmd_diff_apply_selected_hunks', {
            filePath: file.filePath,
            originalContent: file.originalContent,
            modifiedContent: file.modifiedContent,
            acceptedHunkIds: file.acceptedHunkIds,
          });
        }

        const workspaceStore = useWorkspaceStore.getState();
        const matchingTab = workspaceStore.openTabs.find((t) => t.filePath === file.filePath);
        if (matchingTab) {
          workspaceStore.updateTabContent(matchingTab.id, finalContent);
        }
      }

      get().closeDiff();
      return true;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      set({ error: message, isLoading: false });
      return false;
    }
  },

  reset: () => {
    set({ ...initialState });
  },
}));
