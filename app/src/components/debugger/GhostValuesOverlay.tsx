import type React from 'react';
import { useDebuggerStore } from '../../stores/debuggerStore';

interface GhostValuesOverlayProps {
  currentLine?: number;
}

export const GhostValuesOverlay: React.FC<GhostValuesOverlayProps> = ({ currentLine }) => {
  const sessionStatus = useDebuggerStore((s) => s.sessionStatus);
  const ghostValues = useDebuggerStore((s) => s.ghostValues);

  if (!sessionStatus.isActive || ghostValues.length === 0) {
    return null;
  }

  const activeLine = currentLine ?? sessionStatus.currentLine;
  const currentAnnotation = ghostValues.find((g) => g.lineNumber === activeLine) || ghostValues[0];

  if (!currentAnnotation) {
    return null;
  }

  return (
    <div
      role="note"
      aria-label="Инлайн-значения Ghost Values"
      className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-[#161F2E]/85 border border-[#5BF0B8]/30 text-[11px] font-mono text-[#8A9EB5] italic shadow select-none"
    >
      <span className="text-[#5BF0B8] not-italic">👻</span>
      <span className="truncate max-w-[320px]">{currentAnnotation.displayText}</span>
    </div>
  );
};
