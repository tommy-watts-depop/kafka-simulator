import type { SimulationState } from './types.js';
/** Expensive assertions for tests/import verification, not every animation frame. */
export function assertInvariants(state: SimulationState): void {
  const check = (ok: boolean, message: string) => { if (!ok) throw new Error(`Invariant failed: ${message}`); };
  check(Number.isSafeInteger(state.nowMs) && state.nowMs >= 0, 'virtual clock');
  check(new Set(state.brokers.map(b => b.id)).size === state.brokers.length, 'broker IDs unique');
  check(new Set(state.partitions.map(p => p.id)).size === state.partitions.length, 'partition IDs unique');
  for (const topic of state.topics) {
    const actual = state.partitions.filter(p => p.topicId === topic.id);
    check(actual.length === topic.partitions.length, `${topic.id} partition count`);
    check(actual.every((p, index) => p.index === index && p.id === topic.partitions[index]), `${topic.id} contiguous partition IDs`);
  }
  for (const client of [...state.producers, ...state.groups]) {
    const topic = state.topics.find(t => t.id === client.topicId)!;
    check(new Set(client.knownPartitions).size === client.knownPartitions.length, 'unique client metadata');
    check(client.knownPartitions.every(pid => topic.partitions.includes(pid)), 'client metadata belongs to topic');
  }
  for (const producer of state.producers) check(producer.knownPartitions.every(pid => Object.hasOwn(producer.buffers, pid)), 'buffers exist for discovered partitions');
  for (const p of state.partitions) {
    const ids = p.replicas.map(r => r.brokerId);
    check(new Set(ids).size === ids.length, `${p.id} replica IDs unique`);
    check(new Set(p.isr).size === p.isr.length, `${p.id} ISR IDs unique`);
    check(p.isr.every(id => ids.includes(id)), `${p.id} ISR subset of replicas`);
    check(p.leader === null || ids.includes(p.leader), `${p.id} leader owns a replica`);
    check(Number.isSafeInteger(p.highWatermark) && p.highWatermark >= 0 && p.highWatermark <= p.end, `${p.id} watermark bounded by log`);
    for (const r of p.replicas) check(Number.isSafeInteger(r.end) && r.end >= 0 && r.end <= p.end, `${p.id} replica offsets bounded`);
  }
  for (const group of state.groups) for (const [pid, pos] of Object.entries(group.positions)) {
    const p = state.partitions.find(p => p.id === pid)!;
    check(!!p, 'consumer partition exists');
    check(pos.committed >= 0 && pos.committed <= pos.processed && pos.processed <= pos.fetched && pos.fetched <= p.highWatermark, `${group.id}/${pid} committed <= processed <= fetched <= HW`);
    check([pos.committed, pos.processed, pos.fetched].every(Number.isSafeInteger), 'integer consumer positions');
  }
  for (const producer of state.producers) for (const buffer of Object.values(producer.buffers)) check(Number.isSafeInteger(buffer.count) && buffer.count >= 0, 'non-negative producer buffers');
}
