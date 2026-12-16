import { test } from 'node:test';
import assert from 'node:assert/strict';
import { advance, assertInvariants } from '../../dist/modules/packages/simulator/src/index.js';
import { createSession, dispatch, saveRun, loadRun } from '../../dist/modules/packages/session/src/index.js';
import { nextGuidance } from '../../dist/modules/packages/scenarios/src/guidance.js';
import { assess } from '../../dist/modules/packages/scenarios/src/index.js';
import { startAssistance, updateAssistance, stopAssistance, applyGuidedStep } from '../../dist/modules/packages/session/src/assistance.js';
function run(session, assistant, limit = 170000) {
  for (let n = 0; n < limit / 20 && assistant.running; n++) { updateAssistance(session, assistant); advance(session.state, 20); }
}
for (const id of ['outage', 'cpu', 'reassignment', 'lag']) test(`${id}: guided commands reach normal completion and replay exactly`, () => {
  const session = createSession(id); advance(session.state, 8000);
  const assistant = startAssistance(session); run(session, assistant);
  assert.equal(assistant.status, 'complete', assistant.message); assert.equal(assess(session.state, id).completed, true);
  assert.ok(assess(session.state, id).stableSeconds >= 10); assert.ok(session.assisted); assert.ok(session.journal.length);
  assert.ok(session.state.producers[0].rate >= (id === 'cpu' ? 3000 : 720)); assert.ok(session.state.topics[0].minIsr >= 2);
  if (id === 'reassignment') { assert.equal(session.state.reassignment.phase, 'verified'); assert.equal(session.state.reassignment.throttleActive, false); }
  assertInvariants(session.state); assert.deepEqual(loadRun(saveRun(session)).session, session);
});
test('CPU walkthrough handles expanded original topic and extra broker without rebuilding the scenario', () => {
  const s = createSession('cpu'); dispatch(s, { type: 'AddBroker' }); dispatch(s, { type: 'IncreasePartitions', topicId: 'orders.events', totalCount: 12 }); advance(s.state, 5000);
  const assistant = startAssistance(s); run(s, assistant);
  assert.equal(assistant.status, 'complete', assistant.message); assert.equal(s.state.topics[0].partitions.length, 12); assert.equal(s.state.brokers.length, 4);
});
test('walkthrough recovers extra stopped brokers and restores, rather than weakens, minimum ISR', () => {
  const s = createSession('outage'); dispatch(s, { type: 'StopBroker', brokerId: 'b2' }); dispatch(s, { type: 'SetMinIsr', topicId: 'orders.events', value: 1 }); advance(s.state, 2000);
  const assistant = startAssistance(s); run(s, assistant); assert.equal(assistant.status, 'complete'); assert.equal(s.state.topics[0].minIsr, 2);
  assert.ok(!s.journal.slice(2).some(e => e.command.type === 'SetMinIsr' && e.command.value < 2));
});
test('a stopped reassignment destination is restarted, copied, verified and cleaned up', () => {
  const s = createSession('reassignment'); dispatch(s, { type: 'StopBroker', brokerId: 'b4' }); advance(s.state, 5000);
  const assistant = startAssistance(s); run(s, assistant); assert.equal(assistant.status, 'complete'); assert.equal(s.state.reassignment.throttleActive, false);
});
test('hints are read-only and become more specific as normal actions change state', () => {
  const s = createSession('cpu'), before = structuredClone(s); const first = nextGuidance(s.state, 'cpu'); assert.deepEqual(s, before);
  assert.equal(first.control, 'skew'); applyGuidedStep(s); assert.equal(nextGuidance(s.state, 'cpu').control, 'linger');
  assert.equal(s.journal.length, 1); assert.equal(s.assisted, true);
});
test('stop leaves applied work intact and makes no further edits', () => {
  const s = createSession('cpu'); const assistant = startAssistance(s); updateAssistance(s, assistant); const before = structuredClone(s);
  stopAssistance(assistant); updateAssistance(s, assistant); assert.deepEqual(s, before); assert.equal(assistant.running, false);
});
test('unsupported custom topology is not silently changed or claimed solved', () => {
  const s = createSession('cpu'); dispatch(s, { type: 'AddProducer', topicId: 'orders.events', id: 'extra' }); const before = structuredClone(s);
  assert.equal(nextGuidance(s.state, 'cpu').kind, 'blocked'); assert.throws(() => startAssistance(s), /additional workload/); assert.deepEqual(s, before);
});
test('sandbox has hints but no automatic definition of solved', () => {
  const s = createSession(); assert.equal(nextGuidance(s.state, 'sandbox').kind, 'explore'); assert.throws(() => startAssistance(s)); assert.equal(s.assisted, false);
});
test('walkthrough time bound stops without editing engine state or forcing success', () => {
  const s = createSession('cpu'); const assistant = startAssistance(s); assistant.startedAtMs = -180000;
  const before = structuredClone(s); updateAssistance(s, assistant); assert.equal(assistant.status, 'blocked'); assert.deepEqual(s, before); assert.equal(assess(s.state, 'cpu').completed, false);
});
test('applying a step while only observation is needed is rejected without a fake journal entry', () => {
  const s = createSession('outage'); applyGuidedStep(s); const before = structuredClone(s);
  assert.equal(nextGuidance(s.state, 'outage').kind, 'wait'); assert.throws(() => applyGuidedStep(s)); assert.deepEqual(s, before);
});

test('assistance completion stays in sync with normal recovery, including final verification', () => {
  for (const id of ['outage', 'cpu', 'reassignment', 'lag']) {
    const session = createSession(id); advance(session.state, 4000);
    const assistant = startAssistance(session);
    for (let n = 0; n < 170000 / 20 && assistant.running; n++) {
      advance(session.state, 20); updateAssistance(session, assistant);
      if (assess(session.state, id).completed) assert.equal(assistant.status, 'complete', id);
    }
    assert.equal(assistant.status, 'complete', id);
  }
});
