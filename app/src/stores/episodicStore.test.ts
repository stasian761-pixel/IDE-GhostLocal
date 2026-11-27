import { invoke } from '@tauri-apps/api/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useEpisodicStore } from './episodicStore';

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(),
}));

describe('episodicStore', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useEpisodicStore.setState({
      events: [],
      isLoading: false,
      error: null,
      syncStatus: null,
    });
  });

  it('fetches episodic events and updates state', async () => {
    const mockEvents = [
      {
        id: 'evt-1',
        event_type: 'rule_applied',
        rule_id: 'rule-10',
        rule_title: 'Zustand Store Standard',
        source_type: 'dialog',
        source_ref: '#DLG-042',
        details: 'Ассистент применил правило при генерации стора',
        utility_delta: 1,
        created_at: '2026-11-22T12:00:00Z',
      },
    ];

    vi.mocked(invoke).mockResolvedValueOnce(mockEvents);
    await useEpisodicStore.getState().fetchEvents('test_proj');

    expect(useEpisodicStore.getState().events).toHaveLength(1);
    expect(useEpisodicStore.getState().events[0].rule_title).toBe('Zustand Store Standard');
  });

  it('records an episodic event', async () => {
    const createdEvent = {
      id: 'evt-2',
      event_type: 'rule_rollback',
      rule_id: 'rule-10',
      rule_title: 'Zustand Store Standard',
      source_type: 'checkpoint_rollback',
      source_ref: '#CHK-018',
      details: 'Откат чекпоинта',
      utility_delta: -2,
      created_at: '2026-11-22T12:05:00Z',
    };

    vi.mocked(invoke).mockResolvedValueOnce(createdEvent);

    await useEpisodicStore.getState().recordEvent('test_proj', {
      event_type: 'rule_rollback',
      rule_id: 'rule-10',
      rule_title: 'Zustand Store Standard',
      source_type: 'checkpoint_rollback',
      source_ref: '#CHK-018',
      details: 'Откат чекпоинта',
      utility_delta: -2,
    });

    expect(useEpisodicStore.getState().events).toHaveLength(1);
    expect(useEpisodicStore.getState().events[0].utility_delta).toBe(-2);
  });

  it('votes on a rule and synchronizes with git', async () => {
    vi.mocked(invoke).mockResolvedValueOnce(undefined); // cmd_rules_vote
    vi.mocked(invoke).mockResolvedValueOnce([]); // cmd_episodic_get_events

    await useEpisodicStore.getState().voteRule('test_proj', 'rule-10', true);
    expect(invoke).toHaveBeenCalledWith('cmd_rules_vote', {
      projectId: 'test_proj',
      ruleId: 'rule-10',
      isUpvote: true,
    });

    vi.mocked(invoke).mockResolvedValueOnce('Синхронизировано успешно');
    const syncRes = await useEpisodicStore.getState().syncGit('test_proj');
    expect(syncRes).toBe('Синхронизировано успешно');
    expect(useEpisodicStore.getState().syncStatus).toBe('Синхронизировано успешно');
  });
});
