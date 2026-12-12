import { Loader2, Play, Plus, ShieldCheck, Terminal } from 'lucide-react';
import type React from 'react';
import { useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import type {
  McpServerRecord,
  McpToolDefinition,
  RegisterMcpServerRequest,
} from '../../core/ipc/mcpSupervisorTypes';
import { useMcpSupervisorStore } from '../../stores/mcpSupervisorStore';

function parseArgsList(raw: string): string[] {
  return raw
    .split(/\s+/)
    .map((part) => part.trim())
    .filter(Boolean);
}

const McpServerCard: React.FC<{
  server: McpServerRecord;
  onSelectTool: (toolName: string) => void;
}> = ({ server, onSelectTool }) => (
  <li className="space-y-3 rounded-xl border border-[var(--border)] bg-[var(--card)] p-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <Terminal className="h-4 w-4 text-[var(--primary)]" />
        <span className="text-sm font-semibold text-[var(--foreground)]">{server.name}</span>
        <span className="inline-flex items-center gap-1 rounded-md bg-[var(--primary)]/15 px-2 py-0.5 text-[11px] font-medium text-[var(--primary)]">
          <ShieldCheck className="h-3 w-3" />
          <span>Stdio Only — Air-Gapped</span>
        </span>
      </div>
      <span
        className={`rounded px-2 py-0.5 text-[11px] font-medium ${
          server.isActive
            ? 'bg-[var(--primary)]/15 text-[var(--primary)]'
            : 'bg-[var(--muted)] text-[var(--muted-foreground)]'
        }`}
      >
        {server.isActive ? 'Активен' : 'Остановлен'}
      </span>
    </div>

    <div className="rounded-lg bg-[var(--background)] px-3 py-1.5 font-mono text-[11px] text-[var(--muted-foreground)]">
      {server.command} {server.args.join(' ')}
    </div>

    {server.tools.length === 0 ? (
      <p className="text-xs text-[var(--muted-foreground)]">
        Инструменты не объявлены для этого MCP-сервера.
      </p>
    ) : (
      <ul className="space-y-2" aria-label={`Инструменты сервера ${server.name}`}>
        {server.tools.map((tool) => (
          <li
            key={tool.id}
            className="rounded-lg border border-[var(--border)] bg-[var(--background)] p-3"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-xs font-semibold text-[var(--foreground)]">
                {tool.toolName}
              </span>
              <button
                type="button"
                onClick={() => onSelectTool(tool.toolName)}
                className="rounded-md border border-[var(--border)] bg-[var(--card)] px-2 py-0.5 text-[11px] text-[var(--foreground)] hover:bg-[var(--muted)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
              >
                Выбрать для теста
              </button>
            </div>
            {tool.description && (
              <p className="mt-1 text-xs text-[var(--muted-foreground)]">{tool.description}</p>
            )}
            <pre className="mt-2 overflow-x-auto rounded bg-[var(--card)] p-2 font-mono text-[10px] text-[var(--muted-foreground)]">
              {JSON.stringify(tool.parametersSchema, null, 2)}
            </pre>
          </li>
        ))}
      </ul>
    )}
  </li>
);

const RegisterMcpServerForm: React.FC<{
  isBusy: boolean;
  onRegister: (req: RegisterMcpServerRequest) => Promise<McpServerRecord | null>;
}> = ({ isBusy, onRegister }) => {
  const [name, setName] = useState('');
  const [command, setCommand] = useState('');
  const [argsRaw, setArgsRaw] = useState('');
  const [toolName, setToolName] = useState('');
  const [toolDescription, setToolDescription] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!name.trim() || !command.trim()) {
      setFormError('Укажите название и локальную команду запуска Stdio MCP-сервера.');
      return;
    }
    setFormError(null);
    const tools: McpToolDefinition[] = toolName.trim()
      ? [
          {
            id: '',
            serverId: '',
            toolName: toolName.trim(),
            description: toolDescription.trim(),
            parametersSchema: { type: 'object', properties: {} },
            isEnabled: true,
          },
        ]
      : [];

    const created = await onRegister({
      name: name.trim(),
      transportType: 'stdio',
      command: command.trim(),
      args: parseArgsList(argsRaw),
      env: {},
      tools,
    });
    if (created) {
      setName('');
      setCommand('');
      setArgsRaw('');
      setToolName('');
      setToolDescription('');
    }
  };

  return (
    <form
      onSubmit={(e) => void handleSubmit(e)}
      className="space-y-3 rounded-xl border border-[var(--border)] bg-[var(--card)] p-4"
    >
      <div className="flex items-center gap-2 text-xs font-semibold text-[var(--foreground)]">
        <Plus className="h-4 w-4 text-[var(--primary)]" />
        <span>Регистрация локального Stdio MCP-сервера</span>
      </div>

      {formError && (
        <div
          role="alert"
          className="rounded-lg border border-[var(--destructive)]/40 bg-[var(--destructive)]/10 px-3 py-2 text-xs text-[var(--destructive)]"
        >
          {formError}
        </div>
      )}

      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        <label className="space-y-1 text-[11px] text-[var(--muted-foreground)]">
          <span>Название сервера</span>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Локальный SQLite MCP"
            className="h-8 w-full rounded-lg border border-[var(--input)] bg-[var(--background)] px-2.5 text-xs text-[var(--foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
          />
        </label>

        <label className="space-y-1 text-[11px] text-[var(--muted-foreground)]">
          <span>Исполняемый файл (Stdio)</span>
          <input
            type="text"
            value={command}
            onChange={(e) => setCommand(e.target.value)}
            placeholder="node"
            className="h-8 w-full rounded-lg border border-[var(--input)] bg-[var(--background)] px-2.5 font-mono text-xs text-[var(--foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
          />
        </label>

        <label className="space-y-1 text-[11px] text-[var(--muted-foreground)]">
          <span>Аргументы (через пробел)</span>
          <input
            type="text"
            value={argsRaw}
            onChange={(e) => setArgsRaw(e.target.value)}
            placeholder="mcp-server.js --readonly"
            className="h-8 w-full rounded-lg border border-[var(--input)] bg-[var(--background)] px-2.5 font-mono text-xs text-[var(--foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
          />
        </label>
      </div>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <label className="space-y-1 text-[11px] text-[var(--muted-foreground)]">
          <span>Имя инструмента (необязательно)</span>
          <input
            type="text"
            value={toolName}
            onChange={(e) => setToolName(e.target.value)}
            placeholder="read_schema"
            className="h-8 w-full rounded-lg border border-[var(--input)] bg-[var(--background)] px-2.5 font-mono text-xs text-[var(--foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
          />
        </label>

        <label className="space-y-1 text-[11px] text-[var(--muted-foreground)]">
          <span>Описание инструмента</span>
          <input
            type="text"
            value={toolDescription}
            onChange={(e) => setToolDescription(e.target.value)}
            placeholder="Возвращает схему таблиц локальной БД"
            className="h-8 w-full rounded-lg border border-[var(--input)] bg-[var(--background)] px-2.5 text-xs text-[var(--foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
          />
        </label>
      </div>

      <div className="flex justify-end">
        <button
          type="submit"
          disabled={isBusy}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--primary)] px-3 text-xs font-semibold text-[var(--primary-foreground)] hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] disabled:opacity-50"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>Зарегистрировать Stdio MCP</span>
        </button>
      </div>
    </form>
  );
};

