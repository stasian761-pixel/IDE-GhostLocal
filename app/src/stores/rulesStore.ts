import { invoke } from '@tauri-apps/api/core';
import { create } from 'zustand';

export type RuleCategory =
  | 'architecture'
  | 'code_style'
  | 'antipattern_rollback'
  | 'testing_nfr'
  | 'security_offline';

export type RulePriority = 'STRICT' | 'PREFERRED' | 'ADVISORY';

export type RuleSourceType =
  | 'manual'
  | 'imported_cursorrules'
  | 'imported_claude'
  | 'auto_learned_rollback'
  | 'plugin_skill';

export interface LearnedRule {
  id: string;
  projectId: string;
  userId: string;
  ruleCode: string;
  title: string;
  category: RuleCategory;
  priority: RulePriority;
  instruction: string;
  scopeGlob: string;
  scopeKeywordsJson: string[];
  examplesBad?: string;
  examplesGood?: string;
  isEnabled: boolean;
  isPrivate: boolean;
  sourceType: RuleSourceType;
  skillId?: string;
  revision: number;
  contentHash?: string;
  gitCommitSha?: string;
  appliedCount: number;
  rollbackCount: number;
  utilityScore: number;
  isStale: boolean;
  lastAppliedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ParseCursorrulesResult {
  totalParsed: number;
  importedRules: LearnedRule[];
  syntaxWarnings: string[];
}

export interface RulesState {
  rules: LearnedRule[];
  selectedRuleId: string | null;
  searchFilter: string;
  categoryFilter: RuleCategory | 'all';
  priorityFilter: RulePriority | 'all';
  isLoading: boolean;
  isSaving: boolean;
  error: string | null;

