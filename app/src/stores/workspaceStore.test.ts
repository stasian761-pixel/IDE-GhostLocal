import { invoke } from '@tauri-apps/api/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { FileReadResult, FileTreeNode } from '../core/ipc/types';
import { useAppStore } from './appStore';
import { useGitStore } from './gitStore';
import { useWorkspaceStore } from './workspaceStore';

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(),
}));

const mockTree: FileTreeNode = {
  id: 'd:C:/repo',
  name: 'repo',
  path: 'C:/repo',
  isDir: true,
  children: [
    {
      id: 'd:C:/repo/src',
      name: 'src',
      path: 'C:/repo/src',
      isDir: true,
      children: [
        {
          id: 'f:C:/repo/src/main.ts',
          name: 'main.ts',
          path: 'C:/repo/src/main.ts',
          isDir: false,
          sizeBytes: 128,
        },
      ],
    },
    {
      id: 'f:C:/repo/package.json',
      name: 'package.json',
      path: 'C:/repo/package.json',
      isDir: false,
      sizeBytes: 256,
    },
  ],
};

const mockReadResult: FileReadResult = {
  content: 'console.log("hello");\n',
  lineEnding: 'LF',
  encoding: 'utf-8',
  isReadonly: false,
  mtimeMs: 1700000000000,
};

