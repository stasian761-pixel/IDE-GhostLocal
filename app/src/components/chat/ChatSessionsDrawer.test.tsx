import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { toast } from 'sonner';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { type ChatSession, useChatStore } from '../../stores/chatStore';
import { useWelcomeStore } from '../../stores/welcomeStore';
import { useWorkspaceStore } from '../../stores/workspaceStore';
import { formatSessionAsMarkdown } from './ChatSessionMenu';
import { ChatSessionsDrawer } from './ChatSessionsDrawer';

vi.mock('sonner', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn().mockResolvedValue([]),
  Channel: class MockChannel {
    onmessage: () => void = () => {};
  },
}));

function makeSession(overrides: Partial<ChatSession> = {}): ChatSession {
  const id = overrides.id ?? 'sess-1';
  return {
    id,
    title: 'Основной чат',
    projectPath: '/test/project',
    projectName: 'project',
    messages: [
      { id: `${id}-m1`, sessionId: id, role: 'user', content: 'Первый вопрос', timestamp: 1000 },
      {
        id: `${id}-m2`,
        sessionId: id,
        role: 'assistant',
        content: 'Первый ответ',
        timestamp: 2000,
      },
      { id: `${id}-m3`, sessionId: id, role: 'user', content: 'Второй вопрос', timestamp: 3000 },
      {
        id: `${id}-m4`,
        sessionId: id,
        role: 'assistant',
        content: 'Второй ответ',
        timestamp: 4000,
      },
    ],
    isPinned: false,
    isUnread: false,
    isArchived: false,
    createdAt: 1000,
    updatedAt: Date.now(),
    ...overrides,
  };
}

