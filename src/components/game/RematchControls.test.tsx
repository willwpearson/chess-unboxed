import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { RematchControls } from './RematchControls';

function setup(status: Parameters<typeof RematchControls>[0]['status']) {
  const handlers = { onOffer: vi.fn(), onAccept: vi.fn(), onDecline: vi.fn() };
  render(<RematchControls status={status} {...handlers} />);
  return handlers;
}

describe('RematchControls', () => {
  it('offers a rematch', async () => {
    const { onOffer } = setup('available');
    await userEvent.click(screen.getByRole('button', { name: 'Rematch' }));
    expect(onOffer).toHaveBeenCalledTimes(1);
  });

  it('waits after offering, with no buttons', () => {
    setup('offered');
    expect(screen.getByText(/waiting for your opponent/i)).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('accepts or declines an incoming offer', async () => {
    const { onAccept, onDecline } = setup('incoming');
    expect(screen.getByText(/wants a rematch/i)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Accept' }));
    await userEvent.click(screen.getByRole('button', { name: 'Decline' }));
    expect(onAccept).toHaveBeenCalledTimes(1);
    expect(onDecline).toHaveBeenCalledTimes(1);
  });

  it('says when an offer was declined and lets you ask again', async () => {
    const { onOffer } = setup('declined');
    expect(screen.getByText(/declined the rematch/i)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Ask again' }));
    expect(onOffer).toHaveBeenCalledTimes(1);
  });

  it('shows the rematch starting', () => {
    setup('starting');
    expect(screen.getByText(/starting rematch/i)).toBeInTheDocument();
  });
});
