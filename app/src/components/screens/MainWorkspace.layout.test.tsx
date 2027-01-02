import '@testing-library/jest-dom/vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useAppStore } from '../../stores/appStore';
import { useChatStore } from '../../stores/chatStore';
import { useDebuggerStore } from '../../stores/debuggerStore';
import { useDiffViewerStore } from '../../stores/diffViewerStore';
import { useGitStore } from '../../stores/gitStore';
import { useTerminalStore } from '../../stores/terminalStore';
import { useWorkspaceStore } from '../../stores/workspaceStore';
import { MainWorkspace } from './MainWorkspace';

type TauriEventCallback = (event: { payload: unknown }) => void | Promise<void>;

const mockInvoke = vi.fn();
const listeners = new Map<string, TauriEventCallback>();
const mockListen = vi.fn((eventName: string, cb: TauriEventCallback) => {
  listeners.set(eventName, cb);
  return Promise.resolve(() => {
    listeners.delete(eventName);
  });
});

vi.mock('@tauri-apps/api/core', () => ({
  invoke: (...args: unknown[]) => mockInvoke(...args),
}));

vi.mock('@tauri-apps/api/event', () => ({
  listen: (eventName: string, cb: TauriEventCallback) => mockListen(eventName, cb),
}));

vi.mock('@monaco-editor/react', () => ({
  default: ({ value }: { value?: string }) => (
    <div data-testid="monaco-editor">
      <textarea data-testid="monaco-textarea" readOnly value={value ?? ''} />
    </div>
  ),
  loader: {
    config: vi.fn(),
  },
}));

vi.mock('@xterm/xterm', () => ({
  Terminal: vi.fn().mockImplementation(() => ({
    open: vi.fn(),
    loadAddon: vi.fn(),
    dispose: vi.fn(),
    clear: vi.fn(),
    write: vi.fn(),
    focus: vi.fn(),
    onData: vi.fn().mockReturnValue({ dispose: vi.fn() }),
    cols: 80,
    rows: 24,
  })),
}));

vi.mock('@xterm/addon-fit', () => ({
  FitAddon: vi.fn().mockImplementation(() => ({ fit: vi.fn() })),
}));

vi.mock('@xterm/addon-canvas', () => ({
  CanvasAddon: vi.fn().mockImplementation(() => ({})),
}));

