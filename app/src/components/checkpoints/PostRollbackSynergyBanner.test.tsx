import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useCheckpointStore } from '../../stores/checkpointStore';
import { PostRollbackSynergyBanner } from './PostRollbackSynergyBanner';

describe('PostRollbackSynergyBanner Component', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useCheckpointStore.setState({
      bannerVisible: false,
      lastRollbackResult: null,
    });
  });

  it('does not render when bannerVisible is false', () => {
    render(<PostRollbackSynergyBanner />);
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('renders banner with rollback info when visible', () => {
    useCheckpointStore.setState({
      bannerVisible: true,
      lastRollbackResult: {
        success: true,
        rolledBackToCheckpointId: 'cp-banner-123',
        restoredFilesCount: 4,
        elapsedMs: 42,
        safetyCheckpointId: 'cp-safety-456',
      },
    });

    render(<PostRollbackSynergyBanner />);

    expect(screen.getByText(/Проект успешно откатан через Safe Undo/i)).toBeInTheDocument();
    expect(screen.getByText(/42 мс/i)).toBeInTheDocument();
    expect(screen.getByText(/Восстановлено файлов: 4/i)).toBeInTheDocument();
  });

  it('calls onLearnFromMistake with checkpointId when clicking learn button', () => {
    const onLearn = vi.fn();
    useCheckpointStore.setState({
      bannerVisible: true,
      lastRollbackResult: {
        success: true,
        rolledBackToCheckpointId: 'cp-target-99',
        restoredFilesCount: 2,
        elapsedMs: 25,
        safetyCheckpointId: 'cp-safety-00',
      },
    });

    render(<PostRollbackSynergyBanner onLearnFromMistake={onLearn} />);

    const learnBtn = screen.getByRole('button', { name: /Обучить на ошибке/i });
    fireEvent.click(learnBtn);

    expect(onLearn).toHaveBeenCalledWith('cp-target-99');
  });

  it('dismisses banner when clicking dismiss button', () => {
    useCheckpointStore.setState({
      bannerVisible: true,
      lastRollbackResult: {
        success: true,
        rolledBackToCheckpointId: 'cp-target-99',
        restoredFilesCount: 2,
        elapsedMs: 25,
        safetyCheckpointId: 'cp-safety-00',
      },
    });

    render(<PostRollbackSynergyBanner />);

    const dismissBtn = screen.getByRole('button', { name: /Скрыть уведомление/i });
    fireEvent.click(dismissBtn);

    expect(useCheckpointStore.getState().bannerVisible).toBe(false);
  });
});
