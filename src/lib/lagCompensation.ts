/**
 * Basic lag compensation for timed games (client and server).
 *
 * Each move costs the mover roughly one network round trip that they never
 * had to think: half on hearing about the opponent's move, half on sending
 * their own. The client measures its round-trip time and reports it with
 * each move; the server credits that back, capped. The cap bounds what a
 * client that lies can gain (at most LAG_CREDIT_CAP_MS a move), and the
 * credit never exceeds the time the move actually took, so the credit
 * alone can never make a clock go up.
 */

export const LAG_CREDIT_CAP_MS = 500;
/** How many recent round trips the client's estimate is based on. */
export const RTT_SAMPLE_COUNT = 5;
/** Ignore samples longer than this (a stalled request, a sleeping laptop). */
export const RTT_SAMPLE_MAX_MS = 10_000;

/** Time to credit back to a mover, given their reported RTT and how long the move took. */
export function lagCreditMs(reportedRttMs: number | null | undefined, elapsedMs: number): number {
  if (reportedRttMs == null || !Number.isFinite(reportedRttMs)) return 0;
  return Math.max(0, Math.min(reportedRttMs, LAG_CREDIT_CAP_MS, elapsedMs));
}

/** Rolling median of the last few round trips; the median shrugs off one-off spikes. */
export class RttEstimator {
  private samples: number[] = [];

  add(ms: number): void {
    if (!Number.isFinite(ms) || ms < 0 || ms > RTT_SAMPLE_MAX_MS) return;
    this.samples.push(ms);
    if (this.samples.length > RTT_SAMPLE_COUNT) this.samples.shift();
  }

  /** Whole milliseconds, or undefined before any sample. */
  estimate(): number | undefined {
    if (!this.samples.length) return undefined;
    const sorted = [...this.samples].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    const median = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
    return Math.round(median);
  }

  reset(): void {
    this.samples = [];
  }
}
