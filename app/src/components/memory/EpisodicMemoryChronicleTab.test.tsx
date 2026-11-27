import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useEpisodicStore } from '../../stores/episodicStore';
import { EpisodicMemoryChronicleTab } from './EpisodicMemoryChronicleTab';

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(),
}));

describe('EpisodicMemoryChronicleTab', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useEpisodicStore.setState({
      events: [
        {
          id: 'evt-1',
          event_type: 'rule_applied',
          rule_id: 'rule-1',
          rule_title: 'Zustand Immutable Store',
          source_type: 'dialog',
          source_ref: '#DLG-101',
          details: 'Успешно сгенерирован стор с иммутабельным обновлением',
          utility_delta: 1,
          created_at: '2026-11-22T10:00:00Z',
        },
      ],
      isLoading: false,
      error: null,
      syncStatus: null,
    });
  });

  it('renders episodic events feed with tags and source references', () => {
    render(<EpisodicMemoryChronicleTab projectId="test_proj" />);

    expect(screen.getByText('Журнал автообучения и эпизодическая хроника')).toBeInTheDocument();
    expect(screen.getByText('Zustand Immutable Store')).toBeInTheDocument();
    expect(screen.getByText('#DLG-101')).toBeInTheDocument();
    expect(screen.getByText('Правило применено (+1)')).toBeInTheDocument();
  });

  it('triggers git sync when clicking export button', async () => {
    const syncGitSpy = vi.spyOn(useEpisodicStore.getState(), 'syncGit');
    render(<EpisodicMemoryChronicleTab projectId="test_proj" />);

    const btn = screen.getByRole('button', { name: 'Синхронизировать правила с Git' });
    fireEvent.click(btn);

    expect(syncGitSpy).toHaveBeenCalledWith('test_proj');
  });
});