const McpToolTestForm: React.FC<{
  toolName: string;
  isBusy: boolean;
  lastToolOutput: string | null;
  onToolNameChange: (value: string) => void;
  onInvoke: (toolName: string, argumentsJson: string) => Promise<string | null>;
}> = ({ toolName, isBusy, lastToolOutput, onToolNameChange, onInvoke }) => {
  const [argumentsJson, setArgumentsJson] = useState('{}');
  const [jsonError, setJsonError] = useState<string | null>(null);

  const handleInvoke = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!toolName.trim()) {
      setJsonError('Укажите имя инструмента для вызова.');
      return;
    }
    try {
      JSON.parse(argumentsJson);
    } catch {
      setJsonError('Аргументы должны быть корректным JSON-объектом.');
      return;
    }
    setJsonError(null);
    await onInvoke(toolName.trim(), argumentsJson);
  };

  return (
    <form
      onSubmit={(e) => void handleInvoke(e)}
      className="space-y-3 rounded-xl border border-[var(--border)] bg-[var(--card)] p-4"
    >
      <div className="flex items-center gap-2 text-xs font-semibold text-[var(--foreground)]">
        <Play className="h-4 w-4 text-[var(--accent)]" />
        <span>Тестовый вызов Stdio MCP-инструмента (JSON-RPC 2.0, таймаут 10 с)</span>
      </div>

      {jsonError && (
        <div
          role="alert"
          className="rounded-lg border border-[var(--destructive)]/40 bg-[var(--destructive)]/10 px-3 py-2 text-xs text-[var(--destructive)]"
        >
          {jsonError}
        </div>
      )}

      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        <label className="space-y-1 text-[11px] text-[var(--muted-foreground)]">
          <span>Имя инструмента</span>
          <input
            type="text"
            value={toolName}
            onChange={(e) => onToolNameChange(e.target.value)}
            placeholder="read_schema"
            className="h-8 w-full rounded-lg border border-[var(--input)] bg-[var(--background)] px-2.5 font-mono text-xs text-[var(--foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
          />
        </label>

        <label className="space-y-1 text-[11px] text-[var(--muted-foreground)] md:col-span-2">
          <span>Аргументы (JSON)</span>
          <input
            type="text"
            value={argumentsJson}
            onChange={(e) => setArgumentsJson(e.target.value)}
            placeholder='{"table": "projects"}'
            className="h-8 w-full rounded-lg border border-[var(--input)] bg-[var(--background)] px-2.5 font-mono text-xs text-[var(--foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
          />
        </label>
      </div>

      <div className="flex justify-end">
        <button
          type="submit"
          disabled={isBusy}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 text-xs font-semibold text-[var(--foreground)] hover:bg-[var(--muted)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] disabled:opacity-50"
        >
          <Play className="h-3.5 w-3.5 text-[var(--primary)]" />
          <span>Выполнить инструмент</span>
        </button>
      </div>

      {lastToolOutput !== null && (
        <div className="space-y-1">
          <p className="text-[11px] font-medium text-[var(--muted-foreground)]">Ответ MCP:</p>
          <pre
            aria-label="Результат вызова MCP-инструмента"
            className="max-h-36 overflow-auto rounded-lg border border-[var(--border)] bg-[var(--background)] p-2.5 font-mono text-[11px] text-[var(--foreground)]"
          >
            {lastToolOutput}
          </pre>
        </div>
      )}
    </form>
  );
};

