/** Destructive ONLY to this project's named disposable Docker Compose resources. */
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { createState, applyCommand, advance, canWrite } from '../../dist/modules/packages/simulator/src/index.js';
const directory = 'artifacts/kafka'; mkdirSync(directory, { recursive: true });
const report = { profile: 'kafka-4.1.2-classic-elr0-v1', status: 'running', checks: [] };
const composeArgs = ['compose', '-p', 'kafka-flight-lab-validation', '-f', 'infra/kafka/compose.yaml', '--profile', 'validation'];
function docker(args, timeout = 240000) {
  const result = spawnSync('docker', args, { encoding: 'utf8', timeout, maxBuffer: 16 * 1024 * 1024 });
  if (result.error || result.status !== 0) throw new Error(`docker ${args.join(' ')} failed:\n${result.error?.message || ''}\n${result.stdout || ''}\n${result.stderr || ''}`);
  return result.stdout;
}
function compose(args, timeout) { return docker([...composeArgs, ...args], timeout); }
function probe(...args) {
  const output = compose(['run', '--rm', '--no-deps', 'probe', ...args]);
  const line = output.split('\n').find(line => line.startsWith('FLIGHT_RESULT='));
  if (!line) throw new Error(`No successful probe result: ${output}`);
  return JSON.parse(line.slice('FLIGHT_RESULT='.length));
}
function pass(name) { report.checks.push({ name, passed: true }); console.log(`PASS ${name}`); }
let started = false;
try {
  docker(['info'], 10000); docker(['compose', 'version'], 10000);
  // Never inherit stale topics/features from a previous contract run.
  compose(['down', '-v', '--remove-orphans']); started = true;
  compose(['up', '-d', '--wait', '--wait-timeout', '180', 'controller-1', 'controller-2', 'controller-3', 'broker-1', 'broker-2', 'broker-3']);
  compose(['run', '--rm', '--no-deps', 'client-libs']);
  probe('setup'); pass('pinned metadata profile, ELR disabled, RF=3, minimum ISR=2');
  const state = createState(); advance(state, 3000);
  probe('produce', 'healthy'); probe('read', '12'); assert.ok(state.partitions.every(p => canWrite(state, p)));
  pass('healthy writes acknowledged and readable');
  compose(['stop', '-t', '1', 'broker-1']); probe('isr', '2');
  applyCommand(state, { type: 'StopBroker', brokerId: 'b1' }); advance(state, 3000);
  assert.ok(state.partitions.every(p => canWrite(state, p))); probe('produce', 'one-down'); probe('read', '24');
  pass('one broker down: writes resume after clean failover');
  compose(['stop', '-t', '1', 'broker-2']); probe('isr', '1');
  applyCommand(state, { type: 'StopBroker', brokerId: 'b2' }); advance(state, 3000);
  assert.ok(state.partitions.every(p => !canWrite(state, p))); probe('reject');
  pass('two brokers down: ISR rejection, not a generic connectivity timeout');
  compose(['start', 'broker-1', 'broker-2']); probe('isr', '3');
  applyCommand(state, { type: 'RestoreBrokers' }); advance(state, 5000);
  assert.ok(state.partitions.every(p => canWrite(state, p))); probe('produce', 'restored'); probe('read', '36');
  pass('replica recovery restores availability and retains acknowledged data');
  compose(['up', '-d', '--wait', '--wait-timeout', '120', 'broker-4']); probe('reassign');
  applyCommand(state, { type: 'AddBroker' });
  applyCommand(state, { type: 'MoveReplica', partitionId: 'orders.events:0', source: 'b3', target: 'b4', throttleMiB: 4 });
  advance(state, 60000); assert.equal(state.reassignment.phase, 'awaiting-verification');
  applyCommand(state, { type: 'VerifyReassignment' }); assert.equal(state.reassignment.throttleActive, false);
  pass('follower reassignment completes, retains data, and removes temporary throttles');
  probe('expand');
  const existing = structuredClone(state.partitions);
  applyCommand(state, { type: 'IncreasePartitions', topicId: 'orders.events', totalCount: 8 });
  assert.deepEqual(state.partitions.slice(0, 6), existing);
  assert.ok(state.partitions.slice(6).every(p => p.end === 0 && p.replicas.length === 3));
  assert.throws(() => applyCommand(state, { type: 'IncreasePartitions', topicId: 'orders.events', totalCount: 6 }));
  advance(state, 3000); assert.equal(state.groups[0].knownPartitions.length, 8);
  pass('partition expansion: old logs/placement preserved, new logs empty, RF/minISR unchanged, shrink rejected, subscription discovers new partitions');
  report.status = 'passed';
} catch (error) {
  report.status = started ? 'failed' : 'not-run'; report.error = error.message;
  console.error(error.message); process.exitCode = 1;
} finally {
  if (started) {
    const logs = spawnSync('docker', [...composeArgs, 'logs', '--no-color'], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, timeout: 20000 });
    writeFileSync(`${directory}/compose.log`, (logs.stdout || '') + (logs.stderr || ''));
    if (process.env.KEEP_KAFKA !== '1') {
      try { compose(['down', '-v', '--remove-orphans']); } catch (error) { report.cleanupError = error.message; process.exitCode = 1; }
    }
  }
  writeFileSync(`${directory}/result.json`, JSON.stringify(report, null, 2) + '\n');
}
