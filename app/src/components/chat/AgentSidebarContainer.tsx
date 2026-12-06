import { listen } from '@tauri-apps/api/event';
import { BookOpen, Bot, ChevronRight, Trash2 } from 'lucide-react';
import type React from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useChatStore } from '../../stores/chatStore';
import { useTelemetryStore } from '../../stores/telemetryStore';
import { useWorkspaceStore } from '../../stores/workspaceStore';
import { AgentMessagesFeed } from './AgentMessagesFeed';
import { ChatInputArea } from './ChatInputArea';
import { SubagentStatusBadge } from './SubagentStatusBadge';

export const AgentSidebarContainer: React.FC = () => {
  const isSidebarOpen = useChatStore((state) => state.isSidebarOpen);
  const sidebarWidth = useChatStore((state) => state.sidebarWidth);
  const toggleSidebar = useChatStore((state) => state.toggleSidebar);
  const setSidebarWidth = useChatStore((state) => state.setSidebarWidth);
  const clearChat = useChatStore((state) => state.clearChat);
  const openRulesViewer = useTelemetryStore((state) => state.openRulesViewer);

  const messages = useChatStore((state) => state.messages);
  const pipelineStatus = useChatStore((state) => state.pipelineStatus);
  const currentIteration = useChatStore((state) => state.currentIteration);
  const activeTestReport = useChatStore((state) => state.activeTestReport);

  const [isResizing, setIsResizing] = useState(false);
  const startXRef = useRef(0);
  const startWidthRef = useRef(sidebarWidth);

  // Global hotkey: Ctrl+J / Ctrl+О to toggle sidebar
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey && (e.key === 'j' || e.key === 'J' || e.key === 'о' || e.key === 'О')) {
        e.preventDefault();
        toggleSidebar();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [toggleSidebar]);

  // Auto-refresh File Explorer and open newly created files when Turbo agent writes to disk
  useEffect(() => {
    let active = true;
    let unlistenFn: (() => void) | null = null;
    if (typeof listen === 'function') {
      void Promise.resolve(
        listen<string[]>('workspace:files-changed', (event) => {
          if (!active) return;
          const paths = Array.isArray(event.payload) ? event.payload : [];
          const ws = useWorkspaceStore.getState();
          void ws.loadDirectoryTree();
          if (paths.length > 0 && paths[0]) {
            void ws.openFile(paths[0]);
          }
        }),
      )
        .then((fn) => {
          if (typeof fn !== 'function') return;
          if (active) {
            unlistenFn = fn;
          } else {
            fn();
          }
        })
        .catch(() => {
          // Ignore in pure jsdom unit tests without Tauri runtime
        });
    }
    return () => {
      active = false;
      if (unlistenFn) unlistenFn();
    };
  }, []);

  // Drag Resizer implementation
  const startResizing = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      setIsResizing(true);
      startXRef.current = e.clientX;
      startWidthRef.current = sidebarWidth;
    },
    [sidebarWidth],
  );

  useEffect(() => {
    if (!isResizing) return;

    const handleMouseMove = (e: MouseEvent) => {
      // Dragging left increases width, dragging right decreases width
      const delta = startXRef.current - e.clientX;
      setSidebarWidth(startWidthRef.current + delta);
    };

    const handleMouseUp = () => {
      setIsResizing(false);
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);

    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [isResizing, setSidebarWidth]);

  if (!isSidebarOpen) return null;

  return (
    <aside
      aria-label="Боковая панель AI-ассистента и автономного конвейера"
      style={{ width: `${sidebarWidth}px` }}
      className="relative flex h-full shrink-0 flex-col border-l border-[#1E293B] bg-[#0E141C] text-[#E2E8F0] select-none overflow-hidden min-w-0"
    >
      {/* Drag Splitter on the left border */}
      <div
        role="separator"
        tabIndex={0}
        aria-orientation="vertical"
        aria-valuenow={sidebarWidth}
        aria-valuemin={280}
        aria-valuemax={800}
        aria-label="Изменить размер боковой панели"
        onMouseDown={startResizing}
        className={`absolute -left-1 top-0 z-30 h-full w-2 cursor-ew-resize hover:bg-[#5BF0B8]/40 transition-colors ${
          isResizing ? 'bg-[#5BF0B8] w-2' : ''
        }`}
      />

      {/* Header bar */}
      <div className="flex h-10 w-full items-center justify-between border-b border-[#1E293B] bg-[#141B24] px-3 text-xs">
        <div className="flex items-center gap-2 font-semibold">
          <Bot className="h-4 w-4 text-[#9B77F5]" />
          <span>AI-ассистент</span>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={openRulesViewer}
            title="База знаний правил (@rules)"
            aria-label="Открыть базу знаний правил @rules"
            className="flex h-6 w-6 items-center justify-center rounded text-[#94A3B8] hover:bg-[#1E293B] hover:text-[#9B77F5] transition-colors"
          >
            <BookOpen className="h-3.5 w-3.5" />
          </button>

          {messages.length > 0 && (
            <button
              type="button"
              onClick={clearChat}
              title="Очистить историю чата"
              aria-label="Очистить историю чата"
              className="flex h-6 w-6 items-center justify-center rounded text-[#94A3B8] hover:bg-[#1E293B] hover:text-[#F87171] transition-colors"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}

          <button
            type="button"
            onClick={toggleSidebar}
            title="Свернуть боковую панель (Ctrl+J)"
            aria-label="Свернуть боковую панель (Ctrl+J)"
            className="flex h-6 w-6 items-center justify-center rounded text-[#94A3B8] hover:bg-[#1E293B] hover:text-[#E2E8F0] transition-colors"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Active Pipeline Status Banner */}
      <div className="px-3 pt-2">
        <SubagentStatusBadge
          status={pipelineStatus}
          iteration={currentIteration}
          testReport={activeTestReport}
        />
      </div>

      {/* Feed Area */}
      <AgentMessagesFeed messages={messages} />

      {/* Input Area */}
      <ChatInputArea />
    </aside>
  );
};
