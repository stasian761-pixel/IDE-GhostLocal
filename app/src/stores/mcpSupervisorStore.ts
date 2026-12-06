import { invoke } from '@tauri-apps/api/core';
import { create } from 'zustand';
import type {
  AiSkillRecord,
  McpServerRecord,
  RegisterMcpServerRequest,
  SupervisedProcessInfo,
  UpsertAiSkillRequest,
} from '../core/ipc/mcpSupervisorTypes';

function formatIpcError(err: unknown): string {
  if (err instanceof Error) {
    return err.message;
  }
  return String(err);
}

function upsertById<T extends { id: string }>(items: T[], next: T): T[] {
  const exists = items.some((item) => item.id === next.id);
  if (!exists) {
    return [next, ...items];
  }
  return items.map((item) => (item.id === next.id ? next : item));
}

export interface McpSupervisorState {
  skills: AiSkillRecord[];
  mcpServers: McpServerRecord[];
  processes: SupervisedProcessInfo[];
  isLoading: boolean;
  isBusy: boolean;
  lastToolOutput: string | null;
  error: string | null;
  statusMessage: string | null;

  loadAll: () => Promise<void>;
  loadSkills: () => Promise<void>;
  upsertSkill: (req: UpsertAiSkillRequest) => Promise<AiSkillRecord | null>;
  toggleSkill: (skillId: string, enabled: boolean) => Promise<boolean>;
  deleteSkill: (skillId: string) => Promise<boolean>;
  loadMcpServers: () => Promise<void>;
  registerMcpServer: (req: RegisterMcpServerRequest) => Promise<McpServerRecord | null>;
  invokeMcpTool: (toolName: string, argumentsJson: string) => Promise<string | null>;
  loadProcesses: () => Promise<void>;
  restartProcess: (pid: number) => Promise<SupervisedProcessInfo | null>;
  killProcess: (pid: number) => Promise<boolean>;
  clearError: () => void;
  reset: () => void;
}

const inFlightLoads = new Set<'all' | 'skills' | 'mcp' | 'processes'>();

const INITIAL_STATE = {
  skills: [] as AiSkillRecord[],
  mcpServers: [] as McpServerRecord[],
  processes: [] as SupervisedProcessInfo[],
  isLoading: false,
  isBusy: false,
  lastToolOutput: null as string | null,
  error: null as string | null,
  statusMessage: null as string | null,
};

