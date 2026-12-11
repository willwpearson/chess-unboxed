import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ReplayControls } from './ReplayControls';
import type { ReplayCursor } from '@/hooks/useReplayCursor';

function cursor(ply: number, total: number): ReplayCursor {
  return { ply, total, goTo: vi.fn(), first: vi.fn(), prev: vi.fn(), next: vi.fn(), last: vi.fn() };
}

describe('ReplayControls', () => {
  it('wires each button to the cursor', async () => {
    const c = cursor(2, 4);
    const onFlip = vi.fn();
    render(<ReplayControls cursor={c} onFlip={onFlip} />);
    await userEvent.click(screen.getByRole('button', { name: 'First move' }));
    await userEvent.click(screen.getByRole('button', { name: 'Previous move' }));
    await userEvent.click(screen.getByRole('button', { name: 'Next move' }));
    await userEvent.click(screen.getByRole('button', { name: 'Last move' }));
    await userEvent.click(screen.getByRole('button', { name: 'Flip board' }));
    expect([c.first, c.prev, c.next, c.last, onFlip].map((f) => vi.mocked(f).mock.calls.length)).toEqual([1, 1, 1, 1, 1]);
    expect(screen.getByText('Move 2 / 4')).toBeInTheDocument();
  });

  it('disables going back at the start and forward at the end', () => {
    const { rerender } = render(<ReplayControls cursor={cursor(0, 2)} />);
    expect(screen.getByText('Start')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Previous move' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Next move' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'Flip board' })).not.toBeInTheDocument();

    rerender(<ReplayControls cursor={cursor(2, 2)} />);
    expect(screen.getByRole('button', { name: 'Last move' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'First move' })).toBeEnabled();
  });
});
