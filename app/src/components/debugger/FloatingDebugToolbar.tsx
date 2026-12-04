import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  GripHorizontal,
  Pause,
  Play,
  RotateCcw,
  Square,
} from 'lucide-react';
import type React from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useDebuggerStore } from '../../stores/debuggerStore';

interface FloatingDebugToolbarProps {
  projectId: string;
}

export const FloatingDebugToolbar: React.FC<FloatingDebugToolbarProps> = ({ projectId }) => {
  const sessionStatus = useDebuggerStore((s) => s.sessionStatus);
  const toolbarPos = useDebuggerStore((s) => s.toolbarPosition);
  const setToolbarPos = useDebuggerStore((s) => s.setToolbarPosition);
  const resume = useDebuggerStore((s) => s.resume);
  const pause = useDebuggerStore((s) => s.pause);
  const stepOver = useDebuggerStore((s) => s.stepOver);
  const stepInto = useDebuggerStore((s) => s.stepInto);
  const stepOut = useDebuggerStore((s) => s.stepOut);
  const stopSession = useDebuggerStore((s) => s.stopSession);

  const [isDragging, setIsDragging] = useState(false);
  const dragStartRef = useRef<{ mouseX: number; mouseY: number; posX: number; posY: number }>({
    mouseX: 0,
    mouseY: 0,
    posX: toolbarPos.x,
    posY: toolbarPos.y,
  });

  const onMouseDown = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      setIsDragging(true);
      dragStartRef.current = {
        mouseX: e.clientX,
        mouseY: e.clientY,
        posX: toolbarPos.x,
        posY: toolbarPos.y,
      };
    },
    [toolbarPos],
  );

  useEffect(() => {
    if (!isDragging) return;

    const onMouseMove = (e: MouseEvent) => {
      const dx = e.clientX - dragStartRef.current.mouseX;
      const dy = e.clientY - dragStartRef.current.mouseY;
      const nextX = Math.max(10, Math.min(window.innerWidth - 300, dragStartRef.current.posX + dx));
      const nextY = Math.max(40, Math.min(window.innerHeight - 80, dragStartRef.current.posY + dy));
      setToolbarPos({ x: nextX, y: nextY });
    };

    const onMouseUp = () => {
      setIsDragging(false);
    };

    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    return () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };
  }, [isDragging, setToolbarPos]);

  if (!sessionStatus.isActive) {
    return null;
  }

  const isPaused =
    sessionStatus.state === 'paused_on_breakpoint' ||
    sessionStatus.state === 'paused_on_step' ||
    sessionStatus.state === 'paused_on_exception';

  const locationText =
    sessionStatus.currentFile && sessionStatus.currentLine
      ? `${sessionStatus.currentFile.split('/').pop()}:${sessionStatus.currentLine}`
      : sessionStatus.state;

  return (
    <div
      role="toolbar"
      aria-label="Debugging Controls"
      style={{ left: `${toolbarPos.x}px`, top: `${toolbarPos.y}px` }}
      className="fixed z-50 flex items-center gap-1.5 px-3 py-1.5 bg-[#161F2E]/95 backdrop-blur-md border border-[#2D3F58] rounded-xl shadow-2xl text-[#E3EDF7] select-none"
    >
      <div
        onMouseDown={onMouseDown}
        className="cursor-move p-1 text-[#8A9EB5] hover:text-[#5BF0B8] transition-colors"
        aria-label="Перетащить панель отладки"
        title="Перетащить"
      >
        <GripHorizontal className="w-4 h-4" />
      </div>

      <div className="flex items-center gap-1 px-1 border-r border-[#2D3F58]">
        {isPaused ? (
          <button
            type="button"
            onClick={() => resume(projectId)}
            aria-label="Продолжить выполнение (F5)"
            title="Продолжить (F5)"
            className="p-2 min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg text-[#5BF0B8] hover:bg-[#5BF0B8]/15 focus-visible:ring-2 focus-visible:ring-[#5BF0B8] transition-colors"
          >
            <Play className="w-4 h-4 fill-current" />
          </button>
        ) : (
          <button
            type="button"
            onClick={() => pause(projectId)}
            aria-label="Приостановить (F6)"
            title="Пауза"
            className="p-2 min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg text-[#FACC15] hover:bg-[#FACC15]/15 focus-visible:ring-2 focus-visible:ring-[#FACC15] transition-colors"
          >
            <Pause className="w-4 h-4 fill-current" />
          </button>
        )}

        <button
          type="button"
          onClick={() => stepOver(projectId)}
          disabled={!isPaused}
          aria-label="Шаг с обходом (F10)"
          title="Шаг с обходом (F10)"
          className="p-2 min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg text-[#9B77F5] hover:bg-[#9B77F5]/15 disabled:opacity-40 disabled:hover:bg-transparent focus-visible:ring-2 focus-visible:ring-[#9B77F5] transition-colors"
        >
          <ArrowRight className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={() => stepInto(projectId)}
          disabled={!isPaused}
          aria-label="Шаг с заходом (F11)"
          title="Шаг с заходом (F11)"
          className="p-2 min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg text-[#9B77F5] hover:bg-[#9B77F5]/15 disabled:opacity-40 disabled:hover:bg-transparent focus-visible:ring-2 focus-visible:ring-[#9B77F5] transition-colors"
        >
          <ArrowDown className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={() => stepOut(projectId)}
          disabled={!isPaused}
          aria-label="Шаг с выходом (Shift+F11)"
          title="Шаг с выходом (Shift+F11)"
          className="p-2 min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg text-[#9B77F5] hover:bg-[#9B77F5]/15 disabled:opacity-40 disabled:hover:bg-transparent focus-visible:ring-2 focus-visible:ring-[#9B77F5] transition-colors"
        >
          <ArrowUp className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={() => resume(projectId)}
          aria-label="Перезапустить отладку"
          title="Перезапустить"
          className="p-2 min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg text-[#8A9EB5] hover:text-[#E3EDF7] hover:bg-[#2D3F58]/40 focus-visible:ring-2 focus-visible:ring-[#8A9EB5] transition-colors"
        >
          <RotateCcw className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={() => stopSession(projectId)}
          aria-label="Остановить отладку (Shift+F5)"
          title="Остановить (Shift+F5)"
          className="p-2 min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg text-[#F87171] hover:bg-[#F87171]/15 focus-visible:ring-2 focus-visible:ring-[#F87171] transition-colors"
        >
          <Square className="w-4 h-4 fill-current" />
        </button>
      </div>

      <div className="flex items-center gap-2 pl-2 pr-1 text-xs font-mono">
        <span
          className={`w-2 h-2 rounded-full ${
            isPaused ? 'bg-[#FACC15] animate-pulse' : 'bg-[#5BF0B8]'
          }`}
        />
        <span className="text-[#8A9EB5] truncate max-w-[140px]" title={locationText}>
          {locationText}
        </span>
      </div>
    </div>
  );
};
