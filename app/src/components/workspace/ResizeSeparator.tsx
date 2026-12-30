import type React from 'react';

export interface ResizeSeparatorProps {
  testId: string;
  ariaLabel: string;
  title?: string;
  valueNow: number;
  valueMin: number;
  valueMax?: number;
  isDragging: boolean;
  onMouseDown: (e: React.MouseEvent) => void;
  onKeyDown: (e: React.KeyboardEvent) => void;
  onDoubleClick?: () => void;
  className?: string;
  showGripIndicator?: boolean;
}

export const ResizeSeparator: React.FC<ResizeSeparatorProps> = ({
  testId,
  ariaLabel,
  title,
  valueNow,
  valueMin,
  valueMax,
  isDragging,
  onMouseDown,
  onKeyDown,
  onDoubleClick,
  className = 'w-1.5',
  showGripIndicator = false,
}) => {
  const activeBg = isDragging
    ? 'bg-[var(--primary)]/60'
    : 'bg-transparent hover:bg-[var(--primary)]/50';

  return (
    <div
      role="separator"
      tabIndex={0}
      aria-orientation="vertical"
      aria-label={ariaLabel}
      aria-valuenow={valueNow}
      aria-valuemin={valueMin}
      aria-valuemax={valueMax}
      title={title}
      data-testid={testId}
      onMouseDown={onMouseDown}
      onKeyDown={onKeyDown}
      onDoubleClick={onDoubleClick}
      className={`group relative flex shrink-0 cursor-col-resize items-center justify-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] ${activeBg} ${className}`}
    >
      {showGripIndicator && (
        <span
          aria-hidden="true"
          className={`h-12 w-0.5 rounded-full transition-colors ${
            isDragging
              ? 'bg-[var(--primary)]'
              : 'bg-[var(--border)]/70 group-hover:bg-[var(--primary)]'
          }`}
        />
      )}
    </div>
  );
};
