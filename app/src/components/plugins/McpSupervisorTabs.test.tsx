import { invoke } from '@tauri-apps/api/core';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  AiSkillRecord,
  McpServerRecord,
  SupervisedProcessInfo,
} from '../../core/ipc/mcpSupervisorTypes';
import { useMcpSupervisorStore } from '../../stores/mcpSupervisorStore';
import { usePluginStore } from '../../stores/pluginStore';
import { AiSkillsManagerTab } from './AiSkillsManagerTab';
import { McpToolsInspector } from './McpToolsInspector';
import { PluginManagerModal } from './PluginManagerModal';
import { ProcessSupervisorCard } from './ProcessSupervisorCard';

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(),
}));

const mockedInvoke = vi.mocked(invoke);

function makeSkill(overrides: Partial<AiSkillRecord> = {}): AiSkillRecord {
  return {
    id: 'skill-1',
    name: 'Аудит щита',
    triggerSymbol: '/shield-audit',
    targetAgent: 'reviewer',
    systemPrompt: 'Проверяй Air-Gapped Shield',
    rules: ['Нет внешних URL'],
    maxTokensBudget: 1500,
    isEnabled: true,
    createdAt: '2026-12-05T10:00:00Z',
    updatedAt: '2026-12-05T10:00:00Z',
    ...overrides,
  };
}

function makeServer(overrides: Partial<McpServerRecord> = {}): McpServerRecord {
  return {
    id: 'srv-1',
    name: 'SQLite Stdio MCP',
    transportType: 'stdio',
    command: 'node',
    args: ['sqlite-mcp.js'],
    env: {},
    isActive: true,
    pid: 9012,
    tools: [
      {
        id: 't-1',
        serverId: 'srv-1',
        toolName: 'list_tables',
        description: 'Список таблиц БД',
        parametersSchema: { type: 'object', properties: { schema: { type: 'string' } } },
        isEnabled: true,
      },
    ],
    ...overrides,
  };
}

function makeProcess(overrides: Partial<SupervisedProcessInfo> = {}): SupervisedProcessInfo {
  return {
    pid: 5100,
    name: 'rust-analyzer',
    processType: 'lsp',
    memoryRssMb: 512.4,
    memoryLimitMb: 2048,
    cpuPercent: 7.5,
    uptimeSeconds: 300,
    restartCount: 1,
    status: 'running',
    ...overrides,
  };
}

