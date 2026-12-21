import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { type QueuedMessage, useChatStore } from '../../stores/chatStore';
import { QueuedMessagesTray } from './QueuedMessagesTray';

function makeQueuedItem(overrides: Partial<QueuedMessage> = {}): QueuedMessage {
  return {
    id: overrides.id ?? 'q-1',
    prompt: overrides.prompt ?? 'Добавь юнит-тесты для очереди',
    mentions: overrides.mentions ?? [],
    attachments: overrides.attachments ?? [],
    quotes: overrides.quotes ?? [],
    createdAt: overrides.createdAt ?? 1700000000000,
  };
}

describe('QueuedMessagesTray Component', () => {
  const editMock = vi.fn();
  const removeMock = vi.fn();
  const sendNowMock = vi.fn().mockResolvedValue(undefined);

  beforeEach(() => {
    vi.clearAllMocks();
    useChatStore.getState().reset();
    useChatStore.setState({
      editQueuedMessage: editMock,
      removeQueuedMessage: removeMock,
      sendQueuedMessageNow: sendNowMock,
    });
  });

  it('renders nothing when queuedMessages is empty', () => {
    const { container } = render(<QueuedMessagesTray />);
    expect(container.firstChild).toBeNull();
  });

  it('renders header, counter, subtitle, items, attachment badge, and toggles collapse', () => {
    useChatStore.setState({
      queuedMessages: [
        makeQueuedItem({
          id: 'q-1',
          prompt: 'Первое сообщение',
          attachments: [
            { id: 'att-1', type: 'file', path: 'src/a.ts', name: 'a.ts' },
            { id: 'att-2', type: 'file', path: 'src/b.ts', name: 'b.ts' },
          ],
        }),
        makeQueuedItem({ id: 'q-2', prompt: 'Второе сообщение' }),
      ],
    });

    render(<QueuedMessagesTray />);

    expect(screen.getByTestId('queued-messages-tray')).toBeInTheDocument();
    expect(screen.getByText('Очередь сообщений')).toBeInTheDocument();
    expect(screen.getByTestId('queued-messages-count')).toHaveTextContent('2');
    expect(screen.getByText('Отправится после завершения работы агента')).toBeInTheDocument();
    expect(screen.getByText('Первое сообщение')).toBeInTheDocument();
    expect(screen.getByText('Второе сообщение')).toBeInTheDocument();
    expect(screen.getByTitle('Вложений: 2')).toBeInTheDocument();

    const toggleBtn = screen.getByRole('button', { name: /Очередь сообщений/i });
    expect(toggleBtn).toHaveAttribute('aria-expanded', 'true');

    fireEvent.click(toggleBtn);
    expect(toggleBtn).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText('Первое сообщение')).not.toBeInTheDocument();

    fireEvent.click(toggleBtn);
    expect(toggleBtn).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('Первое сообщение')).toBeInTheDocument();
  });

  it('calls sendQueuedMessageNow on send-now button click and removeQueuedMessage on delete click', () => {
    useChatStore.setState({
      queuedMessages: [makeQueuedItem({ id: 'q-send', prompt: 'Срочно проверь' })],
    });

    render(<QueuedMessagesTray />);

    fireEvent.click(screen.getByRole('button', { name: 'Отправить сообщение сейчас вдогонку' }));
    expect(sendNowMock).toHaveBeenCalledWith('q-send');

    fireEvent.click(screen.getByRole('button', { name: 'Удалить сообщение из очереди' }));
    expect(removeMock).toHaveBeenCalledWith('q-send');
  });

  it('supports inline editing with Enter to save and Escape to cancel', () => {
    useChatStore.setState({
      queuedMessages: [makeQueuedItem({ id: 'q-edit', prompt: 'Старый текст' })],
    });

    render(<QueuedMessagesTray />);

    // Enter edit mode and cancel with Escape
    fireEvent.click(screen.getByRole('button', { name: 'Редактировать сообщение в очереди' }));
    const input = screen.getByLabelText('Редактировать текст сообщения в очереди');
    fireEvent.change(input, { target: { value: 'Отменённый текст' } });
    fireEvent.keyDown(input, { key: 'Escape' });

    expect(editMock).not.toHaveBeenCalled();
    expect(screen.getByText('Старый текст')).toBeInTheDocument();

    // Enter edit mode again and save with Enter
    fireEvent.click(screen.getByRole('button', { name: 'Редактировать сообщение в очереди' }));
    const inputAgain = screen.getByLabelText('Редактировать текст сообщения в очереди');
    fireEvent.change(inputAgain, { target: { value: 'Новый текст сообщения' } });
    fireEvent.keyDown(inputAgain, { key: 'Enter' });

    expect(editMock).toHaveBeenCalledWith('q-edit', 'Новый текст сообщения');
  });
});