  // Actions
  fetchRules: (projectId: string) => Promise<void>;
  selectRule: (id: string | null) => void;
  setSearchFilter: (query: string) => void;
  setCategoryFilter: (category: RuleCategory | 'all') => void;
  setPriorityFilter: (priority: RulePriority | 'all') => void;
  toggleRule: (projectId: string, id: string, isEnabled: boolean) => Promise<void>;
  createRule: (projectId: string, rule: Partial<LearnedRule>) => Promise<LearnedRule | null>;
  updateRule: (projectId: string, rule: LearnedRule) => Promise<void>;
  deleteRule: (projectId: string, id: string, softDelete?: boolean) => Promise<void>;
  parseCursorrules: (
    projectId: string,
    filePath?: string,
  ) => Promise<ParseCursorrulesResult | null>;
  exportRulesJson: (projectId: string) => Promise<string | null>;
}

export const useRulesStore = create<RulesState>((set, get) => ({
  rules: [],
  selectedRuleId: null,
  searchFilter: '',
  categoryFilter: 'all',
  priorityFilter: 'all',
  isLoading: false,
  isSaving: false,
  error: null,

  fetchRules: async (projectId: string) => {
    set({ isLoading: true, error: null });
    try {
      const { categoryFilter, searchFilter } = get();
      const rules = await invoke<LearnedRule[]>('cmd_rules_list', {
        projectId,
        categoryFilter: categoryFilter === 'all' ? null : categoryFilter,
        searchQuery: searchFilter ? searchFilter : null,
      });

      set({
        rules,
        isLoading: false,
        selectedRuleId:
          rules.length > 0 && !get().selectedRuleId ? rules[0].id : get().selectedRuleId,
      });
    } catch (err) {
      set({
        error: typeof err === 'string' ? err : 'Не удалось загрузить список правил',
        isLoading: false,
      });
    }
  },

  selectRule: (id: string | null) => {
    set({ selectedRuleId: id });
  },

  setSearchFilter: (query: string) => {
    set({ searchFilter: query });
  },

  setCategoryFilter: (category: RuleCategory | 'all') => {
    set({ categoryFilter: category });
  },

  setPriorityFilter: (priority: RulePriority | 'all') => {
    set({ priorityFilter: priority });
  },

  toggleRule: async (projectId: string, id: string, isEnabled: boolean) => {
    // Optimistic update
    set((state) => ({
      rules: state.rules.map((r) => (r.id === id ? { ...r, isEnabled } : r)),
    }));

    try {
      await invoke('cmd_rules_toggle', {
        projectId,
        ruleId: id,
        isEnabled,
      });
    } catch (err) {
      // Rollback on error
      set((state) => ({
        rules: state.rules.map((r) => (r.id === id ? { ...r, isEnabled: !isEnabled } : r)),
        error: typeof err === 'string' ? err : 'Ошибка переключения правила',
      }));
    }
  },

  createRule: async (projectId: string, payload: Partial<LearnedRule>) => {
    set({ isSaving: true, error: null });
    try {
      const now = new Date().toISOString();
      const newRule: LearnedRule = {
        id: payload.id || '',
        projectId,
        userId: 'local_user',
        ruleCode: payload.ruleCode || `RUL-${Math.floor(100 + Math.random() * 900)}`,
        title: payload.title || 'Новое правило',
        category: payload.category || 'code_style',
        priority: payload.priority || 'PREFERRED',
        instruction: payload.instruction || '',
        scopeGlob: payload.scopeGlob || '**/*',
        scopeKeywordsJson: payload.scopeKeywordsJson || [],
        examplesBad: payload.examplesBad,
        examplesGood: payload.examplesGood,
        isEnabled: payload.isEnabled !== false,
        isPrivate: payload.isPrivate || false,
        sourceType: payload.sourceType || 'manual',
        skillId: payload.skillId,
        revision: 1,
        contentHash: payload.contentHash,
        gitCommitSha: payload.gitCommitSha,
        appliedCount: 0,
        rollbackCount: 0,
        utilityScore: 1.0,
        isStale: false,
        lastAppliedAt: undefined,
        createdAt: now,
        updatedAt: now,
      };

      const created = await invoke<LearnedRule>('cmd_rules_create', {
        projectId,
        rule: newRule,
      });

      set((state) => ({
        rules: [created, ...state.rules],
        selectedRuleId: created.id,
        isSaving: false,
      }));

      return created;
    } catch (err) {
      set({
        error: typeof err === 'string' ? err : 'Ошибка создания правила',
        isSaving: false,
      });
      return null;
    }
  },

  updateRule: async (projectId: string, rule: LearnedRule) => {
    set({ isSaving: true, error: null });
    try {
      const updated = await invoke<LearnedRule>('cmd_rules_update', {
        projectId,
        rule,
      });

      set((state) => ({
        rules: state.rules.map((r) => (r.id === rule.id ? updated : r)),
        isSaving: false,
      }));
    } catch (err) {
      set({
        error: typeof err === 'string' ? err : 'Ошибка сохранения правила',
        isSaving: false,
      });
    }
  },

  deleteRule: async (projectId: string, id: string, softDelete = true) => {
    try {
      await invoke('cmd_rules_delete', {
        projectId,
        ruleId: id,
        softDelete,
      });

      set((state) => {
        const nextRules = state.rules.filter((r) => r.id !== id);
        return {
          rules: nextRules,
          selectedRuleId:
            state.selectedRuleId === id ? (nextRules[0]?.id ?? null) : state.selectedRuleId,
        };
      });
    } catch (err) {
      set({
        error: typeof err === 'string' ? err : 'Ошибка удаления правила',
      });
    }
  },

  parseCursorrules: async (projectId: string, filePath?: string) => {
    set({ isLoading: true, error: null });
    try {
      const result = await invoke<ParseCursorrulesResult>('cmd_rules_parse_cursorrules', {
        projectId,
        filePath: filePath || null,
      });
      set({ isLoading: false });
      return result;
    } catch (err) {
      set({
        error: typeof err === 'string' ? err : 'Ошибка парсинга .cursorrules',
        isLoading: false,
      });
      return null;
    }
  },

  exportRulesJson: async (projectId: string) => {
    try {
      const path = await invoke<string>('cmd_rules_export_json', {
        projectId,
      });
      return path;
    } catch (err) {
      set({
        error: typeof err === 'string' ? err : 'Ошибка экспорта в learned_rules.json',
      });
      return null;
    }
  },
}));
