import type React from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';

export interface UseHorizontalResizeOptions {
  initialWidth: number;
  minWidth: number;
  maxWidth: number | (() => number);
  direction: 'left' | 'right';
  keyboardStep?: number;
}

export interface UseHorizontalResizeResult {
  width: number;
  isDragging: boolean;
  handleMouseDown: (e: React.MouseEvent) => void;
  handleKeyDown: (e: React.KeyboardEvent) => void;
}

export function useHorizontalResize({
  initialWidth,
  minWidth,
  maxWidth,
  direction,
  keyboardStep = 24,
}: UseHorizontalResizeOptions): UseHorizontalResizeResult {
  const [width, setWidth] = useState(initialWidth);
  const [isDragging, setIsDragging] = useState(false);

  const widthRef = useRef(width);
  widthRef.current = width;

  const cleanupRef = useRef<(() => void) | null>(null);

  const clampWidth = useCallback(
    (candidate: number): number => {
      const resolvedMax = typeof maxWidth === 'function' ? maxWidth() : maxWidth;
      const effectiveMax = Math.max(minWidth, resolvedMax);
      return Math.round(Math.min(effectiveMax, Math.max(minWidth, candidate)));
    },
    [minWidth, maxWidth],
  );

  useEffect(() => {
    return () => {
      cleanupRef.current?.();
      cleanupRef.current = null;
    };
  }, []);

  const handleMouseDown = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      cleanupRef.current?.();

      const startX = e.clientX;
      const startWidth = widthRef.current;
      setIsDragging(true);

      const handleMouseMove = (moveEvent: MouseEvent) => {
        const rawDelta =
          direction === 'left' ? startX - moveEvent.clientX : moveEvent.clientX - startX;
        setWidth(clampWidth(startWidth + rawDelta));
      };

      const stopDragging = () => {
        window.removeEventListener('mousemove', handleMouseMove);
        window.removeEventListener('mouseup', stopDragging);
        cleanupRef.current = null;
        setIsDragging(false);
      };

      cleanupRef.current = () => {
        window.removeEventListener('mousemove', handleMouseMove);
        window.removeEventListener('mouseup', stopDragging);
      };

      window.addEventListener('mousemove', handleMouseMove);
      window.addEventListener('mouseup', stopDragging);
    },
    [clampWidth, direction],
  );

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') {
        return;
      }
      e.preventDefault();
      const sign = e.key === 'ArrowLeft' ? -1 : 1;
      const directionalDelta = sign * keyboardStep * (direction === 'left' ? -1 : 1);
      setWidth((prev) => clampWidth(prev + directionalDelta));
    },
    [clampWidth, direction, keyboardStep],
  );

  return { width, isDragging, handleMouseDown, handleKeyDown };
}
