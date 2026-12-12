import { invoke } from '@tauri-apps/api/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  AiSkillRecord,
  McpServerRecord,
  SupervisedProcessInfo,
} from '../core/ipc/mcpSupervisorTypes';
import { useMcpSupervisorStore } from './mcpSupervisorStore';

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(),
}));

const mockedInvoke = vi.mocked(invoke);

function makeSkill(overrides: Partial<AiSkillRecord> = {}): AiSkillRecord {
  return {
    id: 'skill-1',
    name: 'Аудит безопасности',
    triggerSymbol: '/security',
    targetAgent: 'reviewer',
    systemPrompt: 'Проверяй Air-Gapped инварианты',
    rules: ['Запретить fetch()'],
    maxTokensBudget: 1200,
    isEnabled: true,
    createdAt: '2026-12-05T10:00:00Z',
    updatedAt: '2026-12-05T10:00:00Z',
    ...overrides,
  };
}

function makeMcpServer(overrides: Partial<McpServerRecord> = {}): McpServerRecord {
  return {
    id: 'mcp-1',
    name: 'Local SQLite MCP',
    transportType: 'stdio',
    command: 'node',
    args: ['mcp-sqlite.js'],
    env: {},
    isActive: true,
    pid: 4242,
    tools: [
      {
        id: 'tool-1',
        serverId: 'mcp-1',
        toolName: 'read_schema',
        description: 'Читает схему таблиц',
        parametersSchema: { type: 'object', properties: { table: { type: 'string' } } },
        isEnabled: true,
      },
    ],
    ...overrides,
  };
}

function makeProcess(overrides: Partial<SupervisedProcessInfo> = {}): SupervisedProcessInfo {
  return {
    pid: 1001,
    name: 'rust-analyzer',
    processType: 'lsp',
    memoryRssMb: 340.5,
    memoryLimitMb: 2048,
    cpuPercent: 4.2,
    uptimeSeconds: 120,
    restartCount: 0,
    status: 'running',
    ...overrides,
  };
}

