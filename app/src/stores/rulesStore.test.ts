import { invoke } from '@tauri-apps/api/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { type LearnedRule, useRulesStore } from './rulesStore';

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(),
}));

describe('rulesStore (TASK-020 / FEAT-SCR06-011)', () => {
  const mockRule: LearnedRule = {
    id: 'rule-1',
    projectId: 'proj-1',
    userId: 'user-1',
    ruleCode: 'RUL-001',
    title: 'Запрет any',
    category: 'code_style',
    priority: 'STRICT',
    instruction: 'Никаких any в TypeScript',
    scopeGlob: 'src/**/*.ts',
    scopeKeywordsJson: ['any', 'typescript'],
    examplesBad: 'const a: any = 1;',
    examplesGood: 'const a: unknown = 1;',
    isEnabled: true,
    isPrivate: false,
    sourceType: 'manual',
    revision: 1,
    appliedCount: 5,
    rollbackCount: 0,
    utilityScore: 1.0,
    isStale: false,
    createdAt: '2026-11-22T00:00:00Z',
    updatedAt: '2026-11-22T00:00:00Z',
  };

  beforeEach(() => {
    vi.clearAllMocks();
    useRulesStore.setState({
      rules: [],
      selectedRuleId: null,
      searchFilter: '',
      categoryFilter: 'all',
      priorityFilter: 'all',
      isLoading: false,
      isSaving: false,
      error: null,
    });
  });

  it('fetchRules successfully populates rules and selects first item', async () => {
    vi.mocked(invoke).mockResolvedValueOnce([mockRule]);

    await useRulesStore.getState().fetchRules('proj-1');

    const state = useRulesStore.getState();
    expect(state.rules).toHaveLength(1);
    expect(state.selectedRuleId).toBe('rule-1');
    expect(state.isLoading).toBe(false);
    expect(state.error).toBeNull();
    expect(invoke).toHaveBeenCalledWith('cmd_rules_list', {
      projectId: 'proj-1',
      categoryFilter: null,
      searchQuery: null,
    });
  });

  it('handles fetchRules failure gracefully', async () => {
    vi.mocked(invoke).mockRejectedValueOnce('DB read error');

    await useRulesStore.getState().fetchRules('proj-1');

    const state = useRulesStore.getState();
    expect(state.rules).toHaveLength(0);
    expect(state.isLoading).toBe(false);
    expect(state.error).toBe('DB read error');
  });

  it('toggleRule updates state optimistically and reverts on error', async () => {
    useRulesStore.setState({ rules: [mockRule], selectedRuleId: 'rule-1' });

    vi.mocked(invoke).mockResolvedValueOnce(false);

    await useRulesStore.getState().toggleRule('proj-1', 'rule-1', false);
    expect(useRulesStore.getState().rules[0].isEnabled).toBe(false);

    // Now test failure rollback
    vi.mocked(invoke).mockRejectedValueOnce('Toggle failed');
    await useRulesStore.getState().toggleRule('proj-1', 'rule-1', true);
    expect(useRulesStore.getState().rules[0].isEnabled).toBe(false);
    expect(useRulesStore.getState().error).toBe('Toggle failed');
  });

  it('createRule calls IPC and appends rule to store', async () => {
    const createdRule: LearnedRule = { ...mockRule, id: 'new-id', title: 'Новое правило' };
    vi.mocked(invoke).mockResolvedValueOnce(createdRule);

    const res = await useRulesStore.getState().createRule('proj-1', {
      title: 'Новое правило',
      category: 'code_style',
    });

    expect(res).toEqual(createdRule);
    expect(useRulesStore.getState().rules).toHaveLength(1);
    expect(useRulesStore.getState().selectedRuleId).toBe('new-id');
  });

  it('updateRule modifies rule in store on success', async () => {
    useRulesStore.setState({ rules: [mockRule], selectedRuleId: 'rule-1' });

    const updatedRule: LearnedRule = { ...mockRule, title: 'Обновленное правило' };
    vi.mocked(invoke).mockResolvedValueOnce(updatedRule);

    await useRulesStore.getState().updateRule('proj-1', updatedRule);

    expect(useRulesStore.getState().rules[0].title).toBe('Обновленное правило');
  });

  it('deleteRule removes rule from list and updates selectedRuleId', async () => {
    useRulesStore.setState({ rules: [mockRule], selectedRuleId: 'rule-1' });

    vi.mocked(invoke).mockResolvedValueOnce(true);

    await useRulesStore.getState().deleteRule('proj-1', 'rule-1', true);

    expect(useRulesStore.getState().rules).toHaveLength(0);
    expect(useRulesStore.getState().selectedRuleId).toBeNull();
  });

  it('parseCursorrules calls IPC with optional file path', async () => {
    const parseResult = {
      totalParsed: 2,
      importedRules: [mockRule],
      syntaxWarnings: [],
    };
    vi.mocked(invoke).mockResolvedValueOnce(parseResult);

    const result = await useRulesStore.getState().parseCursorrules('proj-1', '/path/.cursorrules');

    expect(result).toEqual(parseResult);
    expect(invoke).toHaveBeenCalledWith('cmd_rules_parse_cursorrules', {
      projectId: 'proj-1',
      filePath: '/path/.cursorrules',
    });
  });

  it('exportRulesJson returns exported file path', async () => {
    vi.mocked(invoke).mockResolvedValueOnce('/project/.localghost/learned_rules.json');

    const path = await useRulesStore.getState().exportRulesJson('proj-1');

    expect(path).toBe('/project/.localghost/learned_rules.json');
  });
});