describe('MainWorkspace Antigravity layout, resizers, Overview collapse, and Markdown preview', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    listeners.clear();
    window.localStorage.clear();

    mockInvoke.mockImplementation((cmd: string) => {
      if (cmd.startsWith('cmd_dap_')) {
        return Promise.resolve([]);
      }
      if (cmd === 'cmd_fs_read_file') {
        return Promise.resolve({
          content: '# Заголовок документа\n\nТекст **жирный** и `код`.',
          lineEnding: 'LF',
          encoding: 'utf-8',
          isReadonly: false,
          mtimeMs: 1234567,
        });
      }
      return Promise.resolve(undefined);
    });

    useAppStore.setState({
      activeProjectId: 'C:/TestWorkspace',
      activeProjectPath: 'C:/TestWorkspace',
      activeProjectName: 'TestWorkspace',
      currentScreen: 'workspace',
    });

    useDebuggerStore.setState({
      launchConfigs: [],
      breakpoints: [],
      watchExpressions: [],
    });

    useGitStore.setState({
      currentBranch: 'main',
    });

    useDiffViewerStore.setState({
      isOpen: false,
    });

    useTerminalStore.setState({
      isOpen: false,
      sessions: [],
      activeSessionId: null,
    });

    useChatStore.setState({
      messages: [],
      pipelineStatus: 'idle',
      sessions: [
        {
          id: 'sess-1',
          title: 'Тестовый диалог',
          projectPath: 'C:/TestWorkspace',
          projectName: 'TestWorkspace',
          messages: [],
          isPinned: false,
          createdAt: Date.now(),
          updatedAt: Date.now(),
        },
      ],
      currentSessionId: 'sess-1',
    });

    useWorkspaceStore.setState({
      projectPath: 'C:/TestWorkspace',
      fileTree: {
        id: 'd:C:/TestWorkspace',
        name: 'TestWorkspace',
        path: 'C:/TestWorkspace',
        isDir: true,
        children: [],
      },
      openTabs: [],
      activeTabId: null,
      isLoadingTree: false,
      sidebarCollapsed: false,
      error: null,
    });
  });

  it('resizes left sidebar via drag handle, persists width, and resets on double click', () => {
    render(<MainWorkspace />);

    const sidebar = screen.getByRole('complementary', { name: 'Навигация и чаты Antigravity' });
    const handle = screen.getByTestId('left-sidebar-resize-handle');

    expect(sidebar).toHaveStyle({ width: '240px' });
    expect(handle).toHaveAttribute('role', 'separator');
    expect(handle).toHaveAttribute('aria-label', 'Изменить ширину левой боковой панели');
    expect(handle).toHaveAttribute('aria-valuenow', '240');

    fireEvent.mouseDown(handle, { clientX: 240 });
    fireEvent.mouseMove(window, { clientX: 320 });
    fireEvent.mouseUp(window);

    expect(sidebar).toHaveStyle({ width: '320px' });
    expect(window.localStorage.getItem('localghost.ui.leftSidebarWidth')).toBe('320');

    fireEvent.doubleClick(handle);
    expect(sidebar).toHaveStyle({ width: '240px' });
    expect(window.localStorage.getItem('localghost.ui.leftSidebarWidth')).toBe('240');
  });

  it('allows resizing chat column when aux drawer is closed and collapsing/restoring Overview panel', () => {
    render(<MainWorkspace />);

    const chatContainer = screen.getByTestId('chat-column-container');
    const chatHandle = screen.getByTestId('chat-width-resize-handle');
    const initialMaxChat = Math.max(480, window.innerWidth - 224);

    expect(chatContainer).not.toHaveClass('max-w-3xl');
    expect(chatHandle).toHaveAttribute('role', 'separator');
    expect(chatHandle).toHaveAttribute('aria-label', 'Изменить ширину области чата');
    expect(chatHandle).toHaveAttribute('aria-valuenow', String(initialMaxChat));
    expect(chatHandle).toHaveAttribute('aria-valuemax', String(initialMaxChat));

    // Drag chat handle left by 160px from clamped initial width (800 -> 640 in jsdom 1024px)
    fireEvent.mouseDown(chatHandle, { clientX: 800, button: 0 });
    fireEvent.mouseMove(window, { clientX: 640 });
    fireEvent.mouseUp(window);

    expect(chatHandle).toHaveAttribute('aria-valuenow', String(initialMaxChat - 160));
    expect(chatContainer).toHaveStyle({ maxWidth: `${initialMaxChat - 160}px` });

    // Collapse Overview panel using button inside AgenticAuxPane
    expect(screen.getByTestId('agentic-aux-pane-slot')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('collapse-aux-overview-btn'));

    expect(screen.queryByTestId('agentic-aux-pane-slot')).not.toBeInTheDocument();
    expect(window.localStorage.getItem('localghost.ui.overviewCollapsed')).toBe('true');

    // Double click chat handle expands chat to full available width (window.innerWidth - 24)
    fireEvent.doubleClick(chatHandle);
    expect(chatHandle).toHaveAttribute(
      'aria-valuenow',
      String(Math.max(480, window.innerWidth - 24)),
    );

    // Restore Overview panel using top bar toggle button
    const toggleOverviewBtn = screen.getByTestId('toggle-overview-btn');
    expect(toggleOverviewBtn).toHaveAttribute('aria-label', 'Показать панель Обзор');
    fireEvent.click(toggleOverviewBtn);

    expect(screen.getByTestId('agentic-aux-pane-slot')).toBeInTheDocument();
    expect(window.localStorage.getItem('localghost.ui.overviewCollapsed')).toBe('false');
  });

  it('removes max-w-3xl constraint in split mode and resets aux drawer to 50% on double click', () => {
    render(<MainWorkspace />);

    fireEvent.click(screen.getByRole('button', { name: 'Файлы / Код' }));

    const chatContainer = screen.getByTestId('chat-column-container');
    expect(chatContainer).toHaveClass('flex-1', 'min-w-[320px]', 'w-full');
    expect(chatContainer).not.toHaveClass('max-w-3xl');
    expect(screen.queryByTestId('chat-width-resize-handle')).not.toBeInTheDocument();

    const auxHandle = screen.getByTestId('aux-drawer-resize-handle');
    const auxPanel = screen.getByTestId('aux-drawer-panel');
    expect(auxPanel).toHaveStyle({ width: '560px' });
    expect(auxHandle).toHaveAttribute(
      'aria-valuemax',
      String(Math.max(320, Math.floor(window.innerWidth * 0.8))),
    );

    // Double click resets aux drawer width to 50% of container (window.innerWidth in jsdom is 1024 -> 512px)
    fireEvent.doubleClick(auxHandle);
    expect(auxPanel).toHaveStyle({
      width: `${Math.max(320, Math.floor(window.innerWidth * 0.5))}px`,
    });

    // Top bar toggle button closes open aux drawer
    fireEvent.click(screen.getByTestId('toggle-overview-btn'));
    expect(screen.queryByTestId('aux-drawer-panel')).not.toBeInTheDocument();
  });

  it('renders Markdown Preview by default for .md tabs and switches between Preview and Source', () => {
    useWorkspaceStore.setState({
      openTabs: [
        {
          id: 'C:/TestWorkspace/README.md',
          filePath: 'C:/TestWorkspace/README.md',
          fileName: 'README.md',
          isDirty: false,
          mtimeMs: Date.now(),
          content: '# Привет, LocalGhost\n\nПроверка **предпросмотра**.',
          savedContent: '# Привет, LocalGhost\n\nПроверка **предпросмотра**.',
        },
      ],
      activeTabId: 'C:/TestWorkspace/README.md',
    });

    render(<MainWorkspace />);

    fireEvent.click(screen.getByRole('button', { name: 'Файлы / Код' }));

    const previewBtn = screen.getByTestId('md-mode-preview-btn');
    const sourceBtn = screen.getByTestId('md-mode-source-btn');

    expect(previewBtn).toHaveAttribute('aria-pressed', 'true');
    expect(sourceBtn).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByTestId('markdown-preview-container')).toBeInTheDocument();
    expect(screen.getByText('Привет, LocalGhost')).toBeInTheDocument();
    expect(screen.queryByTestId('monaco-editor')).not.toBeInTheDocument();

    // Switch to Source code -> MonacoEditorPane is rendered
    fireEvent.click(sourceBtn);
    expect(sourceBtn).toHaveAttribute('aria-pressed', 'true');
    expect(previewBtn).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByTestId('monaco-editor')).toBeInTheDocument();
    expect(screen.queryByTestId('markdown-preview-container')).not.toBeInTheDocument();

    // Switch back to Preview
    fireEvent.click(previewBtn);
    expect(screen.getByTestId('markdown-preview-container')).toBeInTheDocument();
  });

  it('does not render Markdown mode toolbar for non-Markdown files (index.ts) and shows MonacoEditorPane', () => {
    useWorkspaceStore.setState({
      openTabs: [
        {
          id: 'C:/TestWorkspace/index.ts',
          filePath: 'C:/TestWorkspace/index.ts',
          fileName: 'index.ts',
          isDirty: false,
          mtimeMs: Date.now(),
          content: 'export const answer = 42;',
          savedContent: 'export const answer = 42;',
        },
      ],
      activeTabId: 'C:/TestWorkspace/index.ts',
    });

    render(<MainWorkspace />);

    fireEvent.click(screen.getByRole('button', { name: 'Файлы / Код' }));

    expect(screen.queryByTestId('markdown-view-mode-bar')).not.toBeInTheDocument();
    expect(screen.queryByTestId('markdown-preview-container')).not.toBeInTheDocument();
    expect(screen.getByTestId('monaco-editor')).toBeInTheDocument();
  });

  it('auto-opens Files drawer with Markdown preview when workspace:files-changed opens a new file', async () => {
    render(<MainWorkspace />);

    expect(screen.queryByTestId('aux-drawer-panel')).not.toBeInTheDocument();

    const filesChangedHandler = listeners.get('workspace:files-changed');
    expect(filesChangedHandler).toBeDefined();

    await act(async () => {
      await filesChangedHandler?.({ payload: ['C:/TestWorkspace/notes.md'] });
    });

    await waitFor(() => {
      expect(screen.getByTestId('aux-drawer-panel')).toBeInTheDocument();
      expect(screen.getByTestId('markdown-preview-container')).toBeInTheDocument();
      expect(screen.getByText('Заголовок документа')).toBeInTheDocument();
    });
  });

  it('renders horizontal ChatCheckpointBar in top header next to git branch with downward tooltip and zero left overlay', () => {
    const scrollIntoViewMock = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoViewMock;

    useChatStore.setState({
      currentSessionId: 'sess-1',
      messages: [
        {
          id: 'cp-u1',
          sessionId: 'sess-1',
          role: 'user',
          content: 'Первый шаг задачи',
          timestamp: Date.now() - 60_000,
        },
        {
          id: 'cp-a1',
          sessionId: 'sess-1',
          role: 'assistant',
          content: 'Ответ первого шага <think>незакрытые внутренние мысли',
          timestamp: Date.now() - 55_000,
        },
        {
          id: 'cp-u2',
          sessionId: 'sess-1',
          role: 'user',
          content: 'Второй шаг задачи',
          timestamp: Date.now() - 10_000,
        },
      ],
    });

    const { container } = render(<MainWorkspace />);

    const checkpointBar = screen.getByTestId('chat-checkpoint-bar');
    expect(checkpointBar).toBeInTheDocument();
    expect(checkpointBar).toHaveAttribute('role', 'navigation');
    expect(checkpointBar).toHaveAttribute('aria-label', 'Навигация по контрольным точкам диалога');
    // Must be in the same header row right after gitBranch badge, NOT a left-edge floating overlay
    expect(container.querySelector('.left-2\\.5')).toBeNull();
    expect(checkpointBar.previousElementSibling).toHaveTextContent('main');

    const step1Btn = screen.getByRole('button', { name: /Перейти к шагу 1: Первый шаг задачи/i });
    fireEvent.mouseEnter(step1Btn.parentElement as HTMLElement);

    const tooltip = screen.getByRole('tooltip');
    expect(tooltip).toHaveClass('top-full', 'mt-2');
    expect(tooltip).toHaveTextContent('Первый шаг задачи');
    expect(tooltip).toHaveTextContent('Ответ первого шага');
    expect(tooltip).not.toHaveTextContent('незакрытые внутренние мысли');
    expect(tooltip).toHaveTextContent('Шаг 1 из 2');

    fireEvent.click(step1Btn);
    expect(scrollIntoViewMock).toHaveBeenCalled();
  });

  it('refreshes customizations registry when customizations:updated Tauri event fires', async () => {
    render(<MainWorkspace />);

    const handler = listeners.get('customizations:updated');
    expect(handler).toBeDefined();

    await act(async () => {
      await handler?.({ payload: true });
    });

    await waitFor(() => {
      expect(mockInvoke).toHaveBeenCalledWith('cmd_customizations_list', {
        projectPath: 'C:/TestWorkspace',
      });
    });
  });
});