describe('ChatSessionsDrawer context menu (⋮)', () => {
  const onClose = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    useChatStore.getState().reset();
    useWelcomeStore.setState({
      recentProjects: [],
      loadInitialData: vi.fn().mockResolvedValue(undefined),
    });
    useWorkspaceStore.setState({
      projectPath: '/test/project',
    });
  });

  it('opens ⋮ menu with all 8 items and closes only menu on Escape without closing drawer', () => {
    const session = makeSession();
    useChatStore.setState({ sessions: [session], currentSessionId: session.id });

    render(<ChatSessionsDrawer isOpen={true} onClose={onClose} />);

    const trigger = screen.getByRole('button', { name: 'Действия для чата Основной чат' });
    expect(trigger).toHaveAttribute('aria-haspopup', 'menu');
    expect(trigger).toHaveAttribute('aria-expanded', 'false');

    fireEvent.click(trigger);

    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('menu')).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Переименовать' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Закрепить' })).toBeInTheDocument();
    expect(
      screen.getByRole('menuitem', { name: 'Пометить как непрочитанное' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Копировать' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Создать ответвление' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Разделить' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Архивировать' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Удалить' })).toBeInTheDocument();

    // First Escape closes only the context menu, NOT the drawer
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();

    // Second Escape closes the drawer
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('supports inline rename with Enter, Escape (cancel), and onBlur', () => {
    const session = makeSession();
    useChatStore.setState({ sessions: [session], currentSessionId: session.id });

    render(<ChatSessionsDrawer isOpen={true} onClose={onClose} />);

    // 1. Open menu -> Rename -> Escape cancels without closing drawer
    fireEvent.click(screen.getByRole('button', { name: 'Действия для чата Основной чат' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Переименовать' }));

    const input1 = screen.getByRole('textbox', { name: 'Новое название чата Основной чат' });
    fireEvent.change(input1, { target: { value: 'Отменённое имя' } });
    fireEvent.keyDown(input1, { key: 'Escape' });

    expect(useChatStore.getState().sessions[0].title).toBe('Основной чат');
    expect(onClose).not.toHaveBeenCalled();

    // 2. Rename -> Enter commits
    fireEvent.click(screen.getByRole('button', { name: 'Действия для чата Основной чат' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Переименовать' }));

    const input2 = screen.getByRole('textbox', { name: 'Новое название чата Основной чат' });
    fireEvent.change(input2, { target: { value: 'Новое имя через Enter' } });
    fireEvent.keyDown(input2, { key: 'Enter' });

    expect(useChatStore.getState().sessions[0].title).toBe('Новое имя через Enter');

    // 3. Rename -> onBlur commits non-empty name
    fireEvent.click(
      screen.getByRole('button', { name: 'Действия для чата Новое имя через Enter' }),
    );
    fireEvent.click(screen.getByRole('menuitem', { name: 'Переименовать' }));

    const input3 = screen.getByRole('textbox', {
      name: 'Новое название чата Новое имя через Enter',
    });
    fireEvent.change(input3, { target: { value: 'Имя через Blur' } });
    fireEvent.blur(input3);

    expect(useChatStore.getState().sessions[0].title).toBe('Имя через Blur');
  });

  it('toggles pin and unread status with visual unread dot indicator', () => {
    const session = makeSession();
    useChatStore.setState({ sessions: [session], currentSessionId: session.id });

    render(<ChatSessionsDrawer isOpen={true} onClose={onClose} />);

    // Pin session
    fireEvent.click(screen.getByRole('button', { name: 'Действия для чата Основной чат' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Закрепить' }));
    expect(screen.getByText('Закреплённые (1)')).toBeInTheDocument();

    // Mark as unread
    fireEvent.click(screen.getByRole('button', { name: 'Действия для чата Основной чат' }));
    expect(screen.getByRole('menuitem', { name: 'Открепить' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Пометить как непрочитанное' }));
    expect(screen.getByLabelText('Непрочитанный чат')).toBeInTheDocument();

    // Mark back as read
    fireEvent.click(screen.getByRole('button', { name: 'Действия для чата Основной чат' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Пометить как прочитанное' }));
    expect(screen.queryByLabelText('Непрочитанный чат')).not.toBeInTheDocument();
  });

  it('copies session as Markdown to clipboard and handles clipboard error gracefully', async () => {
    const session = makeSession();
    useChatStore.setState({ sessions: [session], currentSessionId: session.id });

    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });

    render(<ChatSessionsDrawer isOpen={true} onClose={onClose} />);

    fireEvent.click(screen.getByRole('button', { name: 'Действия для чата Основной чат' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Копировать' }));

    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith(formatSessionAsMarkdown(session));
      expect(toast.success).toHaveBeenCalledWith('Чат скопирован в буфер обмена');
    });

    // Simulate clipboard failure
    writeText.mockRejectedValueOnce(new Error('denied'));
    fireEvent.click(screen.getByRole('button', { name: 'Действия для чата Основной чат' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Копировать' }));

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith('Не удалось скопировать чат в буфер обмена');
    });
  });

  it('forks and splits sessions via menu actions', () => {
    const session = makeSession();
    useChatStore.setState({ sessions: [session], currentSessionId: session.id });

    render(<ChatSessionsDrawer isOpen={true} onClose={onClose} />);

    // Fork
    fireEvent.click(screen.getByRole('button', { name: 'Действия для чата Основной чат' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Создать ответвление' }));
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(screen.getByText('Основной чат (ветка)')).toBeInTheDocument();

    // Split
    fireEvent.click(screen.getByRole('button', { name: 'Действия для чата Основной чат' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Разделить' }));
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(screen.getByText('Основной чат (часть 2)')).toBeInTheDocument();
  });

  it('archives/unarchives session into collapsible Архив section and deletes session', () => {
    const session = makeSession();
    useChatStore.setState({ sessions: [session], currentSessionId: session.id });

    render(<ChatSessionsDrawer isOpen={true} onClose={onClose} />);

    // Archive
    fireEvent.click(screen.getByRole('button', { name: 'Действия для чата Основной чат' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Архивировать' }));

    const archiveToggle = screen.getByRole('button', { name: /Архив \(1\)/i });
    expect(archiveToggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText('Основной чат')).not.toBeInTheDocument();

    // Expand archive
    fireEvent.click(archiveToggle);
    expect(archiveToggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('Основной чат')).toBeInTheDocument();

    // Unarchive
    fireEvent.click(screen.getByRole('button', { name: 'Действия для чата Основной чат' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Разархивировать' }));
    expect(screen.queryByRole('button', { name: /Архив/i })).not.toBeInTheDocument();
    expect(screen.getByText('Основной чат')).toBeInTheDocument();

    // Delete
    fireEvent.click(screen.getByRole('button', { name: 'Действия для чата Основной чат' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Удалить' }));
    expect(screen.queryByText('Основной чат')).not.toBeInTheDocument();
    expect(useChatStore.getState().sessions).toHaveLength(0);
  });

  it('closes menu cleanly on repeated ⋮ mousedown+click and does not re-trigger loadInitialData', () => {
    const loadInitialDataMock = vi.fn().mockResolvedValue(undefined);
    useWelcomeStore.setState({
      recentProjects: [],
      loadInitialData: loadInitialDataMock,
    });
    const session = makeSession();
    useChatStore.setState({ sessions: [session], currentSessionId: session.id });

    render(<ChatSessionsDrawer isOpen={true} onClose={onClose} />);
    expect(loadInitialDataMock).toHaveBeenCalledTimes(1);

    const trigger = screen.getByRole('button', { name: 'Действия для чата Основной чат' });

    // Open menu with full browser mouseDown -> click sequence
    fireEvent.mouseDown(trigger);
    fireEvent.click(trigger);
    expect(screen.getByRole('menu')).toBeInTheDocument();
    expect(loadInitialDataMock).toHaveBeenCalledTimes(1);

    // Repeat mouseDown -> click on trigger must close menu and NOT re-open it
    fireEvent.mouseDown(trigger);
    fireEvent.click(trigger);
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(loadInitialDataMock).toHaveBeenCalledTimes(1);
  });
});
