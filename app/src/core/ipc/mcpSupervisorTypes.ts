export type PluginManagerSection = 'extensions' | 'aiSkills' | 'mcpTools' | 'supervisor';

export type AiSkillTargetAgent = 'coder' | 'reviewer' | 'both';

export type SupervisedProcessType = 'lsp' | 'dap' | 'mcp';

export type SupervisedProcessStatus = 'running' | 'crashed' | 'crashLoopBlocked' | 'stopped';

export type JsonValue =
  | string
  | number
  | boolean
  | null
  | JsonValue[]
  | { [key: string]: JsonValue };

export const MAX_AI_SKILL_TOKENS_BUDGET = 2000;
export const LSP_JOB_MEMORY_LIMIT_MB = 2048;
export const AUX_JOB_MEMORY_LIMIT_MB = 1024;

export interface AiSkillRecord {
  id: string;
  name: string;
  triggerSymbol: string;
  targetAgent: AiSkillTargetAgent;
  systemPrompt: string;
  rules: string[];
  maxTokensBudget: number;
  isEnabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface UpsertAiSkillRequest {
  id?: string | null;
  name: string;
  triggerSymbol: string;
  targetAgent: AiSkillTargetAgent;
  systemPrompt: string;
  rules: string[];
  maxTokensBudget: number;
  isEnabled?: boolean | null;
}

export interface McpToolDefinition {
  id: string;
  serverId: string;
  toolName: string;
  description: string;
  parametersSchema: JsonValue;
  isEnabled: boolean;
}

export interface McpServerRecord {
  id: string;
  name: string;
  transportType: string;
  command: string;
  args: string[];
  env: Record<string, string>;
  isActive: boolean;
  pid: number | null;
  tools: McpToolDefinition[];
}

export interface RegisterMcpServerRequest {
  serverId?: string | null;
  name: string;
  transportType?: string | null;
  command: string;
  args: string[];
  env: Record<string, string>;
  tools?: McpToolDefinition[] | null;
}

export interface SupervisedProcessInfo {
  pid: number;
  name: string;
  processType: SupervisedProcessType;
  memoryRssMb: number;
  memoryLimitMb: number;
  cpuPercent: number;
  uptimeSeconds: number;
  restartCount: number;
  status: SupervisedProcessStatus;
}
