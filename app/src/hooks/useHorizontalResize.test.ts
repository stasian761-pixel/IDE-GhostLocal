import { act, fireEvent, renderHook } from '@testing-library/react';
import type React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useHorizontalResize } from './useHorizontalResize';

function createMouseEvent(clientX: number, button = 0): React.MouseEvent {
  return {
    clientX,
    button,
    preventDefault: vi.fn(),
  } as unknown as React.MouseEvent;
}

function createKeyEvent(key: string): React.KeyboardEvent {
  return {
    key,
    preventDefault: vi.fn(),
  } as unknown as React.KeyboardEvent;
}

describe('useHorizontalResize', () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.restoreAllMocks();
  });

  it('initializes with initialWidth and clamps setWidth within [minWidth, maxWidth]', () => {
    const { result } = renderHook(() =>
      useHorizontalResize({
        initialWidth: 300,
        minWidth: 180,
        maxWidth: 420,
        direction: 'right',
        storageKey: 'test.width',
      }),
    );

    expect(result.current.width).toBe(300);
    expect(result.current.isDragging).toBe(false);

    act(() => {
      result.current.setWidth(500);
    });
    expect(result.current.width).toBe(420);
    expect(window.localStorage.getItem('test.width')).toBe('420');

    act(() => {
      result.current.setWidth(50);
    });
    expect(result.current.width).toBe(180);
    expect(window.localStorage.getItem('test.width')).toBe('180');
  });

  it('drags smoothly for right and left directions and persists final width on mouseup', () => {
    const { result: rightHook } = renderHook(() =>
      useHorizontalResize({
        initialWidth: 240,
        minWidth: 180,
        maxWidth: 420,
        direction: 'right',
        storageKey: 'test.right',
      }),
    );

    act(() => {
      rightHook.current.handleMouseDown(createMouseEvent(240));
    });
    expect(rightHook.current.isDragging).toBe(true);

    act(() => {
      fireEvent.mouseMove(window, { clientX: 300 });
    });
    expect(rightHook.current.width).toBe(300);

    act(() => {
      fireEvent.mouseUp(window);
    });
    expect(rightHook.current.isDragging).toBe(false);
    expect(window.localStorage.getItem('test.right')).toBe('300');

    const { result: leftHook } = renderHook(() =>
      useHorizontalResize({
        initialWidth: 500,
        minWidth: 320,
        maxWidth: 800,
        direction: 'left',
        storageKey: 'test.left',
      }),
    );

    act(() => {
      leftHook.current.handleMouseDown(createMouseEvent(600));
      fireEvent.mouseMove(window, { clientX: 520 });
      fireEvent.mouseUp(window);
    });
    expect(leftHook.current.width).toBe(580);
    expect(window.localStorage.getItem('test.left')).toBe('580');
  });

  it('reads and clamps persisted width from localStorage and ignores invalid or throwing storage', () => {
    window.localStorage.setItem('test.persisted', '350');
    const { result: validResult } = renderHook(() =>
      useHorizontalResize({
        initialWidth: 240,
        minWidth: 180,
        maxWidth: 420,
        direction: 'right',
        storageKey: 'test.persisted',
      }),
    );
    expect(validResult.current.width).toBe(350);

    window.localStorage.setItem('test.overflow', '9999');
    const { result: clampedResult } = renderHook(() =>
      useHorizontalResize({
        initialWidth: 240,
        minWidth: 180,
        maxWidth: 420,
        direction: 'right',
        storageKey: 'test.overflow',
      }),
    );
    expect(clampedResult.current.width).toBe(420);

    window.localStorage.setItem('test.nan', 'not-a-number');
    const { result: nanResult } = renderHook(() =>
      useHorizontalResize({
        initialWidth: 240,
        minWidth: 180,
        maxWidth: 420,
        direction: 'right',
        storageKey: 'test.nan',
      }),
    );
    expect(nanResult.current.width).toBe(240);

    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('storage disabled');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota exceeded');
    });

    const { result: errorResult } = renderHook(() =>
      useHorizontalResize({
        initialWidth: 240,
        minWidth: 180,
        maxWidth: 420,
        direction: 'right',
        storageKey: 'test.error',
      }),
    );
    expect(errorResult.current.width).toBe(240);
    expect(() => {
      act(() => {
        errorResult.current.setWidth(280);
      });
    }).not.toThrow();
    expect(errorResult.current.width).toBe(280);
  });

  it('supports resetWidth with static, dynamic, and default initialWidth targets', () => {
    const { result: defaultReset } = renderHook(() =>
      useHorizontalResize({
        initialWidth: 240,
        minWidth: 180,
        maxWidth: 420,
        direction: 'right',
        storageKey: 'test.resetDefault',
      }),
    );
    act(() => {
      defaultReset.current.setWidth(360);
    });
    expect(defaultReset.current.width).toBe(360);
    act(() => {
      defaultReset.current.resetWidth();
    });
    expect(defaultReset.current.width).toBe(240);
    expect(window.localStorage.getItem('test.resetDefault')).toBe('240');

    const { result: fnReset } = renderHook(() =>
      useHorizontalResize({
        initialWidth: 560,
        minWidth: 320,
        maxWidth: 1000,
        direction: 'left',
        defaultResetWidth: () => 640,
      }),
    );
    act(() => {
      fnReset.current.resetWidth();
    });
    expect(fnReset.current.width).toBe(640);
  });

  it('supports ArrowLeft and ArrowRight keyboard resizing and ignores other keys', () => {
    const { result } = renderHook(() =>
      useHorizontalResize({
        initialWidth: 240,
        minWidth: 180,
        maxWidth: 420,
        direction: 'right',
        keyboardStep: 16,
        storageKey: 'test.keys',
      }),
    );

    act(() => {
      result.current.handleKeyDown(createKeyEvent('ArrowRight'));
    });
    expect(result.current.width).toBe(256);
    expect(window.localStorage.getItem('test.keys')).toBe('256');

    act(() => {
      result.current.handleKeyDown(createKeyEvent('ArrowLeft'));
    });
    expect(result.current.width).toBe(240);

    const enterEvent = createKeyEvent('Enter');
    act(() => {
      result.current.handleKeyDown(enterEvent);
    });
    expect(enterEvent.preventDefault).not.toHaveBeenCalled();
    expect(result.current.width).toBe(240);
  });

  it('clamps width automatically on window resize and cleans up listener on unmount', () => {
    let dynamicMax = 1000;
    const addSpy = vi.spyOn(window, 'addEventListener');
    const removeSpy = vi.spyOn(window, 'removeEventListener');

    const { result, unmount } = renderHook(() =>
      useHorizontalResize({
        initialWidth: 900,
        minWidth: 320,
        maxWidth: () => dynamicMax,
        direction: 'right',
      }),
    );

    expect(result.current.width).toBe(900);
    expect(addSpy).toHaveBeenCalledWith('resize', expect.any(Function));

    dynamicMax = 600;
    act(() => {
      window.dispatchEvent(new Event('resize'));
    });
    expect(result.current.width).toBe(600);

    unmount();
    expect(removeSpy).toHaveBeenCalledWith('resize', expect.any(Function));
  });

  it('clamps initialWidth even without localStorage and clamps immediately when dynamic maxWidth shrinks on rerender', () => {
    const { result, rerender } = renderHook(
      ({ maxWidth }: { maxWidth: number }) =>
        useHorizontalResize({
          initialWidth: 900,
          minWidth: 180,
          maxWidth,
          direction: 'right',
        }),
      { initialProps: { maxWidth: 600 } },
    );

    expect(result.current.width).toBe(600);

    rerender({ maxWidth: 420 });
    expect(result.current.width).toBe(420);
  });

  it('ignores non-primary mouse buttons (e.g. right click button=2) and cleans up drag listeners on unmount', () => {
    const removeSpy = vi.spyOn(window, 'removeEventListener');
    const { result, unmount } = renderHook(() =>
      useHorizontalResize({
        initialWidth: 240,
        minWidth: 180,
        maxWidth: 420,
        direction: 'right',
      }),
    );

    const rightClick = createMouseEvent(240, 2);
    act(() => {
      result.current.handleMouseDown(rightClick);
    });
    expect(result.current.isDragging).toBe(false);
    expect(rightClick.preventDefault).not.toHaveBeenCalled();

    act(() => {
      fireEvent.mouseMove(window, { clientX: 350 });
    });
    expect(result.current.width).toBe(240);

    // Start valid primary-button drag, then unmount mid-drag
    act(() => {
      result.current.handleMouseDown(createMouseEvent(240, 0));
    });
    expect(result.current.isDragging).toBe(true);

    unmount();
    expect(removeSpy).toHaveBeenCalledWith('mousemove', expect.any(Function));
    expect(removeSpy).toHaveBeenCalledWith('mouseup', expect.any(Function));
  });
});
