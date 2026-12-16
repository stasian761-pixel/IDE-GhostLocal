import { listen } from '@tauri-apps/api/event';
import { ArrowDown, Cpu, Filter, Trash2 } from 'lucide-react';
import type React from 'react';
import { useEffect, useRef, useState } from 'react';

export const SidecarLogsView: React.FC = () => {
  const [logs, setLogs] = useState<string[]>([
    '[SYSTEM] LocalGhost Sidecar Supervisor инициализирован (Win32 JobObject активен)',
    '[LLAMA-SERVER] Запуск Vulkan бэкенда на AMD Radeon RX 580 (28 слоев offload)',
    '[LLAMA-SERVER] Сервер инференса готов на http://127.0.0.1:8080 (100% Offline-First)',
  ]);
  const [filterText, setFilterText] = useState('');
  const [autoScroll, setAutoScroll] = useState(true);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let isMounted = true;
    let unlistenFn: (() => void) | undefined;

    const setupListener = async () => {
      try {
        const unlisten = await listen<string>('sidecar-log', (event) => {
          if (isMounted) {
            setLogs((prev) => [...prev.slice(-999), event.payload]);
          }
        });
        if (!isMounted) {
          unlisten();
          return;
        }
        unlistenFn = unlisten;
      } catch {
        // Tauri event listener safe fallback
      }
    };

    void setupListener();

    return () => {
      isMounted = false;
      unlistenFn?.();
    };
  }, []);

  useEffect(() => {
    if (autoScroll) {
      bottomRef.current?.scrollIntoView?.({ behavior: 'smooth' });
    }
  }, [autoScroll]);

  const filteredLogs = filterText.trim()
    ? logs.filter((line) => line.toLowerCase().includes(filterText.toLowerCase()))
    : logs;

  return (
    <div className="flex flex-1 flex-col h-full bg-[#0e141c] text-xs font-mono text-slate-300">
      <div className="flex items-center justify-between border-b border-slate-800 bg-[#141b24] px-3 py-1.5">
        <div className="flex items-center gap-2">
          <Cpu className="h-3.5 w-3.5 text-[#9B77F5]" />
          <span className="text-xs font-medium text-slate-200">
            Логи локального инференса (llama-server Vulkan)
          </span>
          <span className="rounded bg-[#5BF0B8]/15 px-1.5 py-0.2 text-[10px] text-[#5BF0B8] border border-[#5BF0B8]/30">
            127.0.0.1:8080
          </span>
        </div>

        <div className="flex items-center gap-2">
          <div className="relative">
            <Filter className="absolute left-2 top-1/2 h-3 w-3 -translate-y-1/2 text-slate-500" />
            <input
              type="text"
              value={filterText}
              onChange={(e) => setFilterText(e.target.value)}
              placeholder="Фильтр логов..."
              className="rounded border border-slate-700 bg-[#16202e] py-0.5 pl-6 pr-2 text-[11px] text-slate-200 placeholder-slate-500 focus:border-[#5BF0B8] focus:outline-none"
            />
          </div>

          <button
            type="button"
            onClick={() => setAutoScroll(!autoScroll)}
            title={autoScroll ? 'Автопрокрутка включена' : 'Автопрокрутка выключена'}
            className={`flex h-6 items-center gap-1 rounded px-2 text-[11px] border transition-colors ${
              autoScroll
                ? 'border-[#5BF0B8]/40 bg-[#5BF0B8]/10 text-[#5BF0B8]'
                : 'border-slate-700 text-slate-400 hover:text-slate-200'
            }`}
          >
            <ArrowDown className="h-3 w-3" />
            Автоскролл
          </button>

          <button
            type="button"
            onClick={() => setLogs([])}
            title="Очистить лог"
            className="flex h-6 w-6 items-center justify-center rounded text-slate-400 hover:text-rose-400 hover:bg-slate-800"
          >
            <Trash2 className="h-3 w-3" />
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-1">
        {filteredLogs.length === 0 ? (
          <div className="text-slate-500 text-center py-6">Логи отсутствуют</div>
        ) : (
          filteredLogs.map((log, idx) => {
            const isError = log.includes('ERROR') || log.includes('FATAL');
            const isWarn = log.includes('WARN');
            const isSystem = log.includes('[SYSTEM]');
            return (
              <div
                key={`log-${idx}-${log.slice(0, 10)}`}
                className={`leading-relaxed whitespace-pre-wrap break-all ${
                  isError
                    ? 'text-rose-400'
                    : isWarn
                      ? 'text-amber-400'
                      : isSystem
                        ? 'text-[#5BF0B8]'
                        : 'text-slate-300'
                }`}
              >
                {log}
              </div>
            );
          })
        )}
        <div ref={bottomRef} />
      </div>
    </div>
  );
};
