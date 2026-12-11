import { describe, expect, it } from 'vitest';
import { LAG_CREDIT_CAP_MS, RTT_SAMPLE_COUNT, RTT_SAMPLE_MAX_MS, RttEstimator, lagCreditMs } from './lagCompensation';

describe('lagCreditMs', () => {
  it('credits the reported round trip', () => {
    expect(lagCreditMs(120, 5000)).toBe(120);
  });

  it('caps the credit, so a lying client gains at most the cap', () => {
    expect(lagCreditMs(60_000, 5000)).toBe(LAG_CREDIT_CAP_MS);
  });

  it('never credits more than the move took, so a clock cannot go up', () => {
    expect(lagCreditMs(300, 80)).toBe(80);
    expect(lagCreditMs(300, 0)).toBe(0);
  });

  it('gives nothing without a usable report', () => {
    expect(lagCreditMs(undefined, 5000)).toBe(0);
    expect(lagCreditMs(null, 5000)).toBe(0);
    expect(lagCreditMs(Number.NaN, 5000)).toBe(0);
    expect(lagCreditMs(-50, 5000)).toBe(0);
  });
});

describe('RttEstimator', () => {
  it('has no estimate before a sample', () => {
    expect(new RttEstimator().estimate()).toBeUndefined();
  });

  it('takes the median, ignoring a one-off spike', () => {
    const rtt = new RttEstimator();
    [80, 90, 2000, 85].forEach((ms) => rtt.add(ms));
    expect(rtt.estimate()).toBe(88); // (85 + 90) / 2, rounded
    rtt.add(95);
    expect(rtt.estimate()).toBe(90);
  });

  it('keeps only the most recent samples', () => {
    const rtt = new RttEstimator();
    for (let i = 0; i < RTT_SAMPLE_COUNT; i++) rtt.add(1000);
    for (let i = 0; i < RTT_SAMPLE_COUNT; i++) rtt.add(100);
    expect(rtt.estimate()).toBe(100);
  });

  it('drops impossible or stalled samples, and resets', () => {
    const rtt = new RttEstimator();
    rtt.add(-1);
    rtt.add(Number.NaN);
    rtt.add(RTT_SAMPLE_MAX_MS + 1);
    expect(rtt.estimate()).toBeUndefined();
    rtt.add(150.4);
    expect(rtt.estimate()).toBe(150);
    rtt.reset();
    expect(rtt.estimate()).toBeUndefined();
  });
});
