import { afterEach, describe, expect, it, vi } from 'vitest';
import DevBoardPage from './page';
import { DevBoard } from '@/components/dev/DevBoard';

vi.mock('next/navigation', () => ({
  notFound: vi.fn(() => {
    throw new Error('NEXT_NOT_FOUND');
  }),
}));

vi.mock('@/components/dev/DevBoard', () => ({ DevBoard: vi.fn(() => null) }));

const params = (q: Record<string, string | string[] | undefined>) => ({ searchParams: Promise.resolve(q) });

describe('/dev/board page', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('404s when dev mode is off', async () => {
    vi.stubEnv('NEXT_PUBLIC_DEV_MODE', 'false');
    await expect(DevBoardPage(params({}))).rejects.toThrow('NEXT_NOT_FOUND');
    vi.stubEnv('NEXT_PUBLIC_DEV_MODE', '');
    await expect(DevBoardPage(params({}))).rejects.toThrow('NEXT_NOT_FOUND');
  });

  it('renders the board with ?fen= when dev mode is on', async () => {
    vi.stubEnv('NEXT_PUBLIC_DEV_MODE', 'true');
    const el = await DevBoardPage(params({ fen: '4k3/8/8/8/8/8/8/4K3 w - - 0 1' }));
    expect(el.type).toBe(DevBoard);
    expect(el.props.initialFen).toBe('4k3/8/8/8/8/8/8/4K3 w - - 0 1');
  });

  it('ignores a repeated ?fen= param', async () => {
    vi.stubEnv('NEXT_PUBLIC_DEV_MODE', 'true');
    const el = await DevBoardPage(params({ fen: ['a', 'b'] }));
    expect(el.props.initialFen).toBeUndefined();
  });
});