describe('useMcpSupervisorStore', () => {
  beforeEach(() => {
    mockedInvoke.mockReset();
    useMcpSupervisorStore.getState().reset();
  });

  it('loads all supervisor data via loadAll and respects isLoading re-entrancy guard', async () => {
    const skill = makeSkill();
    const server = makeMcpServer();
    const proc = makeProcess();

    mockedInvoke
      .mockResolvedValueOnce([skill])
      .mockResolvedValueOnce([server])
      .mockResolvedValueOnce([proc]);

    await useMcpSupervisorStore.getState().loadAll();

    const state = useMcpSupervisorStore.getState();
    expect(state.skills).toEqual([skill]);
    expect(state.mcpServers).toEqual([server]);
    expect(state.processes).toEqual([proc]);
    expect(state.isLoading).toBe(false);
    expect(state.error).toBeNull();

    useMcpSupervisorStore.setState({ isLoading: true });
    await useMcpSupervisorStore.getState().loadAll();
    expect(mockedInvoke).toHaveBeenCalledTimes(3);
  });

  it('loads skills and handles IPC error', async () => {
    const skill = makeSkill();
    mockedInvoke.mockResolvedValueOnce([skill]);

    await useMcpSupervisorStore.getState().loadSkills();
    expect(mockedInvoke).toHaveBeenCalledWith('cmd_supervisor_get_ai_skills');
    expect(useMcpSupervisorStore.getState().skills).toEqual([skill]);

    mockedInvoke.mockRejectedValueOnce(new Error('DB_LOCKED'));
    await useMcpSupervisorStore.getState().loadSkills();
    expect(useMcpSupervisorStore.getState().error).toContain('DB_LOCKED');
  });

  it('upserts, toggles, and deletes AI skills with re-entrancy guards', async () => {
    const created = makeSkill({ id: 'skill-new', name: 'Код-ревью', triggerSymbol: '/review' });
    mockedInvoke.mockResolvedValueOnce(created);

    const res = await useMcpSupervisorStore.getState().upsertSkill({
      name: 'Код-ревью',
      triggerSymbol: '/review',
      targetAgent: 'reviewer',
      systemPrompt: 'Проверь CC <= 12',
      rules: [],
      maxTokensBudget: 800,
      isEnabled: true,
    });
    expect(res).toEqual(created);
    expect(useMcpSupervisorStore.getState().skills).toHaveLength(1);

    mockedInvoke.mockResolvedValueOnce(undefined);
    const toggled = await useMcpSupervisorStore.getState().toggleSkill('skill-new', false);
    expect(toggled).toBe(true);
    expect(useMcpSupervisorStore.getState().skills[0]?.isEnabled).toBe(false);

    mockedInvoke.mockResolvedValueOnce(undefined);
    const deleted = await useMcpSupervisorStore.getState().deleteSkill('skill-new');
    expect(deleted).toBe(true);
    expect(useMcpSupervisorStore.getState().skills).toHaveLength(0);

    useMcpSupervisorStore.setState({ isBusy: true });
    expect(await useMcpSupervisorStore.getState().toggleSkill('skill-new', true)).toBe(false);
    expect(await useMcpSupervisorStore.getState().deleteSkill('skill-new')).toBe(false);
    expect(
      await useMcpSupervisorStore.getState().upsertSkill({
        name: 'Blocked',
        triggerSymbol: '/blocked',
        targetAgent: 'coder',
        systemPrompt: '',
        rules: [],
        maxTokensBudget: 500,
      }),
    ).toBeNull();
  });

  it('registers Stdio MCP server and invokes MCP tool with error handling', async () => {
    const server = makeMcpServer();
    mockedInvoke.mockResolvedValueOnce(server);

    const registered = await useMcpSupervisorStore.getState().registerMcpServer({
      name: server.name,
      transportType: 'stdio',
      command: server.command,
      args: server.args,
      env: {},
      tools: server.tools,
    });
    expect(registered).toEqual(server);
    expect(useMcpSupervisorStore.getState().mcpServers).toEqual([server]);

    mockedInvoke.mockResolvedValueOnce('{"tables":["ai_skills","mcp_servers"]}');
    const output = await useMcpSupervisorStore
      .getState()
      .invokeMcpTool('read_schema', '{"scope":"global"}');
    expect(output).toBe('{"tables":["ai_skills","mcp_servers"]}');
    expect(useMcpSupervisorStore.getState().lastToolOutput).toBe(output);
    expect(mockedInvoke).toHaveBeenCalledWith('cmd_supervisor_invoke_mcp_tool', {
      toolName: 'read_schema',
      argumentsJson: '{"scope":"global"}',
    });

    mockedInvoke.mockRejectedValueOnce(new Error('ERR_NON_STDIO_MCP_BLOCKED'));
    const failed = await useMcpSupervisorStore.getState().registerMcpServer({
      name: 'Bad HTTP MCP',
      transportType: 'sse',
      command: 'node',
      args: [],
      env: {},
    });
    expect(failed).toBeNull();
    expect(useMcpSupervisorStore.getState().error).toContain('ERR_NON_STDIO_MCP_BLOCKED');
  });

  it('loads, restarts, handles crashLoopBlocked, and kills supervised processes', async () => {
    const lsp = makeProcess({ pid: 2001, name: 'rust-analyzer', status: 'running' });
    mockedInvoke.mockResolvedValueOnce([lsp]);

    await useMcpSupervisorStore.getState().loadProcesses();
    expect(useMcpSupervisorStore.getState().processes).toEqual([lsp]);

    const restarted = makeProcess({
      pid: 2002,
      name: 'rust-analyzer',
      restartCount: 1,
      status: 'running',
    });
    mockedInvoke.mockResolvedValueOnce(restarted);
    const restartResult = await useMcpSupervisorStore.getState().restartProcess(2001);
    expect(restartResult).toEqual(restarted);
    expect(useMcpSupervisorStore.getState().processes[0]?.pid).toBe(2002);

    mockedInvoke.mockRejectedValueOnce(new Error('ERR_CRASH_LOOP_BLOCKED: exceeded 3 restarts'));
    const blockedResult = await useMcpSupervisorStore.getState().restartProcess(2002);
    expect(blockedResult).toBeNull();
    expect(useMcpSupervisorStore.getState().processes[0]?.status).toBe('crashLoopBlocked');
    expect(useMcpSupervisorStore.getState().error).toContain('ERR_CRASH_LOOP_BLOCKED');

    mockedInvoke.mockResolvedValueOnce(undefined);
    const killed = await useMcpSupervisorStore.getState().killProcess(2002);
    expect(killed).toBe(true);
    expect(useMcpSupervisorStore.getState().processes[0]?.status).toBe('stopped');

    useMcpSupervisorStore.getState().clearError();
    expect(useMcpSupervisorStore.getState().error).toBeNull();
  });
});
