import type React from 'react';
import { useMemo, useState } from 'react';
import type { AgentMessage } from '../../core/ipc/types';
import { extractThinkingAndMainContent, sanitizeToolTagsForDisplay } from './thinkingParser';

export interface ChatCheckpointBarProps {
  messages: AgentMessage[];
  activeCheckpointId: string | null;
  onSelectCheckpoint: (msgId: string) => void;
}

interface CheckpointSummary {
  id: string;
  stepNumber: number;
  prompt: string;
  replyPreview: string;
  timestamp: number;
}

function formatExactClock(ts: number): string {
  const d = new Date(ts);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function findTurnReply(messages: AgentMessage[], userIndex: number): AgentMessage | undefined {
  for (let i = userIndex + 1; i < messages.length; i += 1) {
    if (messages[i].role === 'user') break;
    if (messages[i].role === 'assistant' || messages[i].role === 'coder') {
      return messages[i];
    }
  }
  return undefined;
}

function buildCheckpoints(messages: AgentMessage[]): CheckpointSummary[] {
  return messages
    .map((msg, idx) => ({ msg, idx }))
    .filter((entry) => entry.msg.role === 'user')
    .map((entry, cpIndex) => {
      const nextAssistant = findTurnReply(messages, entry.idx);
      const cleanedReply = nextAssistant
        ? sanitizeToolTagsForDisplay(
            extractThinkingAndMainContent(nextAssistant.content, false).mainContent,
          )
        : '';
      return {
        id: entry.msg.id,
        stepNumber: cpIndex + 1,
        prompt: entry.msg.content,
        replyPreview: cleanedReply.slice(0, 140),
        timestamp: entry.msg.timestamp,
      };
    });
}

function getDotClassName(isActive: boolean, isOlderCompact: boolean): string {
  const base =
    'rounded-full transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] focus-visible:ring-offset-1 focus-visible:ring-offset-[var(--card)]';
  if (isActive) {
    return `${base} h-2 w-2 bg-[var(--primary)] shadow-xs scale-110`;
  }
  if (isOlderCompact) {
    return `${base} h-1.5 w-1 bg-[var(--muted-foreground)]/35 hover:bg-[var(--foreground)]/70`;
  }
  return `${base} h-1.5 w-1.5 bg-[var(--muted-foreground)]/45 hover:bg-[var(--foreground)]/80 hover:scale-125`;
}

const CheckpointTooltip: React.FC<{ checkpoint: CheckpointSummary; total: number }> = ({
  checkpoint,
  total,
}) => (
  <div
    role="tooltip"
    className="pointer-events-none absolute left-1/2 top-full mt-2 -translate-x-1/2 z-50 w-64 rounded-xl border border-[var(--border)] bg-[var(--card)]/95 p-3 shadow-xl backdrop-blur-md text-left"
  >
    <div className="text-xs font-semibold text-[var(--foreground)] line-clamp-2 leading-snug">
      {checkpoint.prompt}
    </div>
    {checkpoint.replyPreview && (
      <div className="mt-1.5 text-[11px] text-[var(--muted-foreground)] line-clamp-3 leading-relaxed">
        {checkpoint.replyPreview}
      </div>
    )}
    <div className="mt-2 flex items-center justify-between text-[10px] font-mono text-[var(--muted-foreground)]/80 border-t border-[var(--border)]/60 pt-1.5">
      <span>
        Шаг {checkpoint.stepNumber} из {total}
      </span>
      <span>{formatExactClock(checkpoint.timestamp)}</span>
    </div>
  </div>
);

export const ChatCheckpointBar: React.FC<ChatCheckpointBarProps> = ({
  messages,
  activeCheckpointId,
  onSelectCheckpoint,
}) => {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const checkpoints = useMemo(() => buildCheckpoints(messages), [messages]);

  if (checkpoints.length === 0) return null;

  return (
    <div
      role="navigation"
      aria-label="Навигация по контрольным точкам диалога"
      data-testid="chat-checkpoint-bar"
      className="ml-2 flex items-center gap-1.5 rounded-full border border-[var(--border)]/70 bg-[var(--background)]/70 px-2.5 py-1 select-none shrink-0"
    >
      {checkpoints.map((cp, i) => {
        const isActive =
          activeCheckpointId === cp.id || (!activeCheckpointId && i === checkpoints.length - 1);
        const isOlderCompact = checkpoints.length > 10 && i < checkpoints.length - 10;

        return (
          <div
            key={cp.id}
            className="relative flex items-center justify-center"
            onMouseEnter={() => setHoveredIdx(i)}
            onMouseLeave={() => setHoveredIdx((prev) => (prev === i ? null : prev))}
          >
            <button
              type="button"
              onClick={() => onSelectCheckpoint(cp.id)}
              onFocus={() => setHoveredIdx(i)}
              onBlur={() => setHoveredIdx((prev) => (prev === i ? null : prev))}
              aria-current={isActive ? 'step' : undefined}
              aria-label={`Перейти к шагу ${cp.stepNumber}: ${cp.prompt.slice(0, 40)}`}
              className={getDotClassName(isActive, isOlderCompact)}
            />
            {hoveredIdx === i && <CheckpointTooltip checkpoint={cp} total={checkpoints.length} />}
          </div>
        );
      })}
    </div>
  );
};