export const McpToolsInspector: React.FC = () => {
  const { mcpServers, isLoading, isBusy, lastToolOutput } = useMcpSupervisorStore(
    useShallow((s) => ({
      mcpServers: s.mcpServers,
      isLoading: s.isLoading,
      isBusy: s.isBusy,
      lastToolOutput: s.lastToolOutput,
    })),
  );
  const registerMcpServer = useMcpSupervisorStore((s) => s.registerMcpServer);
  const invokeMcpTool = useMcpSupervisorStore((s) => s.invokeMcpTool);
  const [selectedToolName, setSelectedToolName] = useState('');

  return (
    <div className="flex h-full flex-col gap-4 overflow-y-auto p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-[var(--foreground)]">
            Инспектор локальных MCP-серверов и инструментов
          </h3>
          <p className="text-xs text-[var(--muted-foreground)]">
            Air-Gapped Shield разрешает только локальный транспорт stdin/stdout (HTTP и SSE
            заблокированы).
          </p>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--primary)]/15 px-2.5 py-1 text-xs font-medium text-[var(--primary)]">
          <ShieldCheck className="h-3.5 w-3.5" />
          <span>Stdio Only — Air-Gapped</span>
        </span>
      </div>

      <RegisterMcpServerForm isBusy={isBusy} onRegister={registerMcpServer} />

      <McpToolTestForm
        toolName={selectedToolName}
        isBusy={isBusy}
        lastToolOutput={lastToolOutput}
        onToolNameChange={setSelectedToolName}
        onInvoke={invokeMcpTool}
      />

      {isLoading ? (
        <div
          role="status"
          className="flex items-center justify-center gap-2 py-8 text-xs text-[var(--muted-foreground)]"
        >
          <Loader2 className="h-4 w-4 animate-spin text-[var(--primary)]" />
          <span>Загрузка локальных MCP-серверов...</span>
        </div>
      ) : mcpServers.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[var(--border)] p-8 text-center text-xs text-[var(--muted-foreground)]">
          Локальные Stdio MCP-серверы пока не зарегистрированы.
        </div>
      ) : (
        <ul className="space-y-3" aria-label="Список MCP-серверов">
          {mcpServers.map((server) => (
            <McpServerCard key={server.id} server={server} onSelectTool={setSelectedToolName} />
          ))}
        </ul>
      )}
    </div>
  );
};
