import { notFound } from 'next/navigation';
import { DevBoard } from '@/components/dev/DevBoard';

/**
 * Dev position loader. 404s unless NEXT_PUBLIC_DEV_MODE=true, so it is
 * unreachable in production builds. ?fen= preloads a position (validated by
 * DevBoard; an invalid one falls back to the start).
 */
export default async function DevBoardPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  if (process.env.NEXT_PUBLIC_DEV_MODE !== 'true') notFound();

  const { fen } = await searchParams;
  return <DevBoard initialFen={typeof fen === 'string' ? fen : undefined} />;
}
