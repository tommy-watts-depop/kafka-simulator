export interface BatchExample { requests: number; records: number; meanWaitMs: number; batches: number[] }
/** Separate toy experiment: one partition, 100 records/s, 1 KiB each, no backpressure.
 * Not the production simulator and never used to predict actual cluster throughput. */
export function batchingExample(lingerMs: number, batchKiB: number): BatchExample {
  if (!Number.isFinite(lingerMs) || lingerMs < 0 || lingerMs > 200 || !Number.isInteger(batchKiB) || batchKiB < 1 || batchKiB > 128) throw new Error('Invalid example inputs');
  const waiting: number[] = [], batches: number[] = [];
  let totalWait = 0;
  const flush = (at: number): void => {
    if (!waiting.length) return;
    batches.push(waiting.length);
    for (const arrived of waiting) totalWait += at - arrived;
    waiting.length = 0;
  };
  for (let at = 0; at <= 1000; at++) {
    if (waiting.length && at - waiting[0] >= lingerMs) flush(at);
    if (at < 1000 && at % 10 === 0) waiting.push(at);
    if (waiting.length >= batchKiB || lingerMs === 0) flush(at);
  }
  if (waiting.length) flush(waiting[0] + lingerMs);
  return { requests: batches.length, records: 100, meanWaitMs: totalWait / 100, batches };
}
export function durabilityExample(isr: number, minIsr: number): { writable: boolean; acknowledgements: number } {
  if (!Number.isInteger(isr) || !Number.isInteger(minIsr) || isr < 0 || isr > 3 || minIsr < 1 || minIsr > 3) throw new Error('Invalid ISR example');
  return { writable: isr >= minIsr, acknowledgements: isr };
}
