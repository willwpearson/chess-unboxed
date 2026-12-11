import { describe, expect, it } from 'vitest';
import { act, fireEvent, renderHook } from '@testing-library/react';
import { useReplayCursor } from './useReplayCursor';

describe('useReplayCursor', () => {
  it('steps within 0..total', () => {
    const { result } = renderHook(() => useReplayCursor(3));
    expect(result.current.ply).toBe(0);

    act(() => result.current.prev());
    expect(result.current.ply).toBe(0);
    act(() => result.current.next());
    act(() => result.current.next());
    expect(result.current.ply).toBe(2);
    act(() => result.current.last());
    act(() => result.current.next());
    expect(result.current.ply).toBe(3);
    act(() => result.current.first());
    expect(result.current.ply).toBe(0);
    act(() => result.current.goTo(99));
    expect(result.current.ply).toBe(3);
    act(() => result.current.goTo(-5));
    expect(result.current.ply).toBe(0);
  });

  it('can start at the end, and resets there when total changes (e.g. after loading)', () => {
    const { result, rerender } = renderHook(({ total }) => useReplayCursor(total, { startAt: 'end' }), {
      initialProps: { total: 0 },
    });
    expect(result.current.ply).toBe(0);
    rerender({ total: 5 });
    expect(result.current.ply).toBe(5);
    expect(result.current.total).toBe(5);
  });

  it('navigates with arrow keys, Home and End, but not while typing', () => {
    const { result } = renderHook(() => useReplayCursor(4));
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(result.current.ply).toBe(2);
    fireEvent.keyDown(window, { key: 'ArrowLeft' });
    expect(result.current.ply).toBe(1);
    fireEvent.keyDown(window, { key: 'End' });
    expect(result.current.ply).toBe(4);
    fireEvent.keyDown(window, { key: 'Home' });
    expect(result.current.ply).toBe(0);

    const input = document.createElement('input');
    document.body.appendChild(input);
    fireEvent.keyDown(input, { key: 'ArrowRight' });
    expect(result.current.ply).toBe(0);
    input.remove();
  });

  it('can turn keyboard navigation off', () => {
    const { result } = renderHook(() => useReplayCursor(4, { keyboard: false }));
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(result.current.ply).toBe(0);
  });
});