describe('workspaceStore (TASK-012 / FEAT-SCR02-005)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useWorkspaceStore.setState({
      projectPath: 'C:/repo',
      fileTree: null,
      openTabs: [],
      activeTabId: null,
      isLoadingTree: false,
      sidebarCollapsed: false,
      error: null,
    });
  });

  it('initializes with default state', () => {
    const state = useWorkspaceStore.getState();
    expect(state.projectPath).toBe('C:/repo');
    expect(state.openTabs).toEqual([]);
    expect(state.activeTabId).toBeNull();
    expect(state.sidebarCollapsed).toBe(false);
  });

  it('loadDirectoryTree fetches tree and sets state', async () => {
    vi.mocked(invoke).mockResolvedValue(mockTree);

    await useWorkspaceStore.getState().loadDirectoryTree();

    const state = useWorkspaceStore.getState();
    expect(state.fileTree).toEqual(mockTree);
    expect(state.isLoadingTree).toBe(false);
    expect(invoke).toHaveBeenCalledWith('cmd_fs_get_directory_tree', {
      rootPath: 'C:/repo',
      maxDepth: 6,
    });
  });

  it('openFile loads content, creates tab, and handles duplicates', async () => {
    vi.mocked(invoke).mockResolvedValue(mockReadResult);

    await useWorkspaceStore.getState().openFile('C:/repo/src/main.ts', 'main.ts');

    let state = useWorkspaceStore.getState();
    expect(state.openTabs).toHaveLength(1);
    expect(state.openTabs[0].fileName).toBe('main.ts');
    expect(state.openTabs[0].content).toBe('console.log("hello");\n');
    expect(state.openTabs[0].isDirty).toBe(false);
    expect(state.activeTabId).toBe('C:/repo/src/main.ts');

    // Calling openFile on already opened tab just switches activeTabId without duplicate
    await useWorkspaceStore.getState().openFile('C:/repo/src/main.ts');
    state = useWorkspaceStore.getState();
    expect(state.openTabs).toHaveLength(1);
  });

  it('openFile automatically resolves relative file paths against projectPath', async () => {
    vi.mocked(invoke).mockResolvedValue(mockReadResult);
    useWorkspaceStore.setState({ projectPath: 'C:/my-project' });

    await useWorkspaceStore.getState().openFile('config.py');

    expect(invoke).toHaveBeenCalledWith('cmd_fs_read_file', {
      filePath: 'C:/my-project/config.py',
    });
    const state = useWorkspaceStore.getState();
    expect(state.openTabs).toHaveLength(1);
    expect(state.openTabs[0].filePath).toBe('C:/my-project/config.py');
    expect(state.openTabs[0].fileName).toBe('config.py');
  });

  it('openFile enforces maximum tabs LRU limit (20 tabs)', async () => {
    vi.mocked(invoke).mockResolvedValue(mockReadResult);

    // Prepopulate 20 clean tabs
    const initialTabs = Array.from({ length: 20 }, (_, i) => ({
      id: `C:/repo/file_${i}.ts`,
      filePath: `C:/repo/file_${i}.ts`,
      fileName: `file_${i}.ts`,
      isDirty: false,
      mtimeMs: 1000 + i,
      content: `code ${i}`,
      savedContent: `code ${i}`,
    }));
    useWorkspaceStore.setState({ openTabs: initialTabs });

    // Open 21st file
    await useWorkspaceStore.getState().openFile('C:/repo/file_21.ts');
    const state = useWorkspaceStore.getState();
    expect(state.openTabs).toHaveLength(20);
    expect(state.openTabs.some((t) => t.id === 'C:/repo/file_21.ts')).toBe(true);
    // First clean tab file_0.ts must be evicted
    expect(state.openTabs.some((t) => t.id === 'C:/repo/file_0.ts')).toBe(false);
  });

  it('updateTabContent marks tab dirty when content differs from saved', () => {
    useWorkspaceStore.setState({
      openTabs: [
        {
          id: 'tab-1',
          filePath: 'C:/repo/test.ts',
          fileName: 'test.ts',
          isDirty: false,
          mtimeMs: 100,
          content: 'orig',
          savedContent: 'orig',
        },
      ],
      activeTabId: 'tab-1',
    });

    useWorkspaceStore.getState().updateTabContent('tab-1', 'modified');
    expect(useWorkspaceStore.getState().openTabs[0].isDirty).toBe(true);
    expect(useWorkspaceStore.getState().openTabs[0].content).toBe('modified');

    // Reverting to original marks it clean
    useWorkspaceStore.getState().updateTabContent('tab-1', 'orig');
    expect(useWorkspaceStore.getState().openTabs[0].isDirty).toBe(false);
  });

  it('saveActiveFile calls atomic write and updates saved content and mtime', async () => {
    const updatedMtime = 1700000050000;
    vi.mocked(invoke).mockResolvedValue(updatedMtime);

    useWorkspaceStore.setState({
      openTabs: [
        {
          id: 'tab-1',
          filePath: 'C:/repo/test.ts',
          fileName: 'test.ts',
          isDirty: true,
          mtimeMs: 1700000000000,
          content: 'new content',
          savedContent: 'old content',
        },
      ],
      activeTabId: 'tab-1',
    });

    const success = await useWorkspaceStore.getState().saveActiveFile();
    expect(success).toBe(true);
    expect(invoke).toHaveBeenCalledWith('cmd_fs_write_file_atomic', {
      payload: {
        filePath: 'C:/repo/test.ts',
        content: 'new content',
        expectedMtimeMs: 1700000000000,
      },
    });

    const tab = useWorkspaceStore.getState().openTabs[0];
    expect(tab.isDirty).toBe(false);
    expect(tab.savedContent).toBe('new content');
    expect(tab.mtimeMs).toBe(updatedMtime);
  });

  it('saveActiveFile refreshes gitStore repository status for current project', async () => {
    const loadRepoStatusSpy = vi.fn().mockResolvedValue(null);
    useGitStore.setState({ loadRepoStatus: loadRepoStatusSpy });
    vi.mocked(invoke).mockResolvedValueOnce(1700000099000);

    useWorkspaceStore.setState({
      projectPath: 'C:/repo',
      openTabs: [
        {
          id: 'tab-git-sync',
          filePath: 'C:/repo/config.py',
          fileName: 'config.py',
          isDirty: true,
          mtimeMs: 1700000000000,
          content: 'line1\nline2\n',
          savedContent: 'line1\n',
        },
      ],
      activeTabId: 'tab-git-sync',
    });

    const ok = await useWorkspaceStore.getState().saveActiveFile();
    expect(ok).toBe(true);
    expect(loadRepoStatusSpy).toHaveBeenCalledWith('C:/repo');
  });

  it('closeTab removes tab and selects neighboring tab', () => {
    useWorkspaceStore.setState({
      openTabs: [
        {
          id: '1',
          filePath: '/1',
          fileName: '1',
          isDirty: false,
          mtimeMs: 0,
          content: '',
          savedContent: '',
        },
        {
          id: '2',
          filePath: '/2',
          fileName: '2',
          isDirty: false,
          mtimeMs: 0,
          content: '',
          savedContent: '',
        },
        {
          id: '3',
          filePath: '/3',
          fileName: '3',
          isDirty: false,
          mtimeMs: 0,
          content: '',
          savedContent: '',
        },
      ],
      activeTabId: '2',
    });

    useWorkspaceStore.getState().closeTab('2');
    const state = useWorkspaceStore.getState();
    expect(state.openTabs).toHaveLength(2);
    // Neighbors tab 3 becomes active
    expect(state.activeTabId).toBe('3');

    // Close others
    useWorkspaceStore.getState().closeOtherTabs('3');
    expect(useWorkspaceStore.getState().openTabs).toHaveLength(1);
    expect(useWorkspaceStore.getState().openTabs[0].id).toBe('3');

    // Test markTabDirty and closeSavedTabs
    useWorkspaceStore.setState({
      openTabs: [
        {
          id: '1',
          filePath: '/1',
          fileName: '1',
          isDirty: false,
          mtimeMs: 0,
          content: '',
          savedContent: '',
        },
        {
          id: '2',
          filePath: '/2',
          fileName: '2',
          isDirty: false,
          mtimeMs: 0,
          content: '',
          savedContent: '',
        },
      ],
      activeTabId: '1',
    });
    useWorkspaceStore.getState().markTabDirty('2', true);
    expect(useWorkspaceStore.getState().openTabs.find((t) => t.id === '2')?.isDirty).toBe(true);

    useWorkspaceStore.getState().closeSavedTabs();
    expect(useWorkspaceStore.getState().openTabs).toHaveLength(1);
    expect(useWorkspaceStore.getState().openTabs[0].id).toBe('2');
    expect(useWorkspaceStore.getState().activeTabId).toBe('2');
  });

  it('createFile, renamePath, deletePath and toggleSidebar', async () => {
    vi.mocked(invoke).mockResolvedValue(true);

    const created = await useWorkspaceStore.getState().createFile('C:/repo', 'new.ts', false);
    expect(created).toBe(true);

    const renamed = await useWorkspaceStore
      .getState()
      .renamePath('C:/repo/old.ts', 'C:/repo/new.ts');
    expect(renamed).toBe(true);

    const deleted = await useWorkspaceStore.getState().deletePath('C:/repo/new.ts');
    expect(deleted).toBe(true);

    useWorkspaceStore.getState().toggleSidebar();
    expect(useWorkspaceStore.getState().sidebarCollapsed).toBe(true);
  });

  it('discardDirtyTabs resets content of dirty tabs to savedContent', () => {
    useWorkspaceStore.setState({
      openTabs: [
        {
          id: 'C:/repo/file.ts',
          filePath: 'C:/repo/file.ts',
          fileName: 'file.ts',
          isDirty: true,
          mtimeMs: 100,
          content: 'modified content',
          savedContent: 'original content',
        },
      ],
    });

    useWorkspaceStore.getState().discardDirtyTabs();

    const tab = useWorkspaceStore.getState().openTabs[0];
    expect(tab.content).toBe('original content');
    expect(tab.isDirty).toBe(false);
  });

  it('reloadOpenTabs reads latest file content from disk', async () => {
    useWorkspaceStore.setState({
      openTabs: [
        {
          id: 'C:/repo/file.ts',
          filePath: 'C:/repo/file.ts',
          fileName: 'file.ts',
          isDirty: true,
          mtimeMs: 100,
          content: 'old local content',
          savedContent: 'old local content',
        },
      ],
    });

    vi.mocked(invoke).mockResolvedValueOnce({
      content: 'restored disk content',
      lineEnding: 'LF',
      encoding: 'utf-8',
      isReadonly: false,
      mtimeMs: 200,
    });

    await useWorkspaceStore.getState().reloadOpenTabs();

    expect(invoke).toHaveBeenCalledWith('cmd_fs_read_file', {
      filePath: 'C:/repo/file.ts',
    });
    const tab = useWorkspaceStore.getState().openTabs[0];
    expect(tab.content).toBe('restored disk content');
    expect(tab.savedContent).toBe('restored disk content');
    expect(tab.isDirty).toBe(false);
    expect(tab.mtimeMs).toBe(200);
  });

  it('createFile creates file, reloads tree, auto-opens in editor, and refreshes git status', async () => {
    const loadRepoStatusSpy = vi.fn().mockResolvedValue(null);
    useGitStore.setState({ loadRepoStatus: loadRepoStatusSpy });
    vi.mocked(invoke).mockImplementation(async (cmd) => {
      if (cmd === 'cmd_fs_create_file') return undefined;
      if (cmd === 'cmd_fs_get_directory_tree') return mockTree;
      if (cmd === 'cmd_fs_read_file') {
        return {
          content: '',
          lineEnding: 'LF',
          encoding: 'utf-8',
          isReadonly: false,
          mtimeMs: 1700000001000,
        };
      }
      return undefined;
    });

    const ok = await useWorkspaceStore.getState().createFile('C:/repo', 'hello.py', false);
    expect(ok).toBe(true);
    expect(invoke).toHaveBeenCalledWith('cmd_fs_create_file', {
      filePath: 'C:/repo/hello.py',
      isDir: false,
    });
    expect(invoke).toHaveBeenCalledWith('cmd_fs_get_directory_tree', {
      rootPath: 'C:/repo',
      maxDepth: 6,
    });
    expect(
      useWorkspaceStore.getState().openTabs.some((t) => t.filePath === 'C:/repo/hello.py'),
    ).toBe(true);
    expect(loadRepoStatusSpy).toHaveBeenCalledWith('C:/repo');
  });

  it('createFile sets clear error and returns false when parentPath and project are both empty', async () => {
    useWorkspaceStore.setState({ projectPath: null });
    useAppStore.setState({ activeProjectPath: null });

    const ok = await useWorkspaceStore.getState().createFile('', 'orphan.ts', false);
    expect(ok).toBe(false);
    expect(useWorkspaceStore.getState().error).toBe('Откройте папку проекта перед созданием файла');
    expect(invoke).not.toHaveBeenCalled();
  });

  it('createFile blocks path traversal names like ../../evil.txt without calling invoke', async () => {
    const ok = await useWorkspaceStore.getState().createFile('C:/repo', '../../evil.txt', false);
    expect(ok).toBe(false);
    expect(useWorkspaceStore.getState().error).toBe(
      'Недопустимое имя файла или папки: выход за пределы проекта запрещён',
    );
    expect(invoke).not.toHaveBeenCalled();
  });

  it('saveActiveFile auto-recovers on ERR_STALE_FILE_CONFLICT when disk content matches savedContent', async () => {
    useGitStore.setState({ loadRepoStatus: vi.fn().mockResolvedValue(null) });
    useWorkspaceStore.setState({
      projectPath: 'C:/repo',
      openTabs: [
        {
          id: 'tab-stale-auto',
          filePath: 'C:/repo/gitit.md',
          fileName: 'gitit.md',
          isDirty: true,
          mtimeMs: 1000,
          content: 'updated line\n',
          savedContent: 'initial line\n',
        },
      ],
      activeTabId: 'tab-stale-auto',
      staleConflictTabId: null,
    });

    vi.mocked(invoke)
      .mockRejectedValueOnce(
        new Error('ERR_STALE_FILE_CONFLICT: Файл был изменен другой программой на диске'),
      )
      .mockResolvedValueOnce({
        content: 'initial line\n',
        lineEnding: 'LF',
        encoding: 'utf-8',
        isReadonly: false,
        mtimeMs: 2000,
      })
      .mockResolvedValueOnce(3000);

    const ok = await useWorkspaceStore.getState().saveActiveFile();
    expect(ok).toBe(true);
    expect(invoke).toHaveBeenLastCalledWith('cmd_fs_write_file_atomic', {
      payload: {
        filePath: 'C:/repo/gitit.md',
        content: 'updated line\n',
        expectedMtimeMs: undefined,
      },
    });
    expect(useWorkspaceStore.getState().openTabs[0].isDirty).toBe(false);
    expect(useWorkspaceStore.getState().openTabs[0].mtimeMs).toBe(3000);
    expect(useWorkspaceStore.getState().error).toBeNull();
    expect(useWorkspaceStore.getState().staleConflictTabId).toBeNull();
  });

  it('saveActiveFile sets staleConflictTabId on real disk divergence and allows force overwrite', async () => {
    useGitStore.setState({ loadRepoStatus: vi.fn().mockResolvedValue(null) });
    useWorkspaceStore.setState({
      projectPath: 'C:/repo',
      openTabs: [
        {
          id: 'tab-stale-real',
          filePath: 'C:/repo/gitit.md',
          fileName: 'gitit.md',
          isDirty: true,
          mtimeMs: 1000,
          content: 'my local edits\n',
          savedContent: 'initial line\n',
        },
      ],
      activeTabId: 'tab-stale-real',
      staleConflictTabId: null,
    });

    vi.mocked(invoke)
      .mockRejectedValueOnce(
        new Error('ERR_STALE_FILE_CONFLICT: Файл был изменен другой программой на диске'),
      )
      .mockResolvedValueOnce({
        content: 'external program edits\n',
        lineEnding: 'LF',
        encoding: 'utf-8',
        isReadonly: false,
        mtimeMs: 2500,
      });

    const firstAttempt = await useWorkspaceStore.getState().saveActiveFile();
    expect(firstAttempt).toBe(false);
    expect(useWorkspaceStore.getState().staleConflictTabId).toBe('tab-stale-real');
    expect(useWorkspaceStore.getState().error).toContain('Перезаписать');

    vi.mocked(invoke).mockResolvedValueOnce(4000);
    const forced = await useWorkspaceStore.getState().saveActiveFile(true);
    expect(forced).toBe(true);
    expect(invoke).toHaveBeenLastCalledWith('cmd_fs_write_file_atomic', {
      payload: {
        filePath: 'C:/repo/gitit.md',
        content: 'my local edits\n',
        expectedMtimeMs: undefined,
      },
    });
    expect(useWorkspaceStore.getState().staleConflictTabId).toBeNull();
    expect(useWorkspaceStore.getState().error).toBeNull();
    expect(useWorkspaceStore.getState().openTabs[0].isDirty).toBe(false);
  });
});
