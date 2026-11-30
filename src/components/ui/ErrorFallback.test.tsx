import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ErrorFallback } from './ErrorFallback';
import ErrorPage from '@/app/error';

vi.mock('@/lib/clientErrors', () => ({ reportClientError: vi.fn() }));
const { reportClientError } = await import('@/lib/clientErrors');

describe('ErrorFallback', () => {
  beforeEach(() => vi.mocked(reportClientError).mockClear());

  it('reports the error once with its source and offers a retry', async () => {
    const error = Object.assign(new Error('render failed'), { digest: 'abc123' });
    const retry = vi.fn();
    const { rerender } = render(<ErrorFallback error={error} retry={retry} source="global-boundary" />);

    expect(screen.getByRole('alert')).toHaveTextContent('Something went wrong');
    expect(screen.getByText('abc123')).toBeInTheDocument();
    rerender(<ErrorFallback error={error} retry={retry} source="global-boundary" />);
    expect(reportClientError).toHaveBeenCalledTimes(1);
    expect(reportClientError).toHaveBeenCalledWith(error, 'global-boundary');

    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it('omits the reference line when there is no digest and defaults to the boundary source', () => {
    const error = new Error('client-side');
    render(<ErrorFallback error={error} retry={vi.fn()} />);
    expect(screen.queryByText(/Reference/)).not.toBeInTheDocument();
    expect(reportClientError).toHaveBeenCalledWith(error, 'boundary');
  });

  it('is what the app error boundary renders', () => {
    render(<ErrorPage error={new Error('x')} retry={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });
});
