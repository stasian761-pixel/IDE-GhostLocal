import type React from 'react';

export const LANE_COLORS = [
  '#5bf0b8', // Mint (Primary)
  '#9b77f5', // Purple
  '#38bdf8', // Sky Blue
  '#f59e0b', // Amber
  '#ec4899', // Pink
  '#a855f7', // Violet
  '#10b981', // Emerald
  '#f43f5e', // Rose
];

export function getLaneColor(laneIndex: number): string {
  return LANE_COLORS[laneIndex % LANE_COLORS.length];
}

interface CommitGraphCanvasProps {
  laneIndex: number;
  passesThrough: number[];
  isHead: boolean;
  parentLanes?: number[];
  rowHeight?: number;
  laneWidth?: number;
}

export const CommitGraphCanvas: React.FC<CommitGraphCanvasProps> = ({
  laneIndex,
  passesThrough,
  isHead,
  parentLanes = [],
  rowHeight = 32,
  laneWidth = 14,
}) => {
  const maxLane = Math.max(
    laneIndex,
    passesThrough.length > 0 ? Math.max(...passesThrough) : 0,
    parentLanes.length > 0 ? Math.max(...parentLanes) : 0,
    1,
  );

  const totalWidth = (maxLane + 1) * laneWidth + 12;
  const currentX = laneIndex * laneWidth + 8;
  const centerY = rowHeight / 2;
  const color = getLaneColor(laneIndex);

  return (
    <svg
      width={totalWidth}
      height={rowHeight}
      className="shrink-0 overflow-visible"
      aria-hidden="true"
    >
      {/* 1. Transit pass-through lines */}
      {passesThrough.map((transitLane) => {
        const transitX = transitLane * laneWidth + 8;
        const transitColor = getLaneColor(transitLane);
        return (
          <line
            key={`transit-${transitLane}`}
            x1={transitX}
            y1={0}
            x2={transitX}
            y2={rowHeight}
            stroke={transitColor}
            strokeWidth={1.5}
            strokeOpacity={0.4}
          />
        );
      })}

      {/* 2. Primary commit line (top half to center, center to bottom) */}
      <line
        x1={currentX}
        y1={0}
        x2={currentX}
        y2={rowHeight}
        stroke={color}
        strokeWidth={2}
        strokeLinecap="round"
      />

      {/* 3. Merge connection curves if multiple parents */}
      {parentLanes
        .filter((p) => p !== laneIndex)
        .map((parentLane) => {
          const parentX = parentLane * laneWidth + 8;
          const parentColor = getLaneColor(parentLane);
          const controlY = centerY + (rowHeight - centerY) / 2;
          return (
            <path
              key={`merge-${parentLane}`}
              d={`M ${currentX} ${centerY} Q ${(currentX + parentX) / 2} ${controlY}, ${parentX} ${rowHeight}`}
              fill="none"
              stroke={parentColor}
              strokeWidth={1.5}
              strokeDasharray="2,2"
            />
          );
        })}

      {/* 4. Commit node circle */}
      <circle
        cx={currentX}
        cy={centerY}
        r={isHead ? 5 : 4}
        fill={isHead ? '#5bf0b8' : color}
        stroke="#0e141c"
        strokeWidth={2}
      />

      {/* 5. Glowing HEAD outer ring */}
      {isHead && (
        <circle
          cx={currentX}
          cy={centerY}
          r={7}
          fill="none"
          stroke="#5bf0b8"
          strokeWidth={1}
          strokeOpacity={0.7}
        />
      )}
    </svg>
  );
};
