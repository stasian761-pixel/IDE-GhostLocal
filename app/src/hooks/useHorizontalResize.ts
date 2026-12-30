import type React from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';

export interface UseHorizontalResizeOptions {
  initialWidth: number;
  minWidth: number;
  maxWidth: number | (() => number);
  direction: 'left' | 'right';
  keyboardStep?: number;
  storageKey?: string;
  defaultResetWidth?: number | (() => number);
}

export interface UseHorizontalResizeResult {
  width: number;
  isDragging: boolean;
  handleMouseDown: (e: React.MouseEvent) => void;
  handleKeyDown: (e: React.KeyboardEvent) => void;
  resetWidth: () => void;
  setWidth: (next: number) => void;
}

interface DragSessionParams {
  startX: number;
  startWidth: number;
  direction: 'left' | 'right';
  onMoveWidth: (next: number) => void;
  onFinish: () => void;
}

function clampNumericWidth(
  candidate: number,
  minWidth: number,
  maxWidth: number | (() => number),
): number {
  const resolvedMax = typeof maxWidth === 'function' ? maxWidth() : maxWidth;
  const effectiveMax = Math.max(minWidth, resolvedMax);
  return Math.round(Math.min(effectiveMax, Math.max(minWidth, candidate)));
}

function readStoredWidth(storageKey?: string): number | null {
  if (!storageKey || typeof window === 'undefined') {
    return null;
  }
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (raw === null || raw.trim() === '') {
      return null;
    }
    const parsed = Number(raw);
    return Number.isFinite(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function writeStoredWidth(storageKey: string | undefined, value: number): void {
  if (!storageKey || typeof window === 'undefined') {
    return;
  }
  try {
    window.localStorage.setItem(storageKey, String(value));
  } catch {
    // Ignore storage quota or private mode restrictions
  }
}

function computeKeyboardNextWidth(
  current: number,
  key: string,
  step: number,
  direction: 'left' | 'right',
): number | null {
  if (key !== 'ArrowLeft' && key !== 'ArrowRight') {
    return null;
  }
  const sign = key === 'ArrowLeft' ? -1 : 1;
  const delta = sign * step * (direction === 'left' ? -1 : 1);
  return current + delta;
}

function attachDragListeners({
  startX,
  startWidth,
  direction,
  onMoveWidth,
  onFinish,
}: DragSessionParams): () => void {
  const handleMouseMove = (moveEvent: MouseEvent) => {
    const rawDelta = direction === 'left' ? startX - moveEvent.clientX : moveEvent.clientX - startX;
    onMoveWidth(startWidth + rawDelta);
  };

  const detach = () => {
    window.removeEventListener('mousemove', handleMouseMove);
    window.removeEventListener('mouseup', stopDragging);
  };

  const stopDragging = () => {
    detach();
    onFinish();
  };

  window.addEventListener('mousemove', handleMouseMove);
  window.addEventListener('mouseup', stopDragging);
  return detach;
}

function useClampOnResize(
  clampWidth: (candidate: number) => number,
  setWidthState: React.Dispatch<React.SetStateAction<number>>,
): void {
  useEffect(() => {
    const clampCurrent = () => setWidthState((prev) => clampWidth(prev));
    clampCurrent();
    window.addEventListener('resize', clampCurrent);
    return () => window.removeEventListener('resize', clampCurrent);
  }, [clampWidth, setWidthState]);
}

function useCleanupOnUnmount(cleanupRef: React.RefObject<(() => void) | null>): void {
  useEffect(() => {
    return () => {
      cleanupRef.current?.();
      cleanupRef.current = null;
    };
  }, [cleanupRef]);
}

function useDragHandler(
  direction: 'left' | 'right',
  storageKey: string | undefined,
  widthRef: React.RefObject<number>,
  applyWidth: (next: number, persist: boolean) => void,
): { isDragging: boolean; handleMouseDown: (e: React.MouseEvent) => void } {
  const [isDragging, setIsDragging] = useState(false);
  const cleanupRef = useRef<(() => void) | null>(null);
  useCleanupOnUnmount(cleanupRef);

  const handleMouseDown = useCallback(
    (e: React.MouseEvent) => {
      if (e.button !== 0) return;
      e.preventDefault();
      cleanupRef.current?.();
      setIsDragging(true);
      cleanupRef.current = attachDragListeners({
        startX: e.clientX,
        startWidth: widthRef.current,
        direction,
        onMoveWidth: (next) => applyWidth(next, false),
        onFinish: () => {
          cleanupRef.current = null;
          setIsDragging(false);
          writeStoredWidth(storageKey, widthRef.current);
        },
      });
    },
    [applyWidth, direction, storageKey, widthRef],
  );

  return { isDragging, handleMouseDown };
}

function useKeyboardAndReset(
  initialWidth: number,
  defaultResetWidth: number | (() => number) | undefined,
  keyboardStep: number,
  direction: 'left' | 'right',
  widthRef: React.RefObject<number>,
  applyWidth: (next: number, persist: boolean) => void,
): { resetWidth: () => void; handleKeyDown: (e: React.KeyboardEvent) => void } {
  const resetWidth = useCallback(() => {
    const target =
      typeof defaultResetWidth === 'function'
        ? defaultResetWidth()
        : (defaultResetWidth ?? initialWidth);
    applyWidth(target, true);
  }, [applyWidth, defaultResetWidth, initialWidth]);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      const next = computeKeyboardNextWidth(widthRef.current, e.key, keyboardStep, direction);
      if (next === null) return;
      e.preventDefault();
      applyWidth(next, true);
    },
    [applyWidth, direction, keyboardStep, widthRef],
  );

  return { resetWidth, handleKeyDown };
}

export function useHorizontalResize(
  options: UseHorizontalResizeOptions,
): UseHorizontalResizeResult {
  const { initialWidth, minWidth, maxWidth, direction, keyboardStep = 24, storageKey } = options;
  const [width, setWidthState] = useState<number>(() =>
    clampNumericWidth(readStoredWidth(storageKey) ?? initialWidth, minWidth, maxWidth),
  );
  const widthRef = useRef(width);
  widthRef.current = width;

  const clampWidth = useCallback(
    (candidate: number): number => clampNumericWidth(candidate, minWidth, maxWidth),
    [minWidth, maxWidth],
  );

  const applyWidth = useCallback(
    (next: number, persist: boolean): void => {
      const clamped = clampWidth(next);
      widthRef.current = clamped;
      setWidthState(clamped);
      if (persist) writeStoredWidth(storageKey, clamped);
    },
    [clampWidth, storageKey],
  );

  useClampOnResize(clampWidth, setWidthState);
  const { isDragging, handleMouseDown } = useDragHandler(
    direction,
    storageKey,
    widthRef,
    applyWidth,
  );
  const { resetWidth, handleKeyDown } = useKeyboardAndReset(
    initialWidth,
    options.defaultResetWidth,
    keyboardStep,
    direction,
    widthRef,
    applyWidth,
  );
  const setWidth = useCallback((next: number) => applyWidth(next, true), [applyWidth]);

  return { width, isDragging, handleMouseDown, handleKeyDown, resetWidth, setWidth };
}