describe('McpSupervisorTabs', () => {
  beforeEach(() => {
    mockedInvoke.mockReset();
    useMcpSupervisorStore.getState().reset();
    usePluginStore.getState().reset();
  });

  it('renders AiSkillsManagerTab, toggles skill, creates skill, and blocks > 2000 tokens', async () => {
    useMcpSupervisorStore.setState({ skills: [makeSkill()] });

    render(<AiSkillsManagerTab />);

    expect(screen.getByText('Аудит щита')).toBeTruthy();
    expect(screen.getByText('/shield-audit')).toBeTruthy();
    expect(screen.getByText('1500 / 2000 токенов')).toBeTruthy();

    mockedInvoke.mockResolvedValueOnce(undefined);
    fireEvent.click(screen.getByRole('switch', { name: 'Переключить навык Аудит щита' }));
    await waitFor(() => {
      expect(mockedInvoke).toHaveBeenCalledWith('cmd_supervisor_toggle_ai_skill', {
        skillId: 'skill-1',
        enabled: false,
      });
      expect(useMcpSupervisorStore.getState().isBusy).toBe(false);
    });

    fireEvent.change(screen.getByLabelText('Название'), { target: { value: 'Тяжёлый навык' } });
    fireEvent.change(screen.getByLabelText('Триггер (/skill)'), {
      target: { value: '/heavy' },
    });
    fireEvent.change(screen.getByLabelText('Лимит токенов (≤ 2000)'), {
      target: { value: '2500' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Создать AI-навык' }));

    expect(screen.getByRole('alert').textContent).toContain('2000');
    expect(mockedInvoke).toHaveBeenCalledTimes(1);

    mockedInvoke.mockResolvedValueOnce(
      makeSkill({
        id: 'skill-2',
        name: 'Тяжёлый навык',
        triggerSymbol: '/heavy',
        targetAgent: 'coder',
        maxTokensBudget: 900,
      }),
    );
    fireEvent.change(screen.getByLabelText('Лимит токенов (≤ 2000)'), {
      target: { value: '900' },
    });
    fireEvent.change(screen.getByLabelText('Субагент'), { target: { value: 'coder' } });
    fireEvent.click(screen.getByRole('button', { name: 'Создать AI-навык' }));

    await waitFor(() => {
      expect(mockedInvoke).toHaveBeenCalledWith('cmd_supervisor_upsert_ai_skill', {
        request: expect.objectContaining({
          name: 'Тяжёлый навык',
          triggerSymbol: '/heavy',
          targetAgent: 'coder',
          maxTokensBudget: 900,
        }),
      });
    });
  });

  it('renders McpToolsInspector, registers Stdio MCP server, and invokes tool', async () => {
    useMcpSupervisorStore.setState({
      mcpServers: [makeServer()],
      lastToolOutput: '{"tables":["projects"]}',
    });

    render(<McpToolsInspector />);

    expect(screen.getAllByText('Stdio Only — Air-Gapped').length).toBeGreaterThan(0);
    expect(screen.getByText('SQLite Stdio MCP')).toBeTruthy();
    expect(screen.getByText('list_tables')).toBeTruthy();
    expect(screen.getByLabelText('Результат вызова MCP-инструмента').textContent).toContain(
      'projects',
    );

    mockedInvoke.mockResolvedValueOnce(makeServer({ id: 'srv-2', name: 'Git MCP' }));
    fireEvent.change(screen.getByLabelText('Название сервера'), { target: { value: 'Git MCP' } });
    fireEvent.change(screen.getByLabelText('Исполняемый файл (Stdio)'), {
      target: { value: 'node' },
    });
    fireEvent.change(screen.getByLabelText('Аргументы (через пробел)'), {
      target: { value: 'git-mcp.js --stdio' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Зарегистрировать Stdio MCP' }));

    await waitFor(() => {
      expect(mockedInvoke).toHaveBeenCalledWith('cmd_supervisor_register_mcp_server', {
        request: expect.objectContaining({
          name: 'Git MCP',
          transportType: 'stdio',
          command: 'node',
          args: ['git-mcp.js', '--stdio'],
        }),
      });
      expect(useMcpSupervisorStore.getState().isBusy).toBe(false);
    });

    mockedInvoke.mockResolvedValueOnce('{"ok":true}');
    fireEvent.click(screen.getAllByRole('button', { name: 'Выбрать для теста' })[0]);
    fireEvent.change(screen.getByLabelText('Аргументы (JSON)'), {
      target: { value: '{"schema":"main"}' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Выполнить инструмент' }));

    await waitFor(() => {
      expect(mockedInvoke).toHaveBeenCalledWith('cmd_supervisor_invoke_mcp_tool', {
        toolName: 'list_tables',
        argumentsJson: '{"schema":"main"}',
      });
    });
  });

  it('renders ProcessSupervisorCard with 2048/1024 MB pools, crashLoopBlocked state, and actions', async () => {
    const lspProc = makeProcess({ pid: 5100, name: 'rust-analyzer', processType: 'lsp' });
    const dapProc = makeProcess({
      pid: 6200,
      name: 'codelldb',
      processType: 'dap',
      memoryLimitMb: 1024,
      restartCount: 3,
      status: 'crashLoopBlocked',
    });

    useMcpSupervisorStore.setState({ processes: [lspProc, dapProc] });

    render(<ProcessSupervisorCard />);

    expect(screen.getAllByText('Job_Workers_LSP 2048 МБ').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Job_Workers_Aux 1024 МБ').length).toBeGreaterThan(0);
    expect(screen.getByText('Заблокирован (Crash Loop)')).toBeTruthy();

    const blockedRestartBtn = screen.getByRole('button', {
      name: 'Перезапустить процесс codelldb',
    }) as HTMLButtonElement;
    expect(blockedRestartBtn.disabled).toBe(true);

    mockedInvoke.mockResolvedValueOnce(makeProcess({ pid: 5101, restartCount: 2 }));
    fireEvent.click(screen.getByRole('button', { name: 'Перезапустить процесс rust-analyzer' }));
    await waitFor(() => {
      expect(mockedInvoke).toHaveBeenCalledWith('cmd_supervisor_restart_process', { pid: 5100 });
      expect(useMcpSupervisorStore.getState().isBusy).toBe(false);
    });

    mockedInvoke.mockResolvedValueOnce(undefined);
    fireEvent.click(screen.getByRole('button', { name: 'Завершить процесс rust-analyzer' }));
    await waitFor(() => {
      expect(mockedInvoke).toHaveBeenCalledWith('cmd_supervisor_kill_process', { pid: 5101 });
      expect(useMcpSupervisorStore.getState().isBusy).toBe(false);
    });

    mockedInvoke.mockResolvedValueOnce([lspProc, dapProc]);
    fireEvent.click(screen.getByRole('button', { name: 'Обновить' }));
    await waitFor(() => {
      expect(mockedInvoke).toHaveBeenCalledWith('cmd_supervisor_get_processes');
      expect(useMcpSupervisorStore.getState().isLoading).toBe(false);
    });
  });

  it('switches top section tabs in PluginManagerModal and loads supervisor data', async () => {
    usePluginStore.setState({ isOpen: true });
    mockedInvoke
      .mockResolvedValueOnce([makeSkill()])
      .mockResolvedValueOnce([makeServer()])
      .mockResolvedValueOnce([makeProcess()]);

    render(<PluginManagerModal />);

    const sectionTabs = screen.getByRole('tablist', { name: 'Разделы менеджера расширений' });

    fireEvent.click(within(sectionTabs).getByRole('tab', { name: 'AI-Навыки' }));
    await waitFor(() => {
      expect(mockedInvoke).toHaveBeenCalledWith('cmd_supervisor_get_ai_skills');
    });
    expect(screen.getByText('Реестр оркестрационных AI-навыков')).toBeTruthy();

    fireEvent.click(within(sectionTabs).getByRole('tab', { name: 'MCP (Stdio)' }));
    await waitFor(() => {
      expect(mockedInvoke).toHaveBeenCalledWith('cmd_supervisor_list_mcp_servers');
    });
    expect(screen.getByText('Инспектор локальных MCP-серверов и инструментов')).toBeTruthy();

    fireEvent.click(within(sectionTabs).getByRole('tab', { name: 'Супервизор LSP/DAP' }));
    await waitFor(() => {
      expect(mockedInvoke).toHaveBeenCalledWith('cmd_supervisor_get_processes');
    });
    expect(screen.getByText('Супервизор процессов LSP / DAP / MCP (Win32 JobObject)')).toBeTruthy();
  });
});
