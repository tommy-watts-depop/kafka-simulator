import { installLearning } from './learning.js';
import type { LearningUi } from './learning.js';
import { nextGuidance } from '../../../packages/scenarios/src/guidance.js';
import type { Command } from '../../../packages/simulator/src/index.js';
import { PROFILE, LIMITS, validateCommand, planPartitionIncrease } from '../../../packages/simulator/src/index.js';
import { SCENARIOS } from '../../../packages/scenarios/src/index.js';
import type { ScenarioId } from '../../../packages/scenarios/src/index.js';
import { parseRun } from '../../../packages/session/src/index.js';
import type { SavedRun } from '../../../packages/session/src/index.js';
import type { Request, Response, ViewState } from './protocol.js';
import { el, escape, icon, time } from './dom.js';
import { render } from './render.js';
import { installCanvasInteractions } from './topology.js';
import type { Selection } from './topology.js';
import { storeRun, readRun } from './storage.js';
const worker = new Worker(new URL('./simulation.worker.js', import.meta.url), { type: 'module', name: 'kafka-simulation' });
const selection: Selection = { topicId: 'orders.events', brokerId: 'b1', partitionId: 'orders.events:0', producerId: 'checkout-service', groupId: 'analytics', layout: {} };
let view: ViewState | null = null;
let learning: LearningUi | undefined;
let showHint = 0;
let toastTimer = 0;
let requestId = 0;
let lastAutosaveMs = 0;
let autosaveBusy = false;
let storageDisabled = false;
const pending = new Map<number, { resolve: (run: SavedRun) => void; reject: (error: Error) => void; timer: number }>();
const send = (request: Request): void => worker.postMessage(request);
const refresh = (): void => { if (view) { render(view, selection, showHint); learning?.update(view, selection); } };
function notify(message: string, error = false): void {
  const toast = el('toast'); toast.textContent = message; toast.classList.toggle('error', error); toast.hidden = false;
  window.clearTimeout(toastTimer); toastTimer = window.setTimeout(() => { toast.hidden = true; }, error ? 9000 : 4500);
}
function command(value: Command): void {
  if (!view) return;
  try { validateCommand(view.state, value); send({ kind: 'command', command: value }); }
  catch (error) { notify(error instanceof Error ? error.message : 'Invalid change.', true); }
}
function getRun(): Promise<SavedRun> {
  return new Promise((resolve, reject) => {
    const id = ++requestId;
    const timer = window.setTimeout(() => { pending.delete(id); reject(new Error('The simulator did not respond. Export could not be completed.')); }, 10000);
    pending.set(id, { resolve, reject, timer });
    send({ kind: 'export', requestId: id, layout: selection.layout });
  });
}
worker.onmessage = (event: MessageEvent<Response>) => {
  const response = event.data;
  if (response.kind === 'state') {
    const newScenario = view?.scenarioId !== response.view.scenarioId;
    view = response.view;
    if (newScenario) showHint = 0;
    refresh();
    if (!storageDisabled && !autosaveBusy && !view.replay && view.state.nowMs - lastAutosaveMs >= 10000) {
      lastAutosaveMs = view.state.nowMs; autosaveBusy = true;
      void getRun().then(run => storeRun(run, 'autosave')).then(() => { el('saved-state').textContent = `Autosaved ${time(lastAutosaveMs)}`; }).catch(() => { storageDisabled = true; notify('Browser autosave is unavailable. Use Export to keep your experiment.', true); }).finally(() => { autosaveBusy = false; });
    }
  } else if (response.kind === 'error') notify(response.message, true);
  else if (response.kind === 'layout') { selection.layout = response.layout; refresh(); }
  else {
    const task = pending.get(response.requestId);
    if (task) { clearTimeout(task.timer); task.resolve(response.run); pending.delete(response.requestId); }
  }
};
worker.onerror = event => {
  notify(`Simulation worker failed: ${event.message || 'unknown error'}. Reload the page; your last saved run is retained.`, true);
  for (const task of pending.values()) { clearTimeout(task.timer); task.reject(new Error('Simulation worker unavailable.')); }
  pending.clear();
};
function initialise(id: ScenarioId): void {
  selection.layout = {}; selection.brokerId = 'b1'; selection.topicId = 'orders.events'; selection.partitionId = 'orders.events:0'; lastAutosaveMs = 0; showHint = 0;
  send({ kind: 'init', scenarioId: id });
}
function dialog(title: string, body: string, onSubmit?: (data: FormData) => void): void {
  const modal = el<HTMLDialogElement>('dialog');
  el('dialog-title').textContent = title; el('dialog-body').innerHTML = body;
  const form = modal.querySelector('form');
  form?.addEventListener('submit', event => {
    event.preventDefault();
    try { onSubmit?.(new FormData(form)); modal.close(); }
    catch (error) { const node = modal.querySelector('.form-error'); if (node) node.textContent = error instanceof Error ? error.message : 'Invalid input.'; }
  });
  if (!modal.open) modal.showModal();
}
function changingRun(id: ScenarioId): void {
  if (!view || view.state.nowMs < 1000) { initialise(id); return; }
  send({ kind: 'play', playing: false });
  dialog('Start a new experiment?', '<form class="dialog-form"><p>This replaces the current run. Your manual checkpoint remains available with Load. Export or Save first to preserve unsaved changes.</p><div class="form-actions"><button type="button" class="btn ghost" id="cancel-reset">Cancel</button><button type="submit" class="btn primary">Start new run</button></div></form>', () => initialise(id));
  el('cancel-reset').onclick = () => el<HTMLDialogElement>('dialog').close();
}
el('brand-icon').innerHTML = icon('branch');
el('reset').innerHTML = `${icon('reset')}Reset`;
const ids: ScenarioId[] = ['outage', 'cpu', 'reassignment', 'lag'];
el('scenarios').innerHTML = ids.map((id, index) => `<button class="scenario ${id}" data-scenario="${id}" aria-pressed="false"><span class="scenario-icon">${icon(['server', 'cpu', 'move', 'clock'][index])}</span><span><strong>0${index + 1}&nbsp; ${escape(SCENARIOS[id].title)}</strong><small>${escape(SCENARIOS[id].subtitle)}</small></span><span class="scenario-arrow">&#8599;</span></button>`).join('');
el('scenarios').addEventListener('click', event => { const target = (event.target as Element).closest<HTMLButtonElement>('[data-scenario]'); if (target) changingRun(target.dataset.scenario as ScenarioId); });
el('sandbox-tab').onclick = () => changingRun('sandbox');
el('reset').onclick = () => changingRun('sandbox');
el('play').onclick = () => { if (view) send({ kind: 'play', playing: !view.playing }); };
el('step').onclick = () => send({ kind: 'step' });
el('speed').onchange = () => send({ kind: 'speed', value: Number(el<HTMLSelectElement>('speed').value) });
el('replay').onclick = () => { send({ kind: 'replay' }); notify('Replaying recorded commands. Editing a setting creates a new branch.'); };
el('rewind').onclick = () => { if (view) send({ kind: 'seek', atMs: Math.max(0, view.state.nowMs - 5000) }); };
el('scrubber').onchange = () => send({ kind: 'seek', atMs: Number(el<HTMLInputElement>('scrubber').value) });
el('topic-select').onchange = () => { selection.topicId = el<HTMLSelectElement>('topic-select').value; refresh(); };
el('producer-select').onchange = () => { selection.producerId = el<HTMLSelectElement>('producer-select').value; refresh(); };
el('group-select').onchange = () => { selection.groupId = el<HTMLSelectElement>('group-select').value; refresh(); };
el('toggle-broker').onclick = () => { if (view) command({ type: view.state.brokers.find(b => b.id === selection.brokerId)!.up ? 'StopBroker' : 'StartBroker', brokerId: selection.brokerId }); };
el('restore').onclick = () => command({ type: 'RestoreBrokers' });
el('add-broker').onclick = () => command({ type: 'AddBroker' });
el('hint').onclick = () => { showHint = (showHint + 1) % 4; refresh(); };
function selectExercise(): void {
  selection.topicId = 'orders.events'; selection.producerId = 'checkout-service'; selection.groupId = 'analytics'; refresh();
}
el('locate-hint').onclick = () => {
  if (!view) return;
  const guidance = nextGuidance(view.state, view.scenarioId);
  if (guidance.control) { selectExercise(); learning?.revealControl(guidance.control); const target = el(guidance.control); target.scrollIntoView({ block: 'center', behavior: 'instant' }); target.focus(); }
};
el('apply-hint').onclick = () => { selectExercise(); send({ kind: 'assist-step' }); };
el('auto-solve').onclick = () => {
  if (!view) return;
  if (view.assistance.running) { send({ kind: 'assist-stop' }); return; }
  send({ kind: 'play', playing: false });
  dialog('Run a guided solution?', `<form class="dialog-form"><p><strong>${escape(SCENARIOS[view.scenarioId].title)}</strong> will be solved through normal controls, one action at a time. The walkthrough starts from your current state; it does not reset the exercise.</p><p>It preserves the required workload and durability, waits for copying and backlog recovery, and uses the same ten-second verification window. Every edit is recorded for replay.</p><div class="dialog-note">This is a bounded teaching recipe, not an automatic production incident responder. Completion is labelled <strong>assisted</strong>. Extra topics or clients require manual diagnosis. Editing any control stops the walkthrough. Stop autosolve retains changes already made.</div><div class="form-actions"><button class="btn primary" type="submit">Start walkthrough</button></div></form>`, () => { selectExercise(); showHint = 3; send({ kind: 'assist-start' }); });
};
el('dialog-close').onclick = () => el<HTMLDialogElement>('dialog').close();
function slider(id: string, label: (n: number) => string, change: (value: number) => Command): void {
  const input = el<HTMLInputElement>(id);
  input.addEventListener('input', () => { el(`${id}-output`).textContent = label(Number(input.value)); });
  input.addEventListener('change', () => command(change(Number(input.value))));
}
slider('rate', n => `${n.toLocaleString('en-GB')} /s`, rate => ({ type: 'ConfigureProducer', producerId: selection.producerId, changes: { rate } }));
slider('skew', n => `${n}%`, hotKeyPercent => ({ type: 'ConfigureProducer', producerId: selection.producerId, changes: { hotKeyPercent } }));
slider('linger', n => `${n} ms`, lingerMs => ({ type: 'ConfigureProducer', producerId: selection.producerId, changes: { lingerMs } }));
slider('members', n => `${n} members`, members => ({ type: 'ConfigureGroup', groupId: selection.groupId, changes: { members } }));
slider('capacity', n => `${n.toLocaleString('en-GB')} /s`, capacityPerMember => ({ type: 'ConfigureGroup', groupId: selection.groupId, changes: { capacityPerMember } }));
slider('throttle', n => `${n} MiB/s`, value => ({ type: 'SetCopyThrottle', value }));
el('batch').onchange = () => command({ type: 'ConfigureProducer', producerId: selection.producerId, changes: { batchBytes: Number(el<HTMLSelectElement>('batch').value) } });
el('min-isr').onchange = () => command({ type: 'SetMinIsr', topicId: selection.topicId, value: Number(el<HTMLSelectElement>('min-isr').value) });
el('offset-reset').onchange = () => command({ type: 'ConfigureGroup', groupId: selection.groupId, changes: { offsetReset: el<HTMLSelectElement>('offset-reset').value as 'earliest' | 'latest' } });
el('auto-commit').onchange = () => command({ type: 'ConfigureGroup', groupId: selection.groupId, changes: { autoCommit: el<HTMLInputElement>('auto-commit').checked } });
el('commit').onclick = () => command({ type: 'CommitOffsets', groupId: selection.groupId });
el('restart-group').onclick = () => command({ type: 'RestartConsumerGroup', groupId: selection.groupId });
el('verify').onclick = () => command({ type: 'VerifyReassignment' });
const formEnd = '<p class="form-error" role="alert"></p><div class="form-actions"><button class="btn primary" type="submit">Apply change</button></div></form>';
el('increase-partitions').onclick = () => {
  if (!view) return;
  const topic = view.state.topics.find(t => t.id === selection.topicId)!;
  const maximum = Math.min(LIMITS.partitionsPerTopic, topic.partitions.length + LIMITS.partitions - view.state.partitions.length);
  send({ kind: 'play', playing: false });
  dialog('Increase partitions', `<form class="dialog-form"><p>Expand <strong>${escape(topic.name)}</strong> from <strong>${topic.partitions.length}</strong> partitions. Enter the <strong>new total</strong>, not the number to add.</p><label for="new-partition-total">New total partitions<input id="new-partition-total" name="total" type="number" min="${topic.partitions.length + 1}" max="${maximum}" value="${Math.min(maximum, topic.partitions.length + 1)}" step="1" required></label><div id="partition-preview" class="placement-preview" aria-live="polite"></div><div class="dialog-note"><strong>Kafka constraints and consequences</strong><ul><li>This is increase-only. Existing records, partition IDs, replica placement and offsets are not redistributed.</li><li>New partitions start empty. Replication factor ${topic.replicationFactor} and minimum ISR ${topic.minIsr} stay unchanged.</li><li>Future keyed records may map differently, affecting per-key ordering. This aggregate simulator does not hash individual keys; explicit P0 skew remains on P0.</li><li>Producers discover new metadata; consumer groups reassign ownership. With <code>auto.offset.reset=latest</code>, new partitions can contain records before the group starts reading them.</li></ul></div><p class="config-note">Preview uses this simulator's deterministic placement, not Kafka's exact allocator. ${LIMITS.partitionsPerTopic} partitions/topic is a simulator limit. Ready online brokers are required here. Client discovery timings are illustrative.</p><pre class="command-preview" id="partition-cli"></pre><p><a href="https://kafka.apache.org/41/operations/basic-kafka-operations/" target="_blank" rel="noopener noreferrer">Kafka topic operations reference</a></p><label class="check-row"><input id="expansion-confirm" type="checkbox" required> I understand this cannot be undone in-place; replay rewind is not a Kafka rollback.</label>${formEnd}`, data => {
    const value: Command = { type: 'IncreasePartitions', topicId: topic.id, totalCount: Number(data.get('total')) };
    validateCommand(view!.state, value); send({ kind: 'command', command: value });
    notify('Partitions added. The simulation is paused; press Play to see client discovery and consumer reassignment.');
  });
  const preview = (): void => {
    const total = Number(el<HTMLInputElement>('new-partition-total').value);
    const submit = el('dialog-body').querySelector<HTMLButtonElement>('button[type="submit"]')!;
    try {
      const placements = planPartitionIncrease(view!.state, topic.id, total);
      el('partition-preview').innerHTML = `<p><strong>${placements.length} new partition${placements.length === 1 ? '' : 's'}</strong> / existing P0-P${topic.partitions.length - 1} untouched</p><table><caption class="sr-only">New partition placement</caption><thead><tr><th>Partition</th><th>Leader</th><th>Followers</th></tr></thead><tbody>${placements.map(p => `<tr><td>P${p.index}</td><td>${p.replicaIds[0].toUpperCase()}</td><td>${p.replicaIds.slice(1).map(id => id.toUpperCase()).join(', ') || 'None'}</td></tr>`).join('')}</tbody></table>`;
      el('partition-cli').textContent = `# Equivalent real Kafka operation (not executed)\nkafka-topics.sh --bootstrap-server localhost:9092 --alter --topic ${topic.name} --partitions ${total}`;
      submit.disabled = false;
    } catch (error) { el('partition-preview').textContent = error instanceof Error ? error.message : 'Invalid partition count.'; el('partition-cli').textContent = ''; submit.disabled = true; }
  };
  el('new-partition-total').addEventListener('input', preview); preview();
};
el('add-topic').onclick = () => {
  if (!view) return;
  dialog('Create a topic', `<form class="dialog-form"><p>Add a topic independently, then attach a producer and consumer group with the + buttons in the control room.</p><label>Topic name<input name="name" required maxlength="48" value="payments.events"></label><div class="form-row"><label>Partitions<input type="number" name="partitions" min="1" max="12" value="3" required></label><label>Replication factor<input type="number" name="rf" min="1" max="${view.state.brokers.length}" value="3" required></label></div><label>Minimum ISR<input type="number" name="minIsr" min="1" max="6" value="2" required></label>${formEnd}`, data => {
    const value: Command = { type: 'CreateTopic', name: String(data.get('name')), partitions: Number(data.get('partitions')), replicationFactor: Number(data.get('rf')), minIsr: Number(data.get('minIsr')) };
    validateCommand(view!.state, value); send({ kind: 'command', command: value }); selection.topicId = value.name;
  });
};
function addClient(kind: 'AddProducer' | 'AddConsumerGroup'): void {
  const producer = kind === 'AddProducer';
  dialog(producer ? 'Add a producer' : 'Add a consumer group', `<form class="dialog-form"><p>Attach a ${producer ? 'producer' : 'consumer group'} to <strong>${escape(selection.topicId)}</strong>. ${producer ? '' : 'New groups start at the current readable end.'}</p><label>${producer ? 'Producer' : 'Group'} name<input name="id" required maxlength="48" value="${producer ? 'payment-service' : 'fraud-detection'}"></label>${formEnd}`, data => {
    const value: Command = { type: kind, topicId: selection.topicId, id: String(data.get('id')) };
    validateCommand(view!.state, value); send({ kind: 'command', command: value });
    if (producer) selection.producerId = String(data.get('id')); else selection.groupId = String(data.get('id'));
  });
}
el('add-producer').onclick = () => addClient('AddProducer');
el('add-group').onclick = () => addClient('AddConsumerGroup');
el('move').onclick = () => {
  if (!view) return;
  const partition = view.state.partitions.find(p => p.id === selection.partitionId)!;
  const sources = partition.replicas.filter(r => r.brokerId !== partition.leader);
  const destinations = view.state.brokers.filter(b => b.up && !partition.replicas.some(r => r.brokerId === b.id));
  if (!destinations.length) { notify('Add an empty broker first, or select a partition with an eligible destination.'); return; }
  if (!sources.length) { notify('This partition has no follower to move. RF=1 moves are outside this profile.'); return; }
  dialog('Plan a follower reassignment', `<form class="dialog-form"><p>Partition <strong>${escape(partition.id)}</strong>. The old replica stays in place while the new replica copies and catches up.</p><div class="form-row"><label>Replace follower<select name="source">${sources.map(r => `<option value="${r.brokerId}">${r.brokerId.toUpperCase()}</option>`).join('')}</select></label><label>Destination<select name="target">${destinations.map(b => `<option value="${b.id}">${b.id.toUpperCase()}</option>`).join('')}</select></label></div><label>Copy throttle, MiB/s<input type="number" name="throttle" min="1" max="32" value="4" required></label><p class="dialog-note">Higher bandwidth can compete with application traffic. Completion requires catch-up, followed by explicit verification and throttle cleanup.</p>${formEnd}`, data => {
    const value: Command = { type: 'MoveReplica', partitionId: partition.id, source: String(data.get('source')), target: String(data.get('target')), throttleMiB: Number(data.get('throttle')) };
    validateCommand(view!.state, value); send({ kind: 'command', command: value });
  });
};
el('save').onclick = () => { void getRun().then(run => storeRun(run)).then(() => { el('saved-state').textContent = 'Manual checkpoint saved'; notify('Checkpoint saved in this browser. Export creates a portable file.'); }).catch(error => notify(String(error), true)); };
el('load').onclick = () => {
  send({ kind: 'play', playing: false });
  void Promise.all([readRun(), readRun('autosave')]).then(([manual, automatic]) => {
    if (!manual && !automatic) { notify('No saved runs in this browser yet.'); return; }
    const option = (entry: typeof manual, id: string, label: string) => entry ? `<button class="btn full" id="${id}">${label}: ${escape(SCENARIOS[entry.run.scenarioId].title)} / ${time(entry.run.cursorMs)}</button>` : '';
    dialog('Load a saved experiment', `<p>Loading replaces your current experiment and pauses at the saved position. Export your current run first to keep it.</p><div class="divider"></div><div class="dialog-form">${option(manual, 'load-manual', 'Manual checkpoint')}${option(automatic, 'load-auto', 'Autosave')}</div>`);
    if (manual) el('load-manual').onclick = () => { send({ kind: 'import', run: manual.run }); el<HTMLDialogElement>('dialog').close(); };
    if (automatic) el('load-auto').onclick = () => { send({ kind: 'import', run: automatic.run }); el<HTMLDialogElement>('dialog').close(); };
  }).catch(error => notify(String(error), true));
};
el('export').onclick = () => {
  void getRun().then(run => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(run, null, 2)], { type: 'application/json' }));
    const anchor = document.createElement('a'); anchor.href = url; anchor.download = `kafka-flight-lab-${run.scenarioId}-${run.cursorMs}.json`; anchor.click(); setTimeout(() => URL.revokeObjectURL(url), 5000);
    notify('Experiment exported. The file includes the engine version and command history.');
  }).catch(error => notify(String(error), true));
};
el('import').onclick = () => el<HTMLInputElement>('import-file').click();
el('import-file').onchange = () => {
  const input = el<HTMLInputElement>('import-file'); const file = input.files?.[0];
  if (!file) return;
  if (file.size > 1024 * 1024) { notify('Saved runs are limited to 1 MiB.', true); input.value = ''; return; }
  send({ kind: 'play', playing: false });
  void file.text().then(json => {
    const run = parseRun(json);
    dialog('Import an experiment?', `<form class="dialog-form"><p>Load <strong>${escape(SCENARIOS[run.scenarioId].title)}</strong> at ${time(run.cursorMs)} with ${run.journal.length} recorded commands? This replaces the current experiment.</p>${formEnd}`, () => send({ kind: 'import', run }));
  }).catch(error => notify(error instanceof Error ? error.message : 'Invalid file.', true)).finally(() => { input.value = ''; });
};
el('about').onclick = () => dialog('Model & limitations', `<h3>A simulator, not a production console</h3><p>No cluster credentials, backend, telemetry or Kafka connection. Everything runs in your browser; saved runs use browser storage or exported JSON.</p><h3>Versioned behaviour profile</h3><p><strong>Kafka ${PROFILE.brokerVersion}</strong> semantics subset, metadata ${PROFILE.metadataVersion}, ELR disabled, ordinary classic consumer groups, acks=all, unclean election disabled. Controllers remain healthy. The Docker conformance fixture is separate from the app.</p><h3>Explicitly simplified</h3><p>20 ms virtual steps, fixed-size 1 KiB records, deterministic round-robin assignment, fixed detection and election delays, no automatic producer retries, no transactions, retention, security, quotas or disk failures. Reassignment moves one follower at a time. CPU, timing and throughput are teaching estimates, never sizing guidance.</p><p>Batch settings take effect through an abstracted client-recreation boundary. Safe periodic commits happen after processing; Java poll-driven auto-commit and coordinator availability are not reproduced. The seed is saved; this profile uses no randomness. Partition expansion preserves old logs and offsets. Producer metadata discovery is 400 simulated ms; group discovery is 600 ms followed by 600 ms assignment delay. These are teaching timings, not Kafka defaults. New partition offsets follow earliest/latest only when no position exists. Aggregated traffic does not implement individual key hashing.</p><h3>Guided solutions</h3><p>Progressive hints adapt to state. Autosolve is a bounded recipe for the four stock exercises, using normal validated commands. It does not lower workload or durability, force metrics, or bypass verification. Manual edits stop automatic changes. Runs are labelled assisted and all changes are replayable. Unsupported custom topologies fail closed.</p><h3>Replay and limits</h3><p>Six brokers, four topics, 12 partitions per topic / 48 total, six producers and six groups. Runs last at most 15 simulated minutes and accept 2,000 edits. Exact replay requires the same engine and scenario version. The canvas layout is independent of simulation state.</p><h3>Controls and accessibility</h3><p>Space pauses outside controls. Step advances one simulated second. Select a node header and use Alt + arrow keys to move it. Reduced-motion preferences disable animated traffic. Background tabs pause automatically.</p><h3>References</h3><p><a href="https://kafka.apache.org/41/configuration/topic-configs/" target="_blank" rel="noopener noreferrer">Topic configuration</a> &middot; <a href="https://kafka.apache.org/41/configuration/producer-configs/" target="_blank" rel="noopener noreferrer">Producer configuration</a> &middot; <a href="https://kafka.apache.org/41/operations/basic-kafka-operations/" target="_blank" rel="noopener noreferrer">Operational procedures</a></p>`);
learning = installLearning({ pause: () => send({ kind: 'play', playing: false }), notify, about: () => el('about').click() });
installCanvasInteractions(selection, (kind, id, owner) => {
  if (kind === 'broker') selection.brokerId = id;
  else if (kind === 'partition') { selection.partitionId = id; if (owner) selection.brokerId = owner; }
  else if (kind === 'producer') selection.producerId = id;
  else if (kind === 'group') selection.groupId = id;
  refresh();
}, refresh);
document.addEventListener('keydown', event => {
  if (event.code !== 'Space' || (event.target as Element).closest('button,input,select,textarea,[role="button"],[contenteditable="true"]') || el<HTMLDialogElement>('dialog').open || el<HTMLDialogElement>('help-dialog').open || !el('knowledge-page').hidden) return;
  event.preventDefault(); if (view) send({ kind: 'play', playing: !view.playing });
});
document.addEventListener('visibilitychange', () => { if (document.hidden) send({ kind: 'play', playing: false }); });
window.addEventListener('pagehide', () => worker.terminate(), { once: true });
send({ kind: 'init', scenarioId: 'sandbox' });
