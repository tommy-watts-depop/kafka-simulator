import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createState, advance, applyCommand, assertInvariants, planPartitionIncrease, assignedPartitions } from '../../dist/modules/packages/simulator/src/index.js';
import { createSession, dispatch, saveRun, loadRun } from '../../dist/modules/packages/session/src/index.js';
const expand = (s, totalCount = 8, topicId = 'orders.events') => applyCommand(s, { type: 'IncreasePartitions', topicId, totalCount });
const setGroup = (s, changes) => applyCommand(s, { type: 'ConfigureGroup', groupId: 'analytics', changes });

test('expansion appends empty partitions and preserves every old log, replica, pending batch and client position', () => {
  const s = createState(); advance(s, 3020);
  const old = structuredClone({ partitions: s.partitions, pending: s.pending, buffers: s.producers[0].buffers, positions: s.groups[0].positions });
  expand(s, 10);
  assert.deepEqual(s.partitions.slice(0, 6), old.partitions);
  assert.deepEqual(s.pending, old.pending); assert.deepEqual(s.producers[0].buffers, old.buffers); assert.deepEqual(s.groups[0].positions, old.positions);
  assert.equal(s.topics[0].partitions.length, 10); assert.equal(s.topics[0].replicationFactor, 3); assert.equal(s.topics[0].minIsr, 2);
  for (const p of s.partitions.slice(6)) { assert.equal(p.end, 0); assert.equal(p.highWatermark, 0); assert.equal(p.replicas.length, 3); assert.ok(p.replicas.every(r => r.end === 0)); }
  assertInvariants(s);
});
test('preview is pure, matches the applied placement, and can place new replicas on an added broker', () => {
  const s = createState(); applyCommand(s, { type: 'AddBroker' }); const before = structuredClone(s);
  const preview = planPartitionIncrease(s, 'orders.events', 10); assert.deepEqual(s, before);
  assert.ok(preview.some(p => p.replicaIds.includes('b4'))); expand(s, 10);
  assert.deepEqual(s.partitions.slice(6).map(p => ({ id: p.id, index: p.index, replicaIds: p.replicas.map(r => r.brokerId) })), preview);
  assert.deepEqual(s.partitions.slice(0, 6), before.partitions);
});
for (const total of [0, 5, 6, 6.5, 13, NaN, Infinity, '8', null]) test(`reject invalid partition total ${String(total)} without mutation`, () => {
  const s = createState(), before = structuredClone(s); assert.throws(() => expand(s, total)); assert.deepEqual(s, before);
});
test('unknown topic and insufficient ready replicas are rejected atomically', () => {
  const s = createState(); assert.throws(() => expand(s, 8, 'missing'), /Unknown topic/);
  applyCommand(s, { type: 'StopBroker', brokerId: 'b3' }); const before = structuredClone(s);
  assert.throws(() => expand(s), /ready online/); assert.deepEqual(s, before);
  applyCommand(s, { type: 'StartBroker', brokerId: 'b3' }); assert.throws(() => expand(s), /ready online/);
  advance(s, 400); expand(s); assert.equal(s.topics[0].partitions.length, 8);
});
test('producers keep old metadata until discovery; old buffers are not moved into new partitions', () => {
  const s = createState(); expand(s); advance(s, 380);
  assert.equal(s.producers[0].knownPartitions.length, 6); assert.equal(s.partitions[6].end, 0);
  advance(s, 20); assert.equal(s.producers[0].knownPartitions.length, 8); assert.ok(s.producers[0].buffers['orders.events:6']);
  advance(s, 2000); assert.ok(s.partitions[6].end > 0); assertInvariants(s);
});
test('consumer metadata discovery triggers a rebalance without altering old committed positions', () => {
  const s = createState(); setGroup(s, { autoCommit: false }); const oldCommitted = Object.fromEntries(Object.entries(s.groups[0].positions).map(([k,v]) => [k,v.committed]));
  expand(s); advance(s, 580); assert.equal(s.groups[0].knownPartitions.length, 6);
  advance(s, 20); assert.equal(s.groups[0].knownPartitions.length, 8); assert.equal(s.groups[0].rebalanceUntilMs, 1200);
  assert.equal(assignedPartitions(s, 'analytics', 0).length, 0);
  advance(s, 600); assert.equal(s.groups[0].rebalanceUntilMs, 0);
  assert.equal(Object.keys(s.groups[0].positions).length, 8);
  for (const [pid, end] of Object.entries(oldCommitted)) assert.equal(s.groups[0].positions[pid].committed, end);
  assert.equal(assignedPartitions(s, 'analytics', 0).length, 4); assertInvariants(s);
});
test('earliest reads newly discovered partitions from zero; latest skips the already-readable prefix', () => {
  for (const policy of ['earliest', 'latest']) {
    const s = createState(); setGroup(s, { offsetReset: policy }); expand(s); advance(s, 1200);
    const p = s.partitions[6], position = s.groups[0].positions[p.id];
    assert.ok(p.highWatermark > 0);
    assert.equal(position.processed, policy === 'earliest' ? 0 : p.highWatermark);
    assert.equal(s.events.some(e => e.type === 'NewPartitionOffsetsReset'), policy === 'latest'); assertInvariants(s);
  }
});
test('changing offset reset does not reset already stored positions', () => {
  const s = createState(); advance(s, 2000); const positions = structuredClone(s.groups[0].positions);
  setGroup(s, { offsetReset: 'earliest' }); assert.deepEqual(s.groups[0].positions, positions);
  assert.throws(() => setGroup(s, { offsetReset: 'invalid' })); assert.deepEqual(s.groups[0].positions, positions);
});
test('back-to-back expansions converge on latest metadata without dropping old pending work', () => {
  const s = createState(); expand(s, 8); advance(s, 200); expand(s, 12); advance(s, 3000);
  assert.equal(s.producers[0].knownPartitions.length, 12); assert.equal(Object.keys(s.groups[0].positions).length, 12); assertInvariants(s);
});
test('expanding one topic does not mutate unrelated clients or a concurrent replica move', () => {
  const s = createState(); applyCommand(s, { type: 'AddBroker' });
  applyCommand(s, { type: 'MoveReplica', partitionId: 'orders.events:0', source: 'b3', target: 'b4', throttleMiB: 4 });
  applyCommand(s, { type: 'CreateTopic', name: 'other', partitions: 2, replicationFactor: 2, minIsr: 1 });
  applyCommand(s, { type: 'AddProducer', topicId: 'other', id: 'other-producer' });
  const before = structuredClone({ move: s.reassignment, client: s.producers[1], partitions: s.partitions.filter(p => p.topicId === 'other') });
  expand(s); assert.deepEqual(s.reassignment, before.move); assert.deepEqual(s.producers[1], before.client); assert.deepEqual(s.partitions.filter(p => p.topicId === 'other'), before.partitions);
  advance(s, 30000); assert.equal(s.reassignment.phase, 'awaiting-verification'); assertInvariants(s);
});
test('partition expansion and discovery replay exactly across save/import', () => {
  const session = createSession(); advance(session.state, 2400); dispatch(session, { type: 'AddBroker' });
  dispatch(session, { type: 'ConfigureGroup', groupId: 'analytics', changes: { offsetReset: 'earliest', members: 8 } });
  dispatch(session, { type: 'IncreasePartitions', topicId: 'orders.events', totalCount: 10 }); advance(session.state, 5000);
  const loaded = loadRun(saveRun(session)); assert.deepEqual(loaded.session, session);
});
