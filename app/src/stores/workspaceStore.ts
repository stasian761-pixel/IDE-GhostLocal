import { invoke } from '@tauri-apps/api/core';
import { create } from 'zustand';
import type { EditorTab, FileReadResult, FileTreeNode, FileWritePayload } from '../core/ipc/types';
import { useAppStore } from './appStore';
import { useDiffViewerStore } from './diffViewerStore';
import { useGitStore } from './gitStore';

export interface WorkspaceState {
  projectPath: string | null;
  fileTree: FileTreeNode | null;
  openTabs: EditorTab[];
  activeTabId: string | null;
  isLoadingTree: boolean;
  sidebarCollapsed: boolean;
  error: string | null;
  staleConflictTabId: string | null;

  setProjectPath: (path: string | null) => void;
  loadDirectoryTree: (rootPath?: string) => Promise<void>;
  openFile: (filePath: string, fileName?: string) => Promise<void>;
  closeTab: (tabId: string) => void;
  closeOtherTabs: (tabId: string) => void;
  closeSavedTabs: () => void;
  setActiveTab: (tabId: string) => void;
  markTabDirty: (tabId: string, isDirty: boolean) => void;
  updateTabContent: (tabId: string, content: string) => void;
  saveActiveFile: (force?: boolean) => Promise<boolean>;
  reloadOpenTabs: () => Promise<void>;
  discardDirtyTabs: () => void;
  createFile: (parentPath: string, name: string, isDir?: boolean) => Promise<boolean>;
  deletePath: (targetPath: string) => Promise<boolean>;
  renamePath: (oldPath: string, newPath: string) => Promise<boolean>;
  toggleSidebar: () => void;
  openSideQuestion: (initialQuote?: string) => void;
  resetError: () => void;
}

const MAX_OPEN_TABS = 20;
let isSavingActiveFile = false;

async function writeTabWithStaleRecovery(
  tab: EditorTab,
  force: boolean,
): Promise<{ ok: true; newMtime: number } | { ok: false; isConflict: boolean; message: string }> {
  const payload: FileWritePayload = {
    filePath: tab.filePath,
    content: tab.content,
    expectedMtimeMs: force ? undefined : tab.mtimeMs,
  };
  try {
    const newMtime = await invoke<number>('cmd_fs_write_file_atomic', { payload });
    return { ok: true, newMtime };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (force || !message.includes('ERR_STALE_FILE_CONFLICT')) {
      return { ok: false, isConflict: false, message };
    }
    try {
      const disk = await invoke<FileReadResult>('cmd_fs_read_file', { filePath: tab.filePath });
      if (disk?.content === tab.savedContent) {
        const forcedMtime = await invoke<number>('cmd_fs_write_file_atomic', {
          payload: { filePath: tab.filePath, content: tab.content, expectedMtimeMs: undefined },
        });
        return { ok: true, newMtime: forcedMtime };
      }
    } catch {
      // Fall through to conflict state when disk read fails
    }
    return { ok: false, isConflict: true, message };
  }
}

