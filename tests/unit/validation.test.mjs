import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyCommand, createState, advance } from '../../dist/modules/packages/simulator/src/index.js';
import { createSession, dispatch, saveRun, parseRun, loadRun, replayTo } from '../../dist/modules/packages/session/src/index.js';
const invalid = [
  null, [], {}, { type: 'Nonsense' }, { type: 'AddBroker', extra: true },
  { type: 'StopBroker', brokerId: 'missing' },
  { type: 'SetMinIsr', topicId: 'orders.events', value: 0 },
  { type: 'SetMinIsr', topicId: 'orders.events', value: 4 },
  { type: 'ConfigureProducer', producerId: 'checkout-service', changes: { rate: -1 } },
  { type: 'ConfigureProducer', producerId: 'checkout-service', changes: { rate: NaN } },
  { type: 'ConfigureProducer', producerId: 'checkout-service', changes: { lingerMs: 5 } },
  { type: 'ConfigureProducer', producerId: 'checkout-service', changes: { batchBytes: 1025 } },
  { type: 'ConfigureProducer', producerId: 'checkout-service', changes: { acks: 0 } },
  { type: 'ConfigureGroup', groupId: 'analytics', changes: { members: 13 } },
  { type: 'ConfigureGroup', groupId: 'analytics', changes: { autoCommit: 'yes' } },
  { type: 'ConfigureGroup', groupId: 'analytics', changes: { extra: 1 } },
  { type: 'CreateTopic', name: '<script>alert(1)</script>', partitions: 1, replicationFactor: 1, minIsr: 1 },
  { type: 'CreateTopic', name: 'orders.events', partitions: 1, replicationFactor: 1, minIsr: 1 },
  { type: 'CreateTopic', name: 'constructor', partitions: 1, replicationFactor: 1, minIsr: 1 },
  { type: 'CreateTopic', name: 'too-many-replicas', partitions: 1, replicationFactor: 4, minIsr: 1 },
  { type: 'AddProducer', topicId: 'missing', id: 'new' },
  { type: 'AddConsumerGroup', topicId: 'orders.events', id: 'analytics' },
  { type: 'VerifyReassignment' }, { type: 'SetCopyThrottle', value: 4 },
  { type: 'MoveReplica', partitionId: 'orders.events:0', source: 'b1', target: 'b2', throttleMiB: 4 },
];
for (const [index, input] of invalid.entries()) test(`invalid command ${index + 1} is rejected atomically`, () => {
  const state = createState(); const before = structuredClone(state);
  assert.throws(() => applyCommand(state, input)); assert.deepEqual(state, before);
});
test('broker quota is enforced', () => {
  const s = createState(); for (let i = 0; i < 3; i++) applyCommand(s, { type: 'AddBroker' });
  assert.throws(() => applyCommand(s, { type: 'AddBroker' }), /six brokers/);
});
test('invalid commands do not enter the journal', () => {
  const session = createSession(); assert.throws(() => dispatch(session, { type: 'unknown' })); assert.equal(session.journal.length, 0);
});
test('export, import and replay exactly reconstruct the entire engine state', () => {
  const session = createSession(); advance(session.state, 2000);
  dispatch(session, { type: 'StopBroker', brokerId: 'b1' }); advance(session.state, 2000);
  dispatch(session, { type: 'RestoreBrokers' }); advance(session.state, 4000);
  dispatch(session, { type: 'ConfigureProducer', producerId: 'checkout-service', changes: { rate: 1200 } }); advance(session.state, 2000);
  const run = parseRun(JSON.stringify(saveRun(session, { 'broker:b1': { x: 250, y: 80 } })));
  const restored = loadRun(run);
  assert.deepEqual(restored.session.state, session.state);
  assert.deepEqual(restored.session.journal, session.journal);
  assert.deepEqual(restored.run.layout, { 'broker:b1': { x: 250, y: 80 } });
});
test('all scenario recipes replay exactly', () => {
  for (const scenario of ['sandbox', 'outage', 'cpu', 'reassignment', 'lag']) {
    const session = createSession(scenario); advance(session.state, 5000);
    assert.deepEqual(replayTo(saveRun(session)).state, session.state);
  }
});
test('equal-timestamp commands preserve insertion order', () => {
  const s = createSession();
  dispatch(s, { type: 'StopBroker', brokerId: 'b1' }); dispatch(s, { type: 'StartBroker', brokerId: 'b1' });
  const result = replayTo(saveRun(s)); assert.deepEqual(result.state, s.state); assert.ok(result.state.brokers[0].up);
});
test('rewind plus edit branches without future actions', () => {
  const s = createSession(); advance(s.state, 1000); dispatch(s, { type: 'StopBroker', brokerId: 'b1' });
  advance(s.state, 1000); dispatch(s, { type: 'StopBroker', brokerId: 'b2' }); advance(s.state, 1000);
  const branch = replayTo(saveRun(s), 1500 - 1500 % 20);
  dispatch(branch, { type: 'RestoreBrokers' });
  assert.equal(branch.journal.length, 2); assert.ok(branch.state.brokers.every(b => b.up));
  assert.ok(!branch.journal.some(e => e.command.type === 'StopBroker' && e.command.brokerId === 'b2'));
});
for (const [label, mutate] of [
  ['schema', r => { r.schemaVersion = 99; }],
  ['engine version', r => { r.engineVersion = '99.0'; }],
  ['profile', r => { r.profileId = 'other'; }],
  ['negative duration', r => { r.cursorMs = -1; }],
  ['unaligned time', r => { r.cursorMs = 21; }],
  ['excess duration', r => { r.cursorMs = 1000000; }],
  ['unknown field', r => { r.script = 'arbitrary code'; }],
  ['invalid layout', r => { r.layout = { x: { x: Infinity, y: 0 } }; }],
  ['future command', r => { r.journal.push({ atMs: 200, command: { type: 'AddBroker' } }); }],
  ['invalid command', r => { r.journal.push({ atMs: 0, command: { type: 'eval', code: 'no' } }); }],
]) test(`saved run rejects ${label}`, () => {
  const run = saveRun(createSession()); mutate(run); assert.throws(() => loadRun(run));
});
test('oversized and malformed imports are rejected', () => {
  assert.throws(() => parseRun('x'.repeat(1024 * 1024 + 1)), /1 MiB/);
  assert.throws(() => parseRun('{broken'));
});
test('out-of-order journal is rejected', () => {
  const run = saveRun(createSession()); run.cursorMs = 1000;
  run.journal = [{ atMs: 500, command: { type: 'AddBroker' } }, { atMs: 400, command: { type: 'AddBroker' } }];
  assert.throws(() => loadRun(run));
});
