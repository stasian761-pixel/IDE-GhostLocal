import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useCheckpointStore } from '../../stores/checkpointStore';
import { useTimelineStore } from '../../stores/timelineStore';
import { TimelineSearchToolbar } from './TimelineSearchToolbar';

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn().mockResolvedValue({ id: 'cp-manual', message: 'Ручной снимок пользователя' }),
}));

describe('TimelineSearchToolbar Component', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useTimelineStore.setState({
      searchQuery: '',
      filterTrigger: 'all',
      pinnedOnly: false,
      isLoading: false,
      fetchPage: vi.fn().mockResolvedValue(undefined),
      refreshStats: vi.fn().mockResolvedValue(undefined),
    });
  });

  it('renders search input, filter chips and action buttons', () => {
    render(<TimelineSearchToolbar />);

    expect(screen.getByPlaceholderText(/Поиск по сообщениям и тегам/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Все' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'AI Step' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Вручную' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Safe Undo' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Закрепленные' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Создать новый снимок' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Обновить список чекпоинтов' })).toBeInTheDocument();
  });

  it('handles search input change and clear', () => {
    render(<TimelineSearchToolbar />);

    const input = screen.getByPlaceholderText(/Поиск по сообщениям и тегам/i);
    fireEvent.change(input, { target: { value: 'my tag' } });

    expect(useTimelineStore.getState().searchQuery).toBe('my tag');

    const clearBtn = screen.getByRole('button', { name: 'Очистить поиск' });
    fireEvent.click(clearBtn);

    expect(useTimelineStore.getState().searchQuery).toBe('');
  });

  it('handles clicking "+ Новый снимок" and invokes createSnapshot', async () => {
    const createSnapshotSpy = vi
      .spyOn(useCheckpointStore.getState(), 'createSnapshot')
      .mockResolvedValueOnce({
        id: 'cp-manual',
        message: 'Ручной снимок пользователя',
        triggerType: 'manual',
        totalFiles: 0,
        compressedSizeBytes: 0,
        createdAt: new Date().toISOString(),
      });

    render(<TimelineSearchToolbar />);

    const createBtn = screen.getByRole('button', { name: 'Создать новый снимок' });
    fireEvent.click(createBtn);

    expect(createSnapshotSpy).toHaveBeenCalledWith('Ручной снимок пользователя', [], 'manual');
  });
});
