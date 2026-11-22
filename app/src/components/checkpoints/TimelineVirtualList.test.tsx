import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CheckpointListItemDto } from '../../core/ipc/types';
import { TimelineVirtualList } from './TimelineVirtualList';

// Mock @tanstack/react-virtual
vi.mock('@tanstack/react-virtual', () => ({
  useVirtualizer: ({ count }: { count: number }) => ({
    getVirtualItems: () =>
      Array.from({ length: count }, (_, index) => ({
        index,
        start: index * 80,
        size: 80,
        key: `item-${index}`,
      })),
    getTotalSize: () => count * 80,
    measureElement: vi.fn(),
  }),
}));

const mockItems: CheckpointListItemDto[] = [
  {
    id: 'cp-1',
    message: 'Снимок перед правкой',
    triggerType: 'ai_step',
    totalFiles: 3,
    compressedSizeBytes: 2048,
    isPinned: false,
    tags: ['ai'],
    createdAt: '2026-11-20T12:00:00Z',
  },
  {
    id: 'cp-2',
    message: 'Фиксация архитектуры',
    triggerType: 'manual',
    totalFiles: 5,
    compressedSizeBytes: 4096,
    isPinned: true,
    tags: ['core', 'release'],
    createdAt: '2026-11-20T14:00:00Z',
  },
];

describe('TimelineVirtualList', () => {
  const onSelect = vi.fn();
  const onTogglePin = vi.fn();
  const onRollback = vi.fn();
  const onDelete = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders empty state when checkpoints array is empty', () => {
    render(
      <TimelineVirtualList
        checkpoints={[]}
        selectedCheckpointId={null}
        isLoading={false}
        hasMore={false}
        onSelect={onSelect}
        onTogglePin={onTogglePin}
        onRollback={onRollback}
        onDelete={onDelete}
      />,
    );

    expect(screen.getByText('Чекпоинты не найдены')).toBeInTheDocument();
  });

  it('renders checkpoint cards and handles interactions', () => {
    render(
      <TimelineVirtualList
        checkpoints={mockItems}
        selectedCheckpointId="cp-1"
        isLoading={false}
        hasMore={false}
        onSelect={onSelect}
        onTogglePin={onTogglePin}
        onRollback={onRollback}
        onDelete={onDelete}
      />,
    );

    expect(screen.getByText('Снимок перед правкой')).toBeInTheDocument();
    expect(screen.getByText('Фиксация архитектуры')).toBeInTheDocument();

    // Check interaction with rollback button
    const rollbackButtons = screen.getAllByRole('button', {
      name: /Откатить проект к этому чекпоинту/i,
    });
    fireEvent.click(rollbackButtons[0]);
    expect(onRollback).toHaveBeenCalledWith('cp-1');

    // Check interaction with pin button
    const pinButtons = screen.getAllByRole('button', {
      name: /Закрепить чекпоинт/i,
    });
    fireEvent.click(pinButtons[0]);
    expect(onTogglePin).toHaveBeenCalledWith('cp-1', true);
  });
});
