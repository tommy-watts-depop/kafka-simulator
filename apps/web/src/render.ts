import { nextGuidance } from '../../../packages/scenarios/src/guidance.js';
import { SCENARIOS } from '../../../packages/scenarios/src/index.js';
import { canWrite, LIMITS } from '../../../packages/simulator/src/index.js';
import type { MetricSample } from '../../../packages/simulator/src/index.js';
import type { ViewState } from './protocol.js';
import { el, escape, number, setOptions, text, time, icon } from './dom.js';
import { renderTopology } from './topology.js';
import type { Selection } from './topology.js';
let lastEventId = 0;
let lastEventTime = -1;
let lastMetric = '';
export function render(view: ViewState, selection: Selection, showHint: number): void {
  const { state, assessment } = view;
  if (!state.topics.some(t => t.id === selection.topicId)) selection.topicId = state.topics[0].id;
  const topic = state.topics.find(t => t.id === selection.topicId)!;
  const partitions = state.partitions.filter(p => p.topicId === topic.id);
  if (!partitions.some(p => p.id === selection.partitionId)) selection.partitionId = partitions[0].id;
  if (!state.brokers.some(b => b.id === selection.brokerId)) selection.brokerId = state.brokers[0].id;
  const producers = state.producers.filter(p => p.topicId === topic.id);
  const groups = state.groups.filter(g => g.topicId === topic.id);
  if (!producers.some(p => p.id === selection.producerId)) selection.producerId = producers[0]?.id ?? '';
  if (!groups.some(g => g.id === selection.groupId)) selection.groupId = groups[0]?.id ?? '';
  const broker = state.brokers.find(b => b.id === selection.brokerId)!;
  const partition = partitions.find(p => p.id === selection.partitionId)!;
  const producer = producers.find(p => p.id === selection.producerId);
  const group = groups.find(g => g.id === selection.groupId);
  text('clock', `${view.replay ? 'REPLAY' : 'SIM'} ${time(state.nowMs)}`);
  const play = el<HTMLButtonElement>('play');
  const playLabel = view.playing ? 'Pause' : 'Play';
  if (play.dataset.label !== playLabel) { play.innerHTML = `${icon(view.playing ? 'pause' : 'play')}${playLabel}`; play.dataset.label = playLabel; }
  play.setAttribute('aria-label', `${playLabel} simulation`);
  el<HTMLSelectElement>('speed').value = String(view.speed);
  el('sandbox-tab').classList.toggle('active', view.scenarioId === 'sandbox');
  text('mode-name', SCENARIOS[view.scenarioId].title);
  document.querySelectorAll<HTMLButtonElement>('.scenario').forEach(button => { const active = button.dataset.scenario === view.scenarioId; button.classList.toggle('active', active); button.setAttribute('aria-pressed', String(active)); });
  setOptions('topic-select', state.topics.map(t => ({ value: t.id, label: t.name })), topic.id);
  text('partition-count', `${partitions.length} partitions`);
  text('cluster-subtitle', `learning-cluster / replication factor ${topic.replicationFactor} / click a broker or partition`);
  const unavailable = partitions.some(p => !canWrite(state, p));
  const degraded = partitions.some(p => p.isr.filter(id => state.brokers.find(b => b.id === id)!.up).length < topic.replicationFactor);
  const health = unavailable ? 'unavailable' : degraded ? 'degraded' : 'healthy';
  const healthNode = el('cluster-health'); healthNode.textContent = health === 'unavailable' ? 'Writes blocked' : health === 'degraded' ? 'Degraded' : 'Healthy'; healthNode.className = `pill status ${health}`;
  el<HTMLButtonElement>('add-broker').disabled = state.brokers.length >= 6;
  el<HTMLButtonElement>('add-topic').disabled = state.topics.length >= 4;
  el<HTMLButtonElement>('increase-partitions').disabled = topic.partitions.length >= LIMITS.partitionsPerTopic || state.partitions.length >= LIMITS.partitions;
  renderTopology(state, selection, view.playing);
  text('selection-title', `Broker ${broker.id.slice(1)} / ${broker.up ? 'online' : 'offline'}`);
  const leaders = partitions.filter(p => p.leader === broker.id).map(p => `P${p.index}`).join(', ') || 'none';
  text('selection-detail', `Leaders: ${leaders} | ${number(broker.cpu)}% estimated CPU | ${partitions.filter(p => p.isr.includes(broker.id)).length} in-sync replicas`);
  const toggle = el<HTMLButtonElement>('toggle-broker'); toggle.textContent = broker.up ? 'Stop broker' : 'Start broker'; toggle.classList.toggle('danger', broker.up);
  el<HTMLButtonElement>('restore').disabled = state.brokers.every(b => b.up);
  const metricKey = JSON.stringify([state.nowMs === 0, state.metrics]);
  if (metricKey !== lastMetric) {
    lastMetric = metricKey;
    const metrics: [string, number, string, keyof MetricSample][] = [['throughput', state.metrics.acknowledgedRate, 'rec/s', 'acknowledgedRate'], ['lag', state.metrics.lag, 'records', 'lag'], ['cpu', state.metrics.cpu, '%', 'cpu'], ['latency', state.metrics.latencyMs, 'ms', 'latencyMs']];
    for (const [key, value, unit, field] of metrics) {
      el(`metric-${key}`).innerHTML = `${number(value)} <small>${unit}</small>`;
      const points = state.history.map(m => Number(m[field]));
      const maximum = Math.max(key === 'cpu' ? 100 : 1, ...points);
      const path = (points.length ? points : [0, 0]).map((v, i, array) => `${i / Math.max(1, array.length - 1) * 220},${27 - (v / maximum) * 23}`).join(' ');
      el(`spark-${key}`).innerHTML = `<path d="M0 29H220" stroke="#2a394c"/><polyline points="${path}" fill="none" stroke="currentColor" stroke-width="1.5"/>`;
    }
  }
  text('metric-throughput-foot', `${number(state.metrics.offeredRate)} offered /s | ${number(state.metrics.failedRate)} failed /s`);
  text('metric-lag-foot', `${number(state.metrics.processedLag)} processing lag | ${number(state.metrics.duplicates)} reprocessed`);
  text('metric-latency-foot', `${number(state.metrics.buffered)} records queued at producers`);
  text('partition-title', `${topic.name} / P${partition.index}`);
  text('partition-sub', `Leader ${partition.leader?.toUpperCase() ?? 'none'} / ISR ${partition.isr.length} of ${topic.replicationFactor}`);
  el('log-records').innerHTML = Array.from({ length: Math.min(8, partition.highWatermark) }, (_, index) => `<span class="log-record">${number(partition.highWatermark - Math.min(8, partition.highWatermark) + index)}</span>`).join('');
  const position = group?.positions[partition.id];
  el('offsets').innerHTML = [['Log end', partition.end], ['Readable end', partition.highWatermark], ...(position ? [['Fetched', position.fetched], ['Processed', position.processed], ['Committed', position.committed]] : [])].map(([label, value]) => `<span class="offset-pill">${label}<strong>${number(Number(value))}</strong></span>`).join('');
  setOptions('producer-select', producers.length ? producers.map(p => ({ value: p.id, label: p.id })) : [{ value: '', label: 'No producer on this topic' }], selection.producerId);
  setOptions('group-select', groups.length ? groups.map(g => ({ value: g.id, label: g.id })) : [{ value: '', label: 'No consumer group' }], selection.groupId);
  for (const id of ['rate', 'skew', 'linger', 'batch']) el<HTMLInputElement>(id).disabled = !producer;
  for (const id of ['members', 'capacity', 'offset-reset', 'auto-commit', 'commit', 'restart-group']) el<HTMLInputElement>(id).disabled = !group;
  el<HTMLButtonElement>('add-producer').disabled = state.producers.length >= 6;
  el<HTMLButtonElement>('add-group').disabled = state.groups.length >= 6;
  function input(id: string, value: number, output: string): void {
    const node = el<HTMLInputElement>(id);
    if (document.activeElement !== node) node.value = String(value);
    if (document.activeElement !== node || node.type !== 'range') text(`${id}-output`, output);
  }
  if (producer) {
    input('rate', producer.rate, `${number(producer.rate)} /s`); input('skew', producer.hotKeyPercent, `${producer.hotKeyPercent}%`); input('linger', producer.lingerMs, `${producer.lingerMs} ms`);
    setOptions('batch', [...new Set([4096, 16384, 32768, 65536, 131072, producer.batchBytes])].sort((a, b) => a - b).map(n => ({ value: String(n), label: `${n / 1024} KiB` })), String(producer.batchBytes));
  }
  setOptions('min-isr', Array.from({ length: topic.replicationFactor }, (_, i) => ({ value: String(i + 1), label: `${i + 1} replicas` })), String(topic.minIsr));
  el('policy-warning').hidden = topic.minIsr >= 2;
  if (group) {
    input('members', group.members, `${group.members} members`); input('capacity', group.capacityPerMember, `${number(group.capacityPerMember)} /s`);
    el<HTMLInputElement>('auto-commit').checked = group.autoCommit;
    el<HTMLSelectElement>('offset-reset').value = group.offsetReset;
    text('assignment-note', group.metadataRefreshAtMs !== null ? `Metadata discovery pending: ${group.knownPartitions.length}/${partitions.length} partitions known` : state.nowMs < group.rebalanceUntilMs ? 'Assignment change in progress...' : `${group.knownPartitions.length} partitions / ${Math.max(0, group.members - group.knownPartitions.length)} idle members`);
  }
  const move = state.reassignment;
  el('migration').hidden = !move;
  el<HTMLButtonElement>('move').disabled = !!move && move.phase !== 'verified';
  if (move) {
    input('throttle', move.throttleMiB, `${move.throttleMiB} MiB/s`);
    el<HTMLInputElement>('throttle').disabled = !move.throttleActive;
    text('migration-status', move.stalled ? 'Copy paused' : move.phase === 'copying' ? 'Copying replica' : move.phase === 'verified' ? 'Verified & cleaned up' : 'Awaiting verification');
    text('migration-percent', `${Math.floor(move.progress * 100)}%`);
    el<HTMLProgressElement>('migration-progress').value = move.progress;
    text('migration-detail', `${move.partitionId}: ${move.source.toUpperCase()} -> ${move.target.toUpperCase()}. ${move.throttleActive ? 'Temporary throttle still active.' : 'Temporary throttle removed.'}`);
    el<HTMLButtonElement>('verify').disabled = move.phase !== 'awaiting-verification';
  }
  const scenario = SCENARIOS[view.scenarioId];
  text('lesson-eyebrow', view.scenarioId === 'sandbox' ? 'THE LEARNING LOOP' : assessment.completed ? (view.assisted ? 'EXERCISE COMPLETE / ASSISTED' : 'EXERCISE COMPLETE') : 'INCIDENT RESPONSE');
  text('lesson-title', view.scenarioId === 'sandbox' ? 'Make a change. Follow the consequence.' : scenario.title);
  text('lesson-copy', assessment.completed ? scenario.success : scenario.brief);
  el('objectives').innerHTML = view.scenarioId === 'sandbox' ? '' : assessment.objectives.map(o => `<div class="objective${o.done ? ' done' : ''}"><span class="check" aria-hidden="true">${o.done ? '&#10003;' : ''}</span><span>${escape(o.label)}<span class="sr-only">: ${o.done ? 'complete' : 'incomplete'}</span></span></div>`).join('');
  text('lesson-progress', view.scenarioId === 'sandbox' ? 'Explore a healthy cluster' : assessment.completed ? 'Recovered and verified' : `${assessment.stableSeconds}/10 stable simulated seconds`);
  const guidance = nextGuidance(state, view.scenarioId);
  el('hint-copy').hidden = showHint === 0;
  if (showHint) el('hint-copy').innerHTML = `<strong>${escape(guidance.title)}</strong><p><span class="hint-level">1. Inspect</span>${escape(guidance.inspect)}</p>${showHint >= 2 ? `<p><span class="hint-level">2. Understand</span>${escape(guidance.why)}</p>` : ''}${showHint >= 3 ? `<p><span class="hint-level">3. Act</span>${escape(guidance.action)}</p>` : ''}`;
  text('hint', ['Hint 1: inspect', 'Hint 2: explain', 'Hint 3: exact action', 'Hide hints'][showHint]);
  el('hint').setAttribute('aria-expanded', String(showHint > 0));
  el('locate-hint').hidden = showHint < 2 || !guidance.control;
  el('apply-hint').hidden = showHint < 3 || !guidance.command;
  el<HTMLButtonElement>('apply-hint').disabled = view.assistance.running;
  const auto = el<HTMLButtonElement>('auto-solve');
  auto.hidden = view.scenarioId === 'sandbox';
  auto.disabled = !view.assistance.running && (guidance.kind === 'complete' || guidance.kind === 'blocked');
  text('auto-solve', view.assistance.running ? 'Stop autosolve' : 'Autosolve');
  el('assistance-status').hidden = !view.assisted && view.assistance.status === 'idle';
  text('assistance-status', `${view.assisted ? 'ASSISTED RUN' : 'WALKTHROUGH'}${view.assistance.running && !view.playing ? ' / PAUSED' : ''} / ${view.assistance.message || 'Guided actions are recorded in this experiment.'}`);

  const latest = state.events.at(-1);
  if (latest && (latest.id !== lastEventId || lastEventTime > state.nowMs)) {
    lastEventId = latest.id; lastEventTime = state.nowMs;
    el('events').innerHTML = [...state.events].reverse().map(e => `<div class="event ${e.severity}" id="event-${e.id}"><time>${time(e.atMs)}</time><i class="event-dot"></i><div>${escape(e.message)}${e.causeId ? `<span class="event-cause">Caused by event #${e.causeId}</span>` : ''}</div></div>`).join('');
    text('announcement', latest.message);
  }
  el('replay-strip').hidden = !view.replay;
  text('replay-time', `${time(state.nowMs)} / ${time(view.replayEndMs)}`);
  text('journal-count', `${view.commandCount} recorded commands`);
  const scrub = el<HTMLInputElement>('scrubber');
  if (document.activeElement !== scrub) { scrub.max = String(view.replayEndMs); scrub.value = String(state.nowMs); }
  text('scrub-time', time(state.nowMs));
  el<HTMLButtonElement>('rewind').disabled = state.nowMs === 0;
  el<HTMLButtonElement>('replay').disabled = state.nowMs === 0;
}
