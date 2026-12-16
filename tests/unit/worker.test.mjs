import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import vm from 'node:vm';
execFileSync(process.execPath, ['scripts/test-bundle.mjs']);
const source = readFileSync('artifacts/browser-transport/worker.js', 'utf8');
function worker() {
  const messages = []; let tick;
  const scope = { postMessage: message => messages.push(structuredClone(message)), onmessage: null };
  const context = vm.createContext({ self: scope, setInterval: callback => { tick = callback; }, structuredClone, console });
  new vm.Script(source).runInContext(context);
  const send = request => { messages.length = 0; scope.onmessage({ data: request }); return messages; };
  const view = () => messages.findLast(m => m.kind === 'state')?.view;
  const exportRun = () => send({ kind: 'export', requestId: 1, layout: {} }).find(m => m.kind === 'run').run;
  send({ kind: 'play', playing: false });
  return { send, view, exportRun, tick: () => tick() };
}
test('worker advances virtual time only while playing; step advances exactly one second', () => {
  const w = worker(); for (let n = 0; n < 10; n++) w.tick();
  w.send({ kind: 'step' }); assert.equal(w.view().state.nowMs, 1000);
  w.send({ kind: 'play', playing: true }); for (let n = 0; n < 20; n++) w.tick();
  assert.equal(w.view().state.nowMs, 2000);
});
test('worker replays timestamped edits to exactly the original state and journal', () => {
  const w = worker(); w.send({ kind: 'step' });
  w.send({ kind: 'command', command: { type: 'StopBroker', brokerId: 'b1' } });
  w.send({ kind: 'step' }); w.send({ kind: 'command', command: { type: 'RestoreBrokers' } });
  w.send({ kind: 'step' }); const before = w.view().state; const run = w.exportRun();
  w.send({ kind: 'replay' }); for (let n = 0; n < 80; n++) w.tick();
  assert.equal(w.view().playing, false); assert.deepEqual(w.view().state, before);
  assert.deepEqual(w.exportRun(), run);
});
test('imported saved run can continue instead of being trapped at a replay boundary', () => {
  const w = worker(); w.send({ kind: 'step' }); const run = w.exportRun();
  w.send({ kind: 'import', run }); w.send({ kind: 'play', playing: true });
  for (let n = 0; n < 20; n++) w.tick(); assert.equal(w.view().state.nowMs, 2000);
});
test('invalid import is atomic and preserves the active run', () => {
  const w = worker(); w.send({ kind: 'step' }); const run = w.exportRun();
  const replies = w.send({ kind: 'import', run: { ...run, engineVersion: '999' } });
  assert.equal(replies[0].kind, 'error'); assert.deepEqual(w.exportRun(), run);
});
test('invalid replay edit retains future history; valid edit branches', () => {
  const w = worker(); w.send({ kind: 'step' }); w.send({ kind: 'step' });
  w.send({ kind: 'seek', atMs: 1000 });
  w.send({ kind: 'command', command: { type: 'StopBroker', brokerId: 'not-present' } });
  w.send({ kind: 'play', playing: false }); assert.equal(w.view().replayEndMs, 2000);
  w.send({ kind: 'command', command: { type: 'StopBroker', brokerId: 'b1' } });
  assert.equal(w.view().replay, false); assert.equal(w.exportRun().cursorMs, 1000);
});
test('restarting replay after a seek retains the full original recording', () => {
  const w = worker(); w.send({ kind: 'step' }); w.send({ kind: 'step' });
  w.send({ kind: 'seek', atMs: 1000 }); w.send({ kind: 'replay' });
  assert.equal(w.view().replayEndMs, 2000);
});
test('invalid speed and seek cannot corrupt a worker session', () => {
  const w = worker(); w.send({ kind: 'step' }); const before = w.exportRun();
  assert.equal(w.send({ kind: 'speed', value: 99 })[0].kind, 'error');
  assert.equal(w.send({ kind: 'seek', atMs: -20 })[0].kind, 'error');
  assert.deepEqual(w.exportRun(), before);
});
test('worker autosolve supports stop, pause, and manual intervention', () => {
  const w = worker(); w.send({ kind: 'init', scenarioId: 'cpu' }); w.send({ kind: 'assist-start' });
  assert.equal(w.view().assistance.running, true); assert.equal(w.view().assisted, true);
  w.send({ kind: 'play', playing: false }); const count = w.view().commandCount; for (let n = 0; n < 100; n++) w.tick();
  assert.equal(w.view().commandCount, count);
  w.send({ kind: 'command', command: { type: 'ConfigureProducer', producerId: 'checkout-service', changes: { lingerMs: 40 } } });
  assert.equal(w.view().assistance.running, false); assert.match(w.view().assistance.message, /Manual edit/);
  w.send({ kind: 'assist-start' }); w.send({ kind: 'assist-stop' }); assert.equal(w.view().playing, false); assert.equal(w.view().assistance.running, false);
});
test('worker guide records normal commands and exports assisted provenance without replay automation', () => {
  const w = worker(); w.send({ kind: 'init', scenarioId: 'cpu' }); w.send({ kind: 'play', playing: false });
  w.send({ kind: 'assist-step' }); assert.equal(w.view().commandCount, 1);
  const run = w.exportRun(); assert.equal(run.assisted, true); assert.equal(run.journal[0].command.type, 'ConfigureProducer');
  w.send({ kind: 'replay' }); assert.equal(w.view().assistance.running, false); assert.equal(w.view().assisted, true);
});
test('worker partition increase is validated and survives export/import', () => {
  const w = worker(); w.send({ kind: 'command', command: { type: 'IncreasePartitions', topicId: 'orders.events', totalCount: 9 } });
  assert.equal(w.view().state.partitions.length, 9); w.send({ kind: 'step' }); w.send({ kind: 'step' }); const run = w.exportRun();
  w.send({ kind: 'import', run }); assert.equal(w.view().state.groups[0].knownPartitions.length, 9); assert.deepEqual(w.exportRun(), run);
});
