import {
  Activity,
  ChevronDown,
  Maximize2,
  Minimize2,
  PlaySquare,
  Plus,
  TerminalSquare,
  X,
} from 'lucide-react';
import type React from 'react';
import { useState } from 'react';
import { useTerminalStore } from '../../stores/terminalStore';

export const TerminalTabsHeader: React.FC = () => {
  const sessions = useTerminalStore((state) => state.sessions);
  const activeSessionId = useTerminalStore((state) => state.activeSessionId);
  const isMaximized = useTerminalStore((state) => state.isMaximized);
  const setActiveSession = useTerminalStore((state) => state.setActiveSession);
  const closeSession = useTerminalStore((state) => state.closeSession);
  const createSession = useTerminalStore((state) => state.createSession);
  const toggleMaximize = useTerminalStore((state) => state.toggleMaximize);
  const closeTerminal = useTerminalStore((state) => state.closeTerminal);

  const [menuOpen, setMenuOpen] = useState(false);

  return (
    <div className="flex h-9 items-center justify-between border-b border-slate-800 bg-[#121922] px-2 select-none">
      {/* Sessions Tabs */}
      <div className="flex items-center gap-1 overflow-x-auto min-w-0 flex-1 h-full">
        {sessions.map((session) => {
          const isActive = session.id === activeSessionId;
          const isLogs = session.type === 'sidecar_logs';
          const isRepl = session.type === 'repl';

          return (
            <div
              key={session.id}
              onClick={() => setActiveSession(session.id)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  setActiveSession(session.id);
                }
              }}
              role="tab"
              aria-selected={isActive}
              tabIndex={0}
              className={`group flex items-center gap-2 h-7 px-2.5 rounded-t text-xs font-medium cursor-pointer transition-colors border-t-2 ${
                isActive
                  ? 'border-[#5BF0B8] bg-[#0E141C] text-slate-100'
                  : 'border-transparent text-slate-400 hover:text-slate-200 hover:bg-[#16202e]'
              }`}
            >
              {isLogs ? (
                <Activity className="h-3.5 w-3.5 text-[#9B77F5] shrink-0" />
              ) : isRepl ? (
                <PlaySquare className="h-3.5 w-3.5 text-[#5BF0B8] shrink-0" />
              ) : (
                <TerminalSquare className="h-3.5 w-3.5 text-[#5BF0B8] shrink-0" />
              )}

              <span className="truncate max-w-[120px]">{session.title}</span>

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  void closeSession(session.id);
                }}
                aria-label={`Закрыть вкладку ${session.title}`}
                className="rounded p-0.5 opacity-0 group-hover:opacity-100 hover:bg-slate-700 hover:text-rose-400 transition-opacity"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          );
        })}

        {/* Add Session Actions */}
        <div className="relative flex items-center ml-1">
          <button
            type="button"
            onClick={() => void createSession('terminal')}
            title="Новый терминал"
            aria-label="Создать новый терминал"
            className="flex h-6 w-6 items-center justify-center rounded text-slate-400 hover:text-[#5BF0B8] hover:bg-slate-800 transition-colors"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={() => setMenuOpen(!menuOpen)}
            title="Дополнительные опции"
            aria-label="Меню выбора типа терминала"
            className="flex h-6 w-4 items-center justify-center rounded text-slate-400 hover:text-slate-200 hover:bg-slate-800 transition-colors"
          >
            <ChevronDown className="h-3 w-3" />
          </button>

          {menuOpen && (
            <div
              className="absolute left-0 top-full mt-1 z-50 w-44 rounded-md border border-slate-700 bg-[#141b24] p-1 shadow-xl text-xs text-slate-200"
              onMouseLeave={() => setMenuOpen(false)}
            >
              <button
                type="button"
                onClick={() => {
                  void createSession('terminal');
                  setMenuOpen(false);
                }}
                className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left hover:bg-[#1a2330] hover:text-[#5BF0B8]"
              >
                <TerminalSquare className="h-3.5 w-3.5 text-[#5BF0B8]" />
                PowerShell / ConPTY
              </button>
              <button
                type="button"
                onClick={() => {
                  void createSession('repl', 'Debug REPL');
                  setMenuOpen(false);
                }}
                className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left hover:bg-[#1a2330] hover:text-[#5BF0B8]"
              >
                <PlaySquare className="h-3.5 w-3.5 text-[#5BF0B8]" />
                Debug REPL консоль
              </button>
              <button
                type="button"
                onClick={() => {
                  void createSession('sidecar_logs');
                  setMenuOpen(false);
                }}
                className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left hover:bg-[#1a2330] hover:text-[#9B77F5]"
              >
                <Activity className="h-3.5 w-3.5 text-[#9B77F5]" />
                Логи Sidecar (llama)
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Panel Window Controls */}
      <div className="flex items-center gap-1 pl-2">
        <button
          type="button"
          onClick={toggleMaximize}
          title={isMaximized ? 'Восстановить размер' : 'Развернуть на весь экран'}
          aria-label={isMaximized ? 'Восстановить размер терминала' : 'Развернуть панель терминала'}
          className="flex h-6 w-6 items-center justify-center rounded text-slate-400 hover:text-slate-200 hover:bg-slate-800 transition-colors"
        >
          {isMaximized ? (
            <Minimize2 className="h-3.5 w-3.5" />
          ) : (
            <Maximize2 className="h-3.5 w-3.5" />
          )}
        </button>

        <button
          type="button"
          onClick={closeTerminal}
          title="Скрыть терминал (Ctrl+`)"
          aria-label="Скрыть панель терминала"
          className="flex h-6 w-6 items-center justify-center rounded text-slate-400 hover:text-rose-400 hover:bg-slate-800 transition-colors"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
};