export const useMcpSupervisorStore = create<McpSupervisorState>((set, get) => ({
  ...INITIAL_STATE,

  loadAll: async () => {
    if (get().isLoading || inFlightLoads.has('all')) {
      return;
    }
    inFlightLoads.add('all');
    set({ isLoading: true, error: null });
    try {
      const [skills, mcpServers, processes] = await Promise.all([
        invoke<AiSkillRecord[]>('cmd_supervisor_get_ai_skills'),
        invoke<McpServerRecord[]>('cmd_supervisor_list_mcp_servers'),
        invoke<SupervisedProcessInfo[]>('cmd_supervisor_get_processes'),
      ]);
      inFlightLoads.delete('all');
      set({ skills, mcpServers, processes, isLoading: inFlightLoads.size > 0 });
    } catch (err) {
      inFlightLoads.delete('all');
      set({
        isLoading: inFlightLoads.size > 0,
        error: `Не удалось загрузить данные супервизора: ${formatIpcError(err)}`,
      });
    }
  },

  loadSkills: async () => {
    if (inFlightLoads.has('skills')) {
      return;
    }
    inFlightLoads.add('skills');
    set({ isLoading: true, error: null });
    try {
      const skills = await invoke<AiSkillRecord[]>('cmd_supervisor_get_ai_skills');
      inFlightLoads.delete('skills');
      set({ skills, isLoading: inFlightLoads.size > 0 });
    } catch (err) {
      inFlightLoads.delete('skills');
      set({
        isLoading: inFlightLoads.size > 0,
        error: `Не удалось загрузить реестр AI-навыков: ${formatIpcError(err)}`,
      });
    }
  },

  upsertSkill: async (req) => {
    if (get().isBusy) {
      return null;
    }
    set({ isBusy: true, error: null, statusMessage: null });
    try {
      const saved = await invoke<AiSkillRecord>('cmd_supervisor_upsert_ai_skill', {
        request: req,
      });
      set((state) => ({
        skills: upsertById(state.skills, saved),
        isBusy: false,
        statusMessage: `AI-навык «${saved.name}» (${saved.triggerSymbol}) сохранён.`,
      }));
      return saved;
    } catch (err) {
      set({
        isBusy: false,
        error: `Не удалось сохранить AI-навык: ${formatIpcError(err)}`,
      });
      return null;
    }
  },

  toggleSkill: async (skillId, enabled) => {
    if (get().isBusy) {
      return false;
    }
    set({ isBusy: true, error: null, statusMessage: null });
    try {
      await invoke<void>('cmd_supervisor_toggle_ai_skill', { skillId, enabled });
      set((state) => ({
        skills: state.skills.map((skill) =>
          skill.id === skillId ? { ...skill, isEnabled: enabled } : skill,
        ),
        isBusy: false,
        statusMessage: enabled ? 'AI-навык активирован.' : 'AI-навык отключён.',
      }));
      return true;
    } catch (err) {
      set({
        isBusy: false,
        error: `Не удалось переключить AI-навык: ${formatIpcError(err)}`,
      });
      return false;
    }
  },

  deleteSkill: async (skillId) => {
    if (get().isBusy) {
      return false;
    }
    set({ isBusy: true, error: null, statusMessage: null });
    try {
      await invoke<void>('cmd_supervisor_delete_ai_skill', { skillId });
      set((state) => ({
        skills: state.skills.filter((skill) => skill.id !== skillId),
        isBusy: false,
        statusMessage: 'AI-навык удалён из реестра.',
      }));
      return true;
    } catch (err) {
      set({
        isBusy: false,
        error: `Не удалось удалить AI-навык: ${formatIpcError(err)}`,
      });
      return false;
    }
  },

  loadMcpServers: async () => {
    if (inFlightLoads.has('mcp')) {
      return;
    }
    inFlightLoads.add('mcp');
    set({ isLoading: true, error: null });
    try {
      const mcpServers = await invoke<McpServerRecord[]>('cmd_supervisor_list_mcp_servers');
      inFlightLoads.delete('mcp');
      set({ mcpServers, isLoading: inFlightLoads.size > 0 });
    } catch (err) {
      inFlightLoads.delete('mcp');
      set({
        isLoading: inFlightLoads.size > 0,
        error: `Не удалось загрузить список MCP-серверов: ${formatIpcError(err)}`,
      });
    }
  },

  registerMcpServer: async (req) => {
    if (get().isBusy) {
      return null;
    }
    set({ isBusy: true, error: null, statusMessage: null });
    try {
      const server = await invoke<McpServerRecord>('cmd_supervisor_register_mcp_server', {
        request: req,
      });
      set((state) => ({
        mcpServers: upsertById(state.mcpServers, server),
        isBusy: false,
        statusMessage: `Stdio MCP-сервер «${server.name}» зарегистрирован.`,
      }));
      return server;
    } catch (err) {
      set({
        isBusy: false,
        error: `Не удалось зарегистрировать MCP-сервер: ${formatIpcError(err)}`,
      });
      return null;
    }
  },

  invokeMcpTool: async (toolName, argumentsJson) => {
    if (get().isBusy) {
      return null;
    }
    set({ isBusy: true, error: null, statusMessage: null });
    try {
      const output = await invoke<string>('cmd_supervisor_invoke_mcp_tool', {
        toolName,
        argumentsJson,
      });
      set({
        lastToolOutput: output,
        isBusy: false,
        statusMessage: `Инструмент «${toolName}» выполнен через Stdio MCP.`,
      });
      return output;
    } catch (err) {
      set({
        isBusy: false,
        error: `Ошибка вызова MCP-инструмента «${toolName}»: ${formatIpcError(err)}`,
      });
      return null;
    }
  },

  loadProcesses: async () => {
    if (inFlightLoads.has('processes')) {
      return;
    }
    inFlightLoads.add('processes');
    set({ isLoading: true, error: null });
    try {
      const processes = await invoke<SupervisedProcessInfo[]>('cmd_supervisor_get_processes');
      inFlightLoads.delete('processes');
      set({ processes, isLoading: inFlightLoads.size > 0 });
    } catch (err) {
      inFlightLoads.delete('processes');
      set({
        isLoading: inFlightLoads.size > 0,
        error: `Не удалось получить список процессов супервизора: ${formatIpcError(err)}`,
      });
    }
  },

  restartProcess: async (pid) => {
    if (get().isBusy) {
      return null;
    }
    set({ isBusy: true, error: null, statusMessage: null });
    try {
      const restarted = await invoke<SupervisedProcessInfo>('cmd_supervisor_restart_process', {
        pid,
      });
      set((state) => ({
        processes: state.processes.map((proc) => (proc.pid === pid ? restarted : proc)),
        isBusy: false,
        statusMessage: `Процесс «${restarted.name}» перезапущен (новый PID: ${restarted.pid}).`,
      }));
      return restarted;
    } catch (err) {
      const message = formatIpcError(err);
      const isCrashLoop = message.includes('ERR_CRASH_LOOP_BLOCKED');
      set((state) => ({
        processes: isCrashLoop
          ? state.processes.map((proc) =>
              proc.pid === pid ? { ...proc, status: 'crashLoopBlocked' } : proc,
            )
          : state.processes,
        isBusy: false,
        error: `Не удалось перезапустить процесс PID ${pid}: ${message}`,
      }));
      return null;
    }
  },

  killProcess: async (pid) => {
    if (get().isBusy) {
      return false;
    }
    set({ isBusy: true, error: null, statusMessage: null });
    try {
      await invoke<void>('cmd_supervisor_kill_process', { pid });
      set((state) => ({
        processes: state.processes.map((proc) =>
          proc.pid === pid ? { ...proc, status: 'stopped' } : proc,
        ),
        isBusy: false,
        statusMessage: `Процесс PID ${pid} завершён.`,
      }));
      return true;
    } catch (err) {
      set({
        isBusy: false,
        error: `Не удалось завершить процесс PID ${pid}: ${formatIpcError(err)}`,
      });
      return false;
    }
  },

  clearError: () => set({ error: null }),

  reset: () => {
    inFlightLoads.clear();
    set({ ...INITIAL_STATE });
  },
}));
