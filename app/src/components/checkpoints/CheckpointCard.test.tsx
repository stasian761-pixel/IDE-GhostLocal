import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { CheckpointListItemDto } from '../../core/ipc/types';
import { CheckpointCard } from './CheckpointCard';

const mockCheckpoint: CheckpointListItemDto = {
  id: 'cp-card-1',
  message: 'Тестовый снимок перед правками',
  triggerType: 'ai_step',
  totalFiles: 3,
  compressedSizeBytes: 1024 * 50,
  isPinned: false,
  tags: ['auto', 'refactor'],
  createdAt: '2026-11-22T12:00:00Z',
};

describe('CheckpointCard Component', () => {
  it('renders checkpoint card with message, files count and trigger badge', () => {
    render(<CheckpointCard checkpoint={mockCheckpoint} />);

    expect(screen.getByText('Тестовый снимок перед правками')).toBeInTheDocument();
    expect(screen.getByText(/3 файлов/i)).toBeInTheDocument();
    expect(screen.getByText('AI Step')).toBeInTheDocument();
    expect(screen.getByText('#auto')).toBeInTheDocument();
    expect(screen.getByText('#refactor')).toBeInTheDocument();
  });

  it('handles onSelect callback when clicking the card body', () => {
    const onSelect = vi.fn();
    render(<CheckpointCard checkpoint={mockCheckpoint} onSelect={onSelect} />);

    fireEvent.click(screen.getByText('Тестовый снимок перед правками'));
    expect(onSelect).toHaveBeenCalled();
  });

  it('handles onTogglePin callback', () => {
    const onTogglePin = vi.fn();
    render(<CheckpointCard checkpoint={mockCheckpoint} onTogglePin={onTogglePin} />);

    const pinBtn = screen.getByRole('button', { name: /Закрепить чекпоинт/i });
    fireEvent.click(pinBtn);
    expect(onTogglePin).toHaveBeenCalledWith('cp-card-1', true);
  });

  it('handles onRollback callback', () => {
    const onRollback = vi.fn();
    render(<CheckpointCard checkpoint={mockCheckpoint} onRollback={onRollback} />);

    const rollbackBtn = screen.getByRole('button', {
      name: /Откатить проект к этому чекпоинту/i,
    });
    fireEvent.click(rollbackBtn);
    expect(onRollback).toHaveBeenCalledWith('cp-card-1');
  });

  it('handles onDelete callback and renders loader during deletion', async () => {
    let resolveDelete: () => void = () => {};
    const deletePromise = new Promise<void>((resolve) => {
      resolveDelete = resolve;
    });
    const onDelete = vi.fn().mockReturnValue(deletePromise);

    render(<CheckpointCard checkpoint={mockCheckpoint} onDelete={onDelete} />);

    const deleteBtn = screen.getByRole('button', { name: /Удалить чекпоинт/i });
    expect(deleteBtn).not.toBeDisabled();

    fireEvent.click(deleteBtn);
    expect(onDelete).toHaveBeenCalledWith('cp-card-1');

    // Button should be disabled during deletion
    expect(deleteBtn).toBeDisabled();

    // Resolve deletion
    resolveDelete();
    await deletePromise;
  });

  it('renders disabled delete button when checkpoint is pinned', () => {
    const pinnedCheckpoint: CheckpointListItemDto = {
      ...mockCheckpoint,
      isPinned: true,
    };
    const onDelete = vi.fn();

    render(<CheckpointCard checkpoint={pinnedCheckpoint} onDelete={onDelete} />);

    const deleteBtn = screen.getByRole('button', { name: /Удалить чекпоинт/i });
    expect(deleteBtn).toBeDisabled();

    fireEvent.click(deleteBtn);
    expect(onDelete).not.toHaveBeenCalled();
  });
});
