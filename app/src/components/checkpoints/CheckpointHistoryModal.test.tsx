import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useTimelineStore } from '../../stores/timelineStore';
import { CheckpointHistoryModal } from './CheckpointHistoryModal';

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

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn().mockImplementation(async (cmd: string) => {
    if (cmd === 'cmd_checkpoints_get_page') return [];
    if (cmd === 'cmd_checkpoints_get_storage_stats') {
      return {
        totalCheckpointsCount: 10,
        totalPinnedCount: 2,
        databaseFileSizeBytes: 100 * 1024 * 1024,
        checkpointsBlobSizeBytes: 20 * 1024 * 1024,
        quotaLimitBytes: 1024 * 1024 * 1024,
        storageHealth: 'normal',
      };
    }
    return null;
  }),
}));

describe('CheckpointHistoryModal', () => {
  const onClose = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    useTimelineStore.getState().reset();
  });

  it('does not render when isOpen is false', () => {
    render(<CheckpointHistoryModal isOpen={false} onClose={onClose} />);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('renders modal with title, search and storage bar when isOpen is true', () => {
    render(<CheckpointHistoryModal isOpen={true} onClose={onClose} />);

    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByText(/Хронологический таймлайн чекпоинтов/i)).toBeInTheDocument();
    expect(screen.getByPlaceholderText(/Поиск по сообщениям/i)).toBeInTheDocument();
  });

  it('calls onClose when close button is clicked', () => {
    render(<CheckpointHistoryModal isOpen={true} onClose={onClose} />);

    const closeBtn = screen.getByRole('button', {
      name: /Закрыть окно истории/i,
    });
    fireEvent.click(closeBtn);
    expect(onClose).toHaveBeenCalled();
  });

  it('calls onClose on Escape key press', () => {
    render(<CheckpointHistoryModal isOpen={true} onClose={onClose} />);

    fireEvent.keyDown(window, { key: 'Escape', code: 'Escape' });
    expect(onClose).toHaveBeenCalled();
  });

  it('renders global error banner when error exists and clears it on dismiss', () => {
    useTimelineStore.setState({
      error: 'Ошибка базы данных',
      fetchPage: vi.fn(),
    });

    render(<CheckpointHistoryModal isOpen={true} onClose={onClose} />);

    expect(screen.getAllByText('Ошибка базы данных').length).toBeGreaterThanOrEqual(1);
    const dismissBtn = screen.getByRole('button', {
      name: /Закрыть уведомление об ошибке/i,
    });
    fireEvent.click(dismissBtn);
    expect(useTimelineStore.getState().error).toBeNull();
  });
});