export const useWorkspaceStore = create<WorkspaceState>((set, get) => ({
  projectPath: null,
  fileTree: null,
  openTabs: [],
  activeTabId: null,
  isLoadingTree: false,
  sidebarCollapsed: false,
  error: null,
  staleConflictTabId: null,

  setProjectPath: (path: string | null) => {
    set({ projectPath: path });
    if (path) {
      void get().loadDirectoryTree(path);
    } else {
      set({ fileTree: null });
    }
  },

  loadDirectoryTree: async (rootPath?: string) => {
    const target = rootPath || get().projectPath;
    if (!target) return;

    set({ isLoadingTree: true, error: null });
    try {
      const tree = await invoke<FileTreeNode>('cmd_fs_get_directory_tree', {
        rootPath: target,
        maxDepth: 6,
      });
      set({ fileTree: tree, isLoadingTree: false });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      set({
        isLoadingTree: false,
        error: `Ошибка загрузки дерева файлов: ${message}`,
      });
    }
  },

  openFile: async (filePath: string, fileName?: string) => {
    const { openTabs, projectPath } = get();

    // Resolve relative path against projectPath if provided
    let fullPath = filePath;
    const isAbsolute = filePath.startsWith('/') || /^[a-zA-Z]:[/\\]/.test(filePath);
    if (!isAbsolute && projectPath) {
      const cleanProject = projectPath.replace(/[/\\]+$/, '');
      const cleanRelative = filePath.replace(/^[/\\]+/, '');
      const sep = cleanProject.includes('\\') ? '\\' : '/';
      fullPath = `${cleanProject}${sep}${cleanRelative}`;
    }

    const existing = openTabs.find((t) => t.filePath === fullPath || t.filePath === filePath);
    if (existing) {
      set({ activeTabId: existing.id, error: null });
      return;
    }

    try {
      const res = await invoke<FileReadResult>('cmd_fs_read_file', { filePath: fullPath });
      const name = fileName || fullPath.split(/[\\/]/).pop() || 'untitled';

      const newTab: EditorTab = {
        id: fullPath,
        filePath: fullPath,
        fileName: name,
        isDirty: false,
        mtimeMs: res.mtimeMs,
        content: res.content,
        savedContent: res.content,
      };

      const updatedTabs = [...openTabs];
      // LRU eviction if maximum limit exceeded: remove first non-dirty tab
      if (updatedTabs.length >= MAX_OPEN_TABS) {
        const cleanIdx = updatedTabs.findIndex((t) => !t.isDirty);
        if (cleanIdx !== -1) {
          updatedTabs.splice(cleanIdx, 1);
        }
      }

      updatedTabs.push(newTab);
      set({
        openTabs: updatedTabs,
        activeTabId: newTab.id,
        error: null,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      set({ error: `Не удалось открыть файл: ${message}` });
    }
  },

  closeTab: (tabId: string) => {
    const { openTabs, activeTabId } = get();
    const tabIdx = openTabs.findIndex((t) => t.id === tabId);
    if (tabIdx === -1) return;

    const updated = openTabs.filter((t) => t.id !== tabId);
    let nextActive = activeTabId;

    if (activeTabId === tabId) {
      if (updated.length === 0) {
        nextActive = null;
      } else if (tabIdx < updated.length) {
        nextActive = updated[tabIdx].id;
      } else {
        nextActive = updated[updated.length - 1].id;
      }
    }

    set((state) => ({
      openTabs: updated,
      activeTabId: nextActive,
      staleConflictTabId: state.staleConflictTabId === tabId ? null : state.staleConflictTabId,
    }));
  },

  closeOtherTabs: (tabId: string) => {
    const { openTabs } = get();
    const target = openTabs.find((t) => t.id === tabId);
    if (!target) return;
    set({ openTabs: [target], activeTabId: target.id });
  },

  closeSavedTabs: () => {
    const { openTabs, activeTabId } = get();
    const dirtyTabs = openTabs.filter((t) => t.isDirty);
    let nextActive = activeTabId;
    if (activeTabId && !dirtyTabs.some((t) => t.id === activeTabId)) {
      nextActive = dirtyTabs.length > 0 ? dirtyTabs[0].id : null;
    }
    set({ openTabs: dirtyTabs, activeTabId: nextActive });
  },

  setActiveTab: (tabId: string) => {
    set({ activeTabId: tabId });
  },

  markTabDirty: (tabId: string, isDirty: boolean) => {
    set((state) => ({
      openTabs: state.openTabs.map((t) => (t.id === tabId ? { ...t, isDirty } : t)),
    }));
  },

  updateTabContent: (tabId: string, content: string) => {
    set((state) => ({
      openTabs: state.openTabs.map((t) =>
        t.id === tabId
          ? {
              ...t,
              content,
              isDirty: content !== t.savedContent,
            }
          : t,
      ),
    }));
  },

  saveActiveFile: async (force = false) => {
    const { openTabs, activeTabId } = get();
    const tab = openTabs.find((t) => t.id === activeTabId);
    if (!tab) return false;

    if (!tab.isDirty && !force) return true;
    if (isSavingActiveFile) return true;

    isSavingActiveFile = true;
    try {
      const result = await writeTabWithStaleRecovery(tab, force);
      if (result.ok) {
        set((state) => ({
          openTabs: state.openTabs.map((t) =>
            t.id === tab.id
              ? { ...t, savedContent: t.content, isDirty: false, mtimeMs: result.newMtime }
              : t,
          ),
          error: null,
          staleConflictTabId: null,
        }));
        const currentProject = get().projectPath;
        if (currentProject) {
          try {
            void useGitStore.getState().loadRepoStatus(currentProject);
          } catch {
            // Git refresh is best-effort and must not fail file save
          }
        }
        return true;
      }
      if (result.isConflict) {
        set({
          staleConflictTabId: tab.id,
          error:
            'Файл был изменён на диске. Нажмите «Перезаписать» для принудительного сохранения или «С диска» для обновления.',
        });
        return false;
      }
      set({ staleConflictTabId: null, error: `Сбой атомарного сохранения: ${result.message}` });
      return false;
    } finally {
      isSavingActiveFile = false;
    }
  },

  reloadOpenTabs: async () => {
    const { openTabs } = get();
    if (openTabs.length === 0) return;

    try {
      const updatedTabs = await Promise.all(
        openTabs.map(async (tab) => {
          try {
            const res = await invoke<FileReadResult>('cmd_fs_read_file', {
              filePath: tab.filePath,
            });
            return {
              ...tab,
              content: res.content,
              savedContent: res.content,
              isDirty: false,
              mtimeMs: res.mtimeMs,
            };
          } catch {
            return tab;
          }
        }),
      );
      set({ openTabs: updatedTabs, staleConflictTabId: null });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      set({ error: `Сбой перезагрузки вкладок: ${message}` });
    }
  },

  discardDirtyTabs: () => {
    set((state) => ({
      openTabs: state.openTabs.map((tab) => ({
        ...tab,
        content: tab.savedContent,
        isDirty: false,
      })),
    }));
  },

  createFile: async (parentPath: string, name: string, isDir = false) => {
    const effectiveParent =
      parentPath.trim() || get().projectPath || useAppStore.getState().activeProjectPath || '';
    if (!effectiveParent) {
      set({ error: 'Откройте папку проекта перед созданием файла' });
      return false;
    }

    const separator = effectiveParent.includes('\\') ? '\\' : '/';
    const cleanParent = effectiveParent.replace(/[\\/]+$/, '');
    const normalizedName = name
      .trim()
      .replace(/^[/\\]+/, '')
      .replace(/\//g, separator);
    if (!normalizedName) {
      set({ error: 'Укажите имя файла или папки' });
      return false;
    }
    const segments = normalizedName.split(/[\\/]/).filter(Boolean);
    if (
      segments.length === 0 ||
      segments.some((seg) => seg === '..' || seg === '.' || seg.includes(':'))
    ) {
      set({ error: 'Недопустимое имя файла или папки: выход за пределы проекта запрещён' });
      return false;
    }

    const fullPath = `${cleanParent}${separator}${normalizedName}`;
    try {
      await invoke('cmd_fs_create_file', { filePath: fullPath, isDir });
      set({ error: null });
      await get().loadDirectoryTree(get().projectPath || effectiveParent);
      if (!isDir) {
        const fileName = fullPath.split(/[\\/]/).pop() || normalizedName;
        await get().openFile(fullPath, fileName);
      }
      const root = get().projectPath || useAppStore.getState().activeProjectPath;
      if (root) {
        try {
          void useGitStore.getState().loadRepoStatus(root);
        } catch {
          // Git refresh is best-effort and must not fail file creation
        }
      }
      return true;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      set({ error: `Ошибка создания: ${message}` });
      return false;
    }
  },

  deletePath: async (targetPath: string) => {
    try {
      await invoke('cmd_fs_delete_path', { path: targetPath, toTrash: false });
      // Close tab if open
      get().closeTab(targetPath);
      await get().loadDirectoryTree();
      return true;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      set({ error: `Ошибка удаления: ${message}` });
      return false;
    }
  },

  renamePath: async (oldPath: string, newPath: string) => {
    try {
      await invoke('cmd_fs_rename_path', { oldPath, newPath });
      const newName = newPath.split(/[\\/]/).pop() || 'renamed';
      set((state) => ({
        openTabs: state.openTabs.map((t) =>
          t.filePath === oldPath ? { ...t, id: newPath, filePath: newPath, fileName: newName } : t,
        ),
        activeTabId: state.activeTabId === oldPath ? newPath : state.activeTabId,
      }));
      await get().loadDirectoryTree();
      return true;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      set({ error: `Ошибка переименования: ${message}` });
      return false;
    }
  },

  toggleSidebar: () => {
    set((state) => ({ sidebarCollapsed: !state.sidebarCollapsed }));
  },

  openSideQuestion: (initialQuote?: string) => {
    try {
      useDiffViewerStore.getState().closeDiff();
    } catch {
      // ignore
    }
    const { openTabs } = get();
    const id = `side-question-${Date.now()}`;
    const newTab: EditorTab = {
      id,
      filePath: 'side-question',
      fileName: 'New Side Question',
      isDirty: false,
      mtimeMs: Date.now(),
      content: '',
      savedContent: '',
      tabType: 'side-question',
      initialQuote,
    };
    set({
      openTabs: [...openTabs, newTab],
      activeTabId: id,
      error: null,
    });
  },

  resetError: () => {
    set({ error: null, staleConflictTabId: null });
  },
}));
