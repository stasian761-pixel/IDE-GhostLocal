import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useAppStore } from '../../stores/appStore';
import { useChatStore } from '../../stores/chatStore';
import { useCheckpointStore } from '../../stores/checkpointStore';
import { useModelHubStore } from '../../stores/modelHubStore';
import { useQuickOpenStore } from '../../stores/quickOpenStore';
import { useTerminalStore } from '../../stores/terminalStore';
import { useWorkspaceStore } from '../../stores/workspaceStore';
import { MainWorkspace } from './MainWorkspace';

const mockInvoke = vi.fn();
const mockListen = vi.fn().mockResolvedValue(vi.fn());

vi.mock('@tauri-apps/api/core', () => ({
  invoke: (...args: unknown[]) => mockInvoke(...args),
}));

vi.mock('@tauri-apps/api/event', () => ({
  listen: (...args: unknown[]) => mockListen(...args),
}));

vi.mock('@monaco-editor/react', () => ({
  default: ({
    value,
    onChange,
  }: {
    value?: string;
    onChange?: (v: string) => void;
  }) => (
    <div data-testid="monaco-editor">
      <textarea
        data-testid="monaco-textarea"
        value={value ?? ''}
        onChange={(e) => onChange?.(e.target.value)}
      />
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
  FitAddon: vi.fn().mockImplementation(() => ({
    fit: vi.fn(),
  })),
}));

vi.mock('@xterm/addon-canvas', () => ({
  CanvasAddon: vi.fn().mockImplementation(() => ({})),
}));

describe('MainWorkspace screen (TASK-012 / SCR-02)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockInvoke.mockResolvedValue(undefined);

    useAppStore.setState({
      activeProjectId: 'C:/TestWorkspace',
      currentScreen: 'workspace',
    });

    useWorkspaceStore.setState({
      projectPath: 'C:/TestWorkspace',
      fileTree: {
        id: 'd:C:/TestWorkspace',
        name: 'TestWorkspace',
        path: 'C:/TestWorkspace',
        isDir: true,
        children: [
          {
            id: 'f:C:/TestWorkspace/index.ts',
            name: 'index.ts',
            path: 'C:/TestWorkspace/index.ts',
            isDir: false,
          },
        ],
      },
      openTabs: [],
      activeTabId: null,
      isLoadingTree: false,
      sidebarCollapsed: false,
      error: null,
    });
  });

  it('renders workspace toolbar, sidebar explorer, and empty editor area', () => {
    render(<MainWorkspace />);

    expect(screen.getByText(/Проект:\s*C:\/TestWorkspace/)).toBeInTheDocument();
    expect(screen.getAllByText('TestWorkspace')[0]).toBeInTheDocument();
    expect(screen.getByText('index.ts')).toBeInTheDocument();
    expect(screen.getByText('Рабочая область Monaco Editor Core')).toBeInTheDocument();
  });

  it('toggles sidebar when Activity Bar folder icon or Ctrl+B is pressed', () => {
    render(<MainWorkspace />);

    expect(screen.getByText('index.ts')).toBeInTheDocument();

    const folderBtn = screen.getByLabelText('Файловый проводник (Ctrl+B)');
    fireEvent.click(folderBtn);

    // Sidebar should be collapsed
    expect(useWorkspaceStore.getState().sidebarCollapsed).toBe(true);
    expect(screen.queryByText('index.ts')).not.toBeInTheDocument();

    // Toggle back via Ctrl+B
    fireEvent.keyDown(window, { key: 'b', ctrlKey: true });
    expect(useWorkspaceStore.getState().sidebarCollapsed).toBe(false);
  });

  it('toggles terminal panel via Ctrl+` key combination', () => {
    useTerminalStore.setState({
      isOpen: true,
      sessions: [{ id: 't1', title: 'Терминал 1', type: 'terminal', isRunning: true }],
      activeSessionId: 't1',
    });
    render(<MainWorkspace />);

    // Terminal is open
    const termBtns = screen.getAllByLabelText('Встроенный терминал (Ctrl+`)');
    expect(termBtns[0]).toHaveClass('text-[#5BF0B8]');

    // Press Ctrl+` to toggle
    fireEvent.keyDown(window, { key: '`', code: 'Backquote', ctrlKey: true });
    expect(useTerminalStore.getState().isOpen).toBe(false);
  });

  it('opens a file, updates content, marks tab dirty, and shows DirtyFileCloseDialog on close', async () => {
    mockInvoke.mockImplementation((cmd: string) => {
      if (cmd === 'cmd_fs_read_file') {
        return Promise.resolve({
          content: 'export const hello = "world";',
          lineEnding: 'LF',
          encoding: 'utf-8',
          isReadonly: false,
          mtimeMs: 1234567,
        });
      }
      return Promise.resolve(undefined);
    });

    render(<MainWorkspace />);

    // Click file to open
    fireEvent.click(screen.getByText('index.ts'));

    await waitFor(() => {
      expect(screen.getByTestId('monaco-editor')).toBeInTheDocument();
    });

    // Monaco textarea should have loaded content
    const textarea = screen.getByTestId('monaco-textarea');
    expect(textarea).toHaveValue('export const hello = "world";');

    // Modify content in Monaco
    fireEvent.change(textarea, { target: { value: 'export const hello = "updated";' } });

    // Tab dirty marker should be active
    expect(useWorkspaceStore.getState().openTabs[0].isDirty).toBe(true);

    // Attempt to close dirty tab
    const closeBtn = screen.getByLabelText('Закрыть вкладку index.ts');
    fireEvent.click(closeBtn);

    // Modal dialog should appear
    expect(screen.getByText('Несохраненные изменения')).toBeInTheDocument();

    // Cancel closing
    fireEvent.click(screen.getByText('Отмена'));
    expect(screen.queryByText('Несохраненные изменения')).not.toBeInTheDocument();
    expect(useWorkspaceStore.getState().openTabs).toHaveLength(1);
  });

  it('triggers instant rollback when Activity Bar rollback button is clicked', () => {
    const rollbackSpy = vi.fn();
    useCheckpointStore.setState({ triggerInstantRollback: rollbackSpy });

    render(<MainWorkspace />);

    const rollbackBtn = screen.getByLabelText('Мгновенный откат Safe Undo (Ctrl+Alt+Z)');
    expect(rollbackBtn).toBeInTheDocument();
    fireEvent.click(rollbackBtn);

    expect(rollbackSpy).toHaveBeenCalled();
  });

  it('renders resizer separator for file tree and handles dragging', () => {
    useWorkspaceStore.setState({ sidebarCollapsed: false });
    render(<MainWorkspace />);

    const resizer = screen.getByLabelText('Изменить размер проводника файлов');
    expect(resizer).toBeInTheDocument();

    fireEvent.mouseDown(resizer, { clientX: 280 });
    fireEvent.mouseMove(window, { clientX: 320 });
    fireEvent.mouseUp(window);

    expect(resizer).toHaveAttribute('aria-valuenow', '320');
  });

  it('renders Adaptive Memory button on activity bar and opens modal on click', () => {
    render(<MainWorkspace />);

    const memoryBtn = screen.getByLabelText('Адаптивная память и база знаний');
    expect(memoryBtn).toBeInTheDocument();
    fireEvent.click(memoryBtn);

    expect(screen.getByText(/Адаптивная память/i)).toBeInTheDocument();
  });

  it('renders SideQuestionPane when activeTab is side-question', () => {
    useWorkspaceStore.setState({
      openTabs: [
        {
          id: 'sq-tab-1',
          filePath: 'side-question',
          fileName: 'New Side Question',
          isDirty: false,
          mtimeMs: Date.now(),
          content: '',
          savedContent: '',
          tabType: 'side-question',
          initialQuote: 'sample quote snippet',
        },
      ],
      activeTabId: 'sq-tab-1',
    });

    render(<MainWorkspace />);

    const sqPane = screen.getByTestId('side-question-pane');
    expect(sqPane).toBeInTheDocument();
    expect(within(sqPane).getAllByText(/sample quote snippet/i).length).toBeGreaterThanOrEqual(1);
  });

  it('saves active file on Ctrl+S in both Latin and Russian keyboard layouts', () => {
    const saveSpy = vi.fn().mockResolvedValue(true);
    useWorkspaceStore.setState({ saveActiveFile: saveSpy });

    render(<MainWorkspace />);

    fireEvent.keyDown(window, { key: 's', code: 'KeyS', ctrlKey: true });
    expect(saveSpy).toHaveBeenCalledTimes(1);

    // Russian layout (Ctrl+Ы)
    fireEvent.keyDown(window, { key: 'ы', code: 'KeyS', ctrlKey: true });
    expect(saveSpy).toHaveBeenCalledTimes(2);

    // Uppercase Russian layout without code
    fireEvent.keyDown(window, { key: 'Ы', ctrlKey: true });
    expect(saveSpy).toHaveBeenCalledTimes(3);
  });

  it('toggles AI right sidebar panel via header PanelRight button', () => {
    useChatStore.setState({ isSidebarOpen: true });

    render(<MainWorkspace />);

    const hideBtn = screen.getByRole('button', { name: 'Скрыть боковую панель AI (Ctrl+J)' });
    expect(hideBtn).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(hideBtn);
    expect(useChatStore.getState().isSidebarOpen).toBe(false);

    const openBtn = screen.getByRole('button', { name: 'Открыть боковую панель AI (Ctrl+J)' });
    expect(openBtn).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(openBtn);
    expect(useChatStore.getState().isSidebarOpen).toBe(true);
    expect(
      screen.getByRole('button', { name: 'Скрыть боковую панель AI (Ctrl+J)' }),
    ).toHaveAttribute('aria-pressed', 'true');
  });

  it('opens QuickOpen and Web-поиск агента (Shield) from Activity Bar buttons', () => {
    const openQuickOpenSpy = vi.fn();
    const openModelHubSpy = vi.fn().mockResolvedValue(undefined);
    useQuickOpenStore.setState({ open: openQuickOpenSpy });
    useModelHubStore.setState({ openModelHub: openModelHubSpy });

    render(<MainWorkspace />);

    const searchBtn = screen.getByRole('button', { name: 'Поиск по проекту (Ctrl+P)' });
    expect(searchBtn).toBeInTheDocument();
    fireEvent.click(searchBtn);
    expect(openQuickOpenSpy).toHaveBeenCalledWith('');

    const webSearchBtn = screen.getByRole('button', { name: 'Web-поиск агента (Shield)' });
    expect(webSearchBtn).toBeInTheDocument();
    fireEvent.click(webSearchBtn);
    expect(openModelHubSpy).toHaveBeenCalledWith('webGateway');
  });
});
