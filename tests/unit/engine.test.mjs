import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createState, advance, step, applyCommand, assertInvariants, canWrite, assignedPartitions, MAX_RUN_MS } from '../../dist/modules/packages/simulator/src/index.js';
import { createSession } from '../../dist/modules/packages/session/src/index.js';
import { assess } from '../../dist/modules/packages/scenarios/src/index.js';
const command = (state, type, fields = {}) => applyCommand(state, { type, ...fields });
const healthy = () => { const state = createState(); advance(state, 3000); return state; };

test('baseline is healthy and records are not removed by consumption', () => {
  const s = healthy(); assertInvariants(s);
  assert.equal(s.metrics.acknowledgedRate, 720);
  assert.equal(s.metrics.failedRate, 0);
  assert.ok(s.partitions.every(p => p.end > 65536));
  assert.ok(s.metrics.processedLag <= 300);
});
test('clock chunking cannot change results', () => {
  const a = createState(), b = createState();
  advance(a, 6000);
  for (let i = 0; i < 300; i++) step(b);
  assert.deepEqual(a, b);
});
test('follower loss removes ISR after detection, not at click time', () => {
  const s = createState(); command(s, 'StopBroker', { brokerId: 'b3' });
  assert.equal(s.partitions[0].isr.length, 3);
  advance(s, 200); assert.equal(s.partitions[0].isr.length, 2);
});
test('leader failover has explicit unavailability and an eligible replacement', () => {
  const s = healthy(); command(s, 'StopBroker', { brokerId: 'b1' });
  advance(s, 200); assert.equal(s.partitions[0].leader, null);
  advance(s, 400); assert.notEqual(s.partitions[0].leader, null); assert.notEqual(s.partitions[0].leader, 'b1');
  assertInvariants(s);
});
test('RF3/minISR2 accepts writes after one failure and rejects after two', () => {
  const s = healthy(); command(s, 'StopBroker', { brokerId: 'b1' }); advance(s, 3000);
  assert.ok(s.partitions.every(p => canWrite(s, p)));
  assert.equal(s.metrics.acknowledgedRate, 720);
  command(s, 'StopBroker', { brokerId: 'b2' }); advance(s, 3000);
  assert.ok(s.partitions.every(p => !canWrite(s, p)));
  assert.equal(s.metrics.acknowledgedRate, 0); assert.ok(s.metrics.failedRate > 0);
});
test('acks=all waits for all current ISR replicas, not only minimum ISR', () => {
  const s = createState();
  command(s, 'ConfigureProducer', { producerId: 'checkout-service', changes: { rate: 0 } });
  const p = s.partitions[0];
  p.end += 10; p.replicas[0].end += 10; p.replicas[1].end += 10;
  s.pending.push({ id: 1, producerId: 'checkout-service', partitionId: p.id, leader: p.leader, start: p.end - 10, end: p.end, enqueuedAtMs: 0, appendedAtMs: 0 });
  const lagger = s.brokers.find(b => b.id === p.replicas[2].brokerId); lagger.readyAtMs = 500;
  advance(s, 200); assert.equal(s.producers[0].acknowledged, 0); assert.equal(s.pending.length, 1);
  advance(s, 400); assert.equal(s.producers[0].acknowledged, 10); assert.equal(s.pending.length, 0);
});
test('restarted replicas catch up before being considered in sync', () => {
  const s = healthy(); command(s, 'StopBroker', { brokerId: 'b3' }); advance(s, 3000);
  command(s, 'StartBroker', { brokerId: 'b3' });
  assert.ok(s.partitions.every(p => !p.isr.includes('b3')));
  advance(s, 10000); assert.ok(s.partitions.every(p => p.isr.includes('b3'))); assertInvariants(s);
});
test('all brokers down can recover using retained in-sync recovery candidates', () => {
  const s = healthy(); for (const id of ['b1', 'b2', 'b3']) command(s, 'StopBroker', { brokerId: id });
  advance(s, 2000); assert.ok(s.partitions.every(p => p.leader === null));
  command(s, 'RestoreBrokers'); advance(s, 10000);
  assert.ok(s.partitions.every(p => canWrite(s, p))); assertInvariants(s);
});
test('adding a broker never silently reassigns existing replicas', () => {
  const s = healthy(); const before = s.partitions.map(p => p.replicas.map(r => r.brokerId));
  command(s, 'AddBroker'); advance(s, 3000);
  assert.deepEqual(s.partitions.map(p => p.replicas.map(r => r.brokerId)), before);
});
test('one follower moves, its source stays until catch-up, throttle needs explicit cleanup', () => {
  const { state: s } = createSession('reassignment');
  advance(s, 2000); assert.ok(s.partitions[0].replicas.some(r => r.brokerId === 'b3')); assert.equal(s.reassignment.phase, 'copying');
  advance(s, 30000); assert.equal(s.reassignment.phase, 'awaiting-verification');
  assert.ok(!s.partitions[0].replicas.some(r => r.brokerId === 'b3'));
  assert.equal(s.reassignment.throttleActive, true);
  command(s, 'VerifyReassignment'); assert.equal(s.reassignment.phase, 'verified'); assert.equal(s.reassignment.throttleActive, false);
  assertInvariants(s);
});
test('reassignment stops progressing while its destination is down and resumes later', () => {
  const { state: s } = createSession('reassignment'); advance(s, 2000);
  command(s, 'StopBroker', { brokerId: 'b4' }); advance(s, 2000);
  const end = s.partitions[0].replicas.find(r => r.brokerId === 'b4').end;
  advance(s, 2000); assert.equal(s.partitions[0].replicas.find(r => r.brokerId === 'b4').end, end); assert.ok(s.reassignment.stalled);
  command(s, 'StartBroker', { brokerId: 'b4' }); advance(s, 30000);
  assert.equal(s.reassignment.phase, 'awaiting-verification'); assertInvariants(s);
});
test('fetch, process and commit are distinct states', () => {
  const s = createState(); command(s, 'ConfigureGroup', { groupId: 'analytics', changes: { autoCommit: false, capacityPerMember: 100 } });
  advance(s, 3000);
  const p = s.groups[0].positions['orders.events:0'];
  assert.ok(p.fetched > p.processed); assert.ok(p.processed > p.committed);
  command(s, 'CommitOffsets', { groupId: 'analytics' }); assert.equal(p.committed, p.processed); assertInvariants(s);
});
test('restarting from committed offsets causes measurable duplicate processing', () => {
  const s = createState(); command(s, 'ConfigureGroup', { groupId: 'analytics', changes: { autoCommit: false } });
  advance(s, 3000);
  command(s, 'RestartConsumerGroup', { groupId: 'analytics' });
  const p = s.groups[0].positions['orders.events:0']; assert.equal(p.processed, p.committed);
  advance(s, 5000); assert.ok(s.groups[0].duplicateProcessing > 0); assertInvariants(s);
});
test('committing processed work before restart avoids duplicate application work', () => {
  const s = healthy(); command(s, 'ConfigureGroup', { groupId: 'analytics', changes: { autoCommit: false } });
  advance(s, 3000); command(s, 'CommitOffsets', { groupId: 'analytics' }); command(s, 'RestartConsumerGroup', { groupId: 'analytics' });
  advance(s, 3000); assert.equal(s.groups[0].duplicateProcessing, 0);
});
test('extra consumers beyond partition count remain idle', () => {
  const s = healthy(); command(s, 'ConfigureGroup', { groupId: 'analytics', changes: { members: 8 } });
  assert.equal(assignedPartitions(s, 'analytics', 0).length, 0, 'ownership is pending during rebalance');
  advance(s, 600);
  assert.equal(assignedPartitions(s, 'analytics', 6).length, 0);
  assert.equal(assignedPartitions(s, 'analytics', 7).length, 0);
  const all = Array.from({ length: 8 }, (_, member) => assignedPartitions(s, 'analytics', member)).flat();
  assert.equal(new Set(all.map(p => p.id)).size, 6);
});
test('zero consumer members accumulates lag without stopping production', () => {
  const s = healthy(); command(s, 'ConfigureGroup', { groupId: 'analytics', changes: { members: 0 } });
  advance(s, 3000); assert.ok(s.metrics.lag > 1000); assert.equal(s.metrics.acknowledgedRate, 720);
});
test('new topics, producers and independent consumer groups can be added', () => {
  const s = healthy(); command(s, 'CreateTopic', { name: 'payments.events', partitions: 3, replicationFactor: 2, minIsr: 2 });
  command(s, 'AddProducer', { topicId: 'payments.events', id: 'payments' }); command(s, 'AddConsumerGroup', { topicId: 'payments.events', id: 'fraud' });
  advance(s, 10000); assert.equal(s.topics.length, 2); assert.ok(s.producers[1].acknowledged > 0); assertInvariants(s);
});
test('larger actual batches can reduce estimated work under the same workload', () => {
  const a = createState(), b = createState();
  command(a, 'ConfigureProducer', { producerId: 'checkout-service', changes: { rate: 1800, lingerMs: 0, batchBytes: 4096 } });
  command(b, 'ConfigureProducer', { producerId: 'checkout-service', changes: { rate: 1800, lingerMs: 80, batchBytes: 65536 } });
  advance(a, 10000); advance(b, 10000);
  assert.ok(b.metrics.cpu < a.metrics.cpu); assert.ok(b.metrics.acknowledgedRate >= 1700);
});
test('CPU scenario recovers at the original offered load', () => {
  const { state: s } = createSession('cpu'); advance(s, 10000); assert.ok(s.metrics.cpu >= 85);
  command(s, 'ConfigureProducer', { producerId: 'checkout-service', changes: { hotKeyPercent: 0, lingerMs: 80, batchBytes: 65536 } });
  command(s, 'ConfigureGroup', { groupId: 'analytics', changes: { members: 6, capacityPerMember: 700 } });
  advance(s, 60000); assert.equal(assess(s, 'cpu').completed, true);
});
test('turning off traffic cannot pass the CPU exercise', () => {
  const { state: s } = createSession('cpu'); command(s, 'ConfigureProducer', { producerId: 'checkout-service', changes: { rate: 0 } });
  advance(s, 20000); assert.equal(assess(s, 'cpu').completed, false);
});
test('weakening minimum ISR cannot pass the outage exercise', () => {
  const { state: s } = createSession('outage'); command(s, 'RestoreBrokers'); command(s, 'SetMinIsr', { topicId: 'orders.events', value: 1 });
  advance(s, 20000); assert.equal(assess(s, 'outage').completed, false);
});
test('consumer lag exercise recovers with sufficient application capacity', () => {
  const { state: s } = createSession('lag'); advance(s, 5000);
  command(s, 'ConfigureGroup', { groupId: 'analytics', changes: { members: 2, capacityPerMember: 600 } });
  advance(s, 30000); assert.equal(assess(s, 'lag').completed, true);
});
test('run limit cannot be exceeded', () => {
  const s = createState(); s.nowMs = MAX_RUN_MS; step(s); assert.equal(s.nowMs, MAX_RUN_MS);
  assert.throws(() => advance(s, 20), /15-minute/);
  assert.throws(() => advance(createState(), 21), /multiple/);
});
test('deterministic generated failure/recovery sequences preserve invariants', () => {
  for (let seed = 1; seed <= 12; seed++) {
    const s = createState(seed); let random = seed;
    const next = n => { random = (Math.imul(random, 1664525) + 1013904223) >>> 0; return random % n; };
    for (let index = 0; index < 90; index++) {
      const id = `b${next(3) + 1}`;
      if (next(4) === 0) command(s, 'RestoreBrokers');
      else command(s, s.brokers.find(b => b.id === id).up ? 'StopBroker' : 'StartBroker', { brokerId: id });
      advance(s, (next(25) + 1) * 20); assertInvariants(s);
    }
    command(s, 'RestoreBrokers'); advance(s, 5000); assertInvariants(s);
  }
});

test('Kafka 4.1 strict minimum ISR freezes the readable boundary below minimum ISR', () => {
  const s = createState();
  command(s, 'ConfigureProducer', { producerId: 'checkout-service', changes: { rate: 0 } });
  command(s, 'StopBroker', { brokerId: 'b2' });
  command(s, 'StopBroker', { brokerId: 'b3' });
  advance(s, 1000);
  const p = s.partitions[0];
  p.end += 10; p.replicas.find(r => r.brokerId === 'b1').end = p.end;
  const before = p.highWatermark;
  advance(s, 100);
  assert.equal(p.highWatermark, before);
  command(s, 'SetMinIsr', { topicId: 'orders.events', value: 1 });
  advance(s, 100);
  assert.equal(p.highWatermark, p.end);
});
