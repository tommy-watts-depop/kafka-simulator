/** A reference workload measurement, not a Kafka sizing benchmark or release SLO. */
import { performance } from 'node:perf_hooks';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createSession, dispatch, saveRun, loadRun } from '../dist/modules/packages/session/src/index.js';
import { advance, assertInvariants } from '../dist/modules/packages/simulator/src/index.js';
const session = createSession();
for (let n = 0; n < 3; n++) dispatch(session, { type: 'AddBroker' });
for (let n = 0; n < 3; n++) {
  const name = `topic-${n}`;
  dispatch(session, { type: 'CreateTopic', name, partitions: 12, replicationFactor: 3, minIsr: 2 });
  dispatch(session, { type: 'AddProducer', topicId: name, id: `producer-${n}` });
  dispatch(session, { type: 'AddConsumerGroup', topicId: name, id: `group-${n}` });
}
for (let n = 3; n < 5; n++) {
  dispatch(session, { type: 'AddProducer', topicId: 'orders.events', id: `producer-${n}` });
  dispatch(session, { type: 'AddConsumerGroup', topicId: 'orders.events', id: `group-${n}` });
}
const start = performance.now(); advance(session.state, 60000); const advanceMs = performance.now() - start;
assertInvariants(session.state);
const run = saveRun(session); const replayStart = performance.now(); const loaded = loadRun(run); const replayMs = performance.now() - replayStart;
assertInvariants(loaded.session.state);
const result = {
  purpose: 'Reference measurement only; not production capacity or browser frame-rate evidence.',
  node: process.version, platform: process.platform, arch: process.arch,
  topology: { brokers: 6, partitions: 42, producers: 6, groups: 6 }, simulatedMs: 60000,
  advanceMs: Math.round(advanceMs), replayMs: Math.round(replayMs), savedRunBytes: Buffer.byteLength(JSON.stringify(run)),
};
mkdirSync('artifacts', { recursive: true }); writeFileSync('artifacts/benchmark.json', JSON.stringify(result, null, 2) + '\n');
console.log(JSON.stringify(result, null, 2));
