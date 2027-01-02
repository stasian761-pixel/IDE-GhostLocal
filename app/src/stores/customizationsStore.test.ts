import { invoke } from '@tauri-apps/api/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useCustomizationsStore } from './customizationsStore';

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(),
}));

describe('useCustomizationsStore', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useCustomizationsStore.setState({
      registry: null,
      activeFile: null,
      searchQuery: '',
      scopeFilter: 'all',
      isLoading: false,
      error: null,
    });
  });

  it('fetches customizations and sets registry in state', async () => {
    const mockRegistry = {
      skills_and_rules: [
        {
          id: 'skill-dev-doc',
          name: 'dev-doc-guide',
          command: '/dev-doc-guide',
          scope: 'Built In',
          kind: 'skill',
          description: 'Аудит документации',
          path: '.agents/skills/dev-doc-guide/SKILL.md',
        },
      ],
      custom_agents: [
        {
          id: 'agent-coder',
          name: 'coder',
          command: '/coder',
          scope: 'Workspace',
          kind: 'agent',
          description: 'Кодер',
          path: 'Subagents/coder.md',
        },
      ],
      plugins_count: 0,
    };

    vi.mocked(invoke).mockResolvedValueOnce(mockRegistry);

    await useCustomizationsStore.getState().fetchCustomizations('/test/proj');

    expect(invoke).toHaveBeenCalledWith('cmd_customizations_list', {
      projectPath: '/test/proj',
    });
    expect(useCustomizationsStore.getState().registry).toEqual(mockRegistry);
  });

  it('reads customization file content and sets activeFile', async () => {
    const mockDetails = {
      path: '/path/to/SKILL.md',
      title: 'Dev Doc Guide',
      content: '# Instructions\nStep 1...',
    };

    vi.mocked(invoke).mockResolvedValueOnce(mockDetails);

    const res = await useCustomizationsStore.getState().readFileContent('/path/to/SKILL.md');

    expect(invoke).toHaveBeenCalledWith('cmd_customization_read_file', {
      filePath: '/path/to/SKILL.md',
    });
    expect(res).toEqual(mockDetails);
    expect(useCustomizationsStore.getState().activeFile).toEqual(mockDetails);
  });

  it('findSkillByCommand looks up skills (excluding rules) and custom_agents', () => {
    useCustomizationsStore.setState({
      registry: {
        skills_and_rules: [
          {
            id: 'skill-1',
            name: 'orchestrator',
            command: '/orchestrator',
            scope: 'Built In',
            kind: 'skill',
            description: 'Конвейер',
            path: 'path/1',
          },
          {
            id: 'rule-1',
            name: 'air-gapped',
            command: '/air-gapped',
            scope: 'Built In',
            kind: 'rule',
            description: 'Правило изоляции',
            path: 'path/rule',
          },
        ],
        custom_agents: [
          {
            id: 'agent-coder',
            name: 'coder',
            command: '/coder',
            scope: 'Workspace',
            kind: 'agent',
            description: 'Субагент-кодер',
            path: 'Subagents/coder.md',
          },
          {
            id: 'agent-reviewer',
            name: 'reviewer',
            command: '/reviewer',
            scope: 'Workspace',
            kind: 'agent',
            description: 'Субагент-ревьюер',
            path: 'Subagents/reviewer.md',
          },
        ],
        plugins_count: 0,
      },
    });

    const foundSkill = useCustomizationsStore.getState().findSkillByCommand('/orchestrator');
    expect(foundSkill?.name).toBe('orchestrator');

    const foundCoder = useCustomizationsStore.getState().findSkillByCommand('/coder');
    expect(foundCoder?.name).toBe('coder');

    const foundReviewer = useCustomizationsStore.getState().findSkillByCommand('reviewer');
    expect(foundReviewer?.name).toBe('reviewer');

    // Rules are invoked via @rules:, not /slash
    expect(useCustomizationsStore.getState().findSkillByCommand('/air-gapped')).toBeUndefined();

    const notFound = useCustomizationsStore.getState().findSkillByCommand('/non-existent');
    expect(notFound).toBeUndefined();
  });

  it('saves new skill and refreshes customizations', async () => {
    const mockCreated = {
      id: 'skill-super',
      name: 'super-test',
      command: '/super-test',
      scope: 'Workspace',
      kind: 'skill',
      description: 'Тест',
      path: 'path/super',
    };

    vi.mocked(invoke)
      .mockResolvedValueOnce(mockCreated) // for cmd_customization_save_skill
      .mockResolvedValueOnce({
        skills_and_rules: [mockCreated],
        custom_agents: [],
        plugins_count: 0,
      }); // for fetchCustomizations

    const res = await useCustomizationsStore
      .getState()
      .saveNewSkill('/proj', 'super-test', 'Тест', 'Инструкции');

    expect(invoke).toHaveBeenCalledWith('cmd_customization_save_skill', {
      projectPath: '/proj',
      skillName: 'super-test',
      description: 'Тест',
      instructions: 'Инструкции',
    });
    expect(res).toEqual(mockCreated);
  });
});
