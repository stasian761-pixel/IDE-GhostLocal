import type React from 'react';
import { useCallback, useEffect, useRef } from 'react';
import { useAppStore } from '../../stores/appStore';
import { useTerminalStore } from '../../stores/terminalStore';
import { DebugReplConsole } from '../debugger/DebugReplConsole';
import { PtyTerminal } from './PtyTerminal';
import { SidecarLogsView } from './SidecarLogsView';
import { TerminalTabsHeader } from './TerminalTabsHeader';

export interface BottomPanelContainerProps {
  className?: string;
  defaultCwd?: string;
}

export const BottomPanelContainer: React.FC<BottomPanelContainerProps> = ({
  className = '',
  defaultCwd,
}) => {
  const isOpen = useTerminalStore((state) => state.isOpen);
  const panelHeight = useTerminalStore((state) => state.panelHeight);
  const isMaximized = useTerminalStore((state) => state.isMaximized);
  const sessions = useTerminalStore((state) => state.sessions);
  const activeSessionId = useTerminalStore((state) => state.activeSessionId);
  const setPanelHeight = useTerminalStore((state) => state.setPanelHeight);

  const isDraggingRef = useRef(false);
  const startYRef = useRef(0);
  const startHeightRef = useRef(0);

  const activeSession = sessions.find((s) => s.id === activeSessionId) || sessions[0];

  const handleMouseDown = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      isDraggingRef.current = true;
      startYRef.current = e.clientY;
      startHeightRef.current = panelHeight;
      document.body.style.cursor = 'row-resize';
      document.body.style.userSelect = 'none';
    },
    [panelHeight],
  );

  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (!isDraggingRef.current) return;
      const deltaY = startYRef.current - e.clientY;
      setPanelHeight(startHeightRef.current + deltaY);
    };

    const handleMouseUp = () => {
      if (!isDraggingRef.current) return;
      isDraggingRef.current = false;
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);

    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [setPanelHeight]);

  if (!isOpen) {
    return null;
  }

  const effectiveHeight = isMaximized ? '100%' : `${panelHeight}px`;

  return (
    <div
      style={{ height: effectiveHeight }}
      className={`relative flex flex-col border-t border-slate-800 bg-[#0E141C] text-slate-200 transition-[height] duration-75 ${
        isMaximized ? 'absolute inset-0 z-40' : ''
      } ${className}`}
    >
      {/* Draggable Splitter Handle */}
      {!isMaximized && (
        <button
          type="button"
          onMouseDown={handleMouseDown}
          onKeyDown={(e) => {
            if (e.key === 'ArrowUp') {
              e.preventDefault();
              setPanelHeight(panelHeight + 20);
            } else if (e.key === 'ArrowDown') {
              e.preventDefault();
              setPanelHeight(panelHeight - 20);
            }
          }}
          aria-label="Изменить высоту панели терминала"
          className="group absolute -top-1 left-0 right-0 h-2 cursor-row-resize z-10 flex items-center justify-center focus:outline-none focus-visible:ring-1 focus-visible:ring-[#5BF0B8] border-none bg-transparent p-0"
        >
          <span className="h-0.5 w-12 rounded-full bg-slate-700 transition-colors group-hover:bg-[#5BF0B8] group-hover:h-1" />
        </button>
      )}

      {/* Tabs Header */}
      <TerminalTabsHeader />

      {/* Active Tab Body */}
      <div className="flex-1 min-h-0 overflow-hidden relative">
        {activeSession ? (
          activeSession.type === 'sidecar_logs' ? (
            <SidecarLogsView />
          ) : activeSession.type === 'repl' ? (
            <DebugReplConsole projectId={useAppStore.getState().activeProjectId || 'default'} />
          ) : (
            <PtyTerminal
              key={activeSession.id}
              sessionId={activeSession.id}
              cwd={activeSession.cwd || defaultCwd}
            />
          )
        ) : (
          <div className="flex flex-1 items-center justify-center h-full text-xs text-slate-500">
            Нет активных сессий
          </div>
        )}
      </div>
    </div>
  );
};
