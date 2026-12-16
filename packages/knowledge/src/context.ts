import { canWrite } from '../../simulator/src/index.js';
import type { SimulationState } from '../../simulator/src/index.js';
export interface KnowledgeSelection { topicId: string; partitionId: string; brokerId: string; producerId: string; groupId: string }
export interface Finding { id: string; title: string; evidence: string; next: string; article: string; control?: string; severity: 'info' | 'warning' | 'error' }
export interface Context { setup: string; flow: string; selection: string; findings: Finding[]; sampledAtMs: number }
const n = (v: number): string => Math.round(v).toLocaleString('en-GB');
export function explainState(state: SimulationState, selection: KnowledgeSelection): Context {
  const topic = state.topics.find(t => t.id === selection.topicId) ?? state.topics[0];
  const partitions = state.partitions.filter(p => p.topicId === topic.id);
  const partition = partitions.find(p => p.id === selection.partitionId) ?? partitions[0];
  const group = state.groups.find(g => g.id === selection.groupId && g.topicId === topic.id);
  const producer = state.producers.find(p => p.id === selection.producerId && p.topicId === topic.id);
  const broker = state.brokers.find(b => b.id === selection.brokerId) ?? state.brokers[0];
  const offline = state.brokers.filter(b => !b.up);
  const idle = state.brokers.filter(b => b.up && !state.partitions.some(p => p.replicas.some(r => r.brokerId === b.id)));
  const blocked = partitions.filter(p => !canWrite(state, p));
  const findings: Finding[] = [];
  if (blocked.length) findings.push({ id: 'writes-blocked', title: `${blocked.length} selected-topic partitions cannot accept writes`, evidence: 'Their leader is unavailable or their ISR is below the required minimum.', next: 'Inspect leadership and restore replicas; do not lower durability to hide a failure.', article: 'min-isr', control: 'restore', severity: 'error' });
  if (offline.length) findings.push({ id: 'offline', title: `${offline.map(b => b.id.toUpperCase()).join(', ')} offline`, evidence: 'Failure detection and election take virtual time. Remaining writable partitions may continue.', next: 'Restore brokers, then wait for catch-up and full ISR.', article: 'outage', control: 'restore', severity: 'warning' });
  if (state.reassignment && state.reassignment.phase !== 'verified') {
    const move = state.reassignment;
    findings.push({ id: 'moving', title: move.phase === 'awaiting-verification' ? 'Copy finished; cleanup still required' : move.stalled ? 'Replica copy is stalled' : 'A replica is being copied', evidence: `${move.partitionId}: ${move.source.toUpperCase()} -> ${move.target.toUpperCase()}, ${Math.floor(move.progress * 100)}% of current log copied.`, next: move.phase === 'awaiting-verification' ? 'Verify placement and remove the temporary throttle.' : 'Compare copy progress, source traffic and broker availability.', article: 'reassignment', control: move.phase === 'awaiting-verification' ? 'verify' : 'throttle', severity: 'warning' });
  }
  if (producer && producer.hotKeyPercent > 0) {
    const share = producer.hotKeyPercent + (100 - producer.hotKeyPercent) / Math.max(1, producer.knownPartitions.length);
    findings.push({ id: 'hot-key', title: 'Traffic is concentrated on P0', evidence: `${producer.id}: P0 gets approximately ${share.toFixed(1)}% of its offered workload. This is derived from routing inputs, not measured CPU causation.`, next: 'Compare traffic distribution and broker CPU before choosing a change.', article: 'skew', control: 'skew', severity: 'warning' });
  }
  const hot = state.brokers.filter(b => b.cpu >= 85);
  if (hot.length) findings.push({ id: 'cpu', title: 'High estimated broker work', evidence: `${hot.map(b => `${b.id.toUpperCase()} ${n(b.cpu)}%`).join(', ')} in the latest one-second sample.`, next: 'Inspect batching, skew and copy activity. A CPU estimate alone does not identify a cause.', article: 'cpu', control: 'linger', severity: 'warning' });
  if (group) {
    const processingLag = partitions.reduce((sum, p) => sum + (group.positions[p.id] ? p.highWatermark - group.positions[p.id].processed : 0), 0);
    const committedGap = Object.values(group.positions).reduce((sum, p) => sum + p.processed - p.committed, 0);
    if (processingLag > 300) findings.push({ id: 'processing-lag', title: `${group.id} has unfinished processing`, evidence: `${n(processingLag)} records behind the readable ends. Nominal useful capacity is at most ${n(Math.min(group.members, group.knownPartitions.length) * group.capacityPerMember)}/s, before assignment and traffic constraints.`, next: 'Inspect per-member capacity and ownership; compare processing with committed positions.', article: 'capacity', control: 'capacity', severity: 'warning' });
    if (committedGap > 0 && !group.autoCommit) findings.push({ id: 'commit-gap', title: 'Processed work is not yet committed', evidence: `${n(committedGap)} records have been processed beyond committed positions in ${group.id}. Periodic commits are off.`, next: 'Commit after processing to record restart positions. Increasing CPU will not close this gap.', article: 'commits', control: 'commit', severity: 'info' });
    if (group.members > group.knownPartitions.length) findings.push({ id: 'idle-members', title: 'Some consumer members are idle', evidence: `${group.members} members share ${group.knownPartitions.length} known partitions.`, next: 'More members do not help beyond useful partition ownership.', article: 'group', control: 'members', severity: 'info' });
  }
  if (idle.length) findings.push({ id: 'empty-broker', title: `${idle.map(b => b.id.toUpperCase()).join(', ')} has no assigned replicas`, evidence: 'Checked across all topics, not just the visible one. Adding capacity did not move existing data.', next: 'Plan a follower move, or create new partitions using the available brokers.', article: 'reassignment', control: 'move', severity: 'info' });
  if (state.nowMs < 1000) findings.push({ id: 'no-sample', title: 'Waiting for the first metric sample', evidence: 'Metric cards refresh after a complete simulated second.', next: 'Press Step +1s or Play. Configuration values are available immediately.', article: 'throughput', control: 'step', severity: 'info' });
  if (!findings.length) findings.push({ id: 'healthy', title: 'No alert detected by these teaching checks', evidence: 'This does not prove a real service is healthy. Watch throughput, failures, lag and redundancy together.', next: 'Try a single change, then compare its observed effects.', article: 'throughput', control: 'step', severity: 'info' });
  return {
    setup: `${state.brokers.filter(b => b.up).length}/${state.brokers.length} brokers online. Selected topic ${topic.name}: ${partitions.length} partitions, replication factor ${topic.replicationFactor}, ${partitions.reduce((sum, p) => sum + p.replicas.length, 0)} current replica placements.`,
    flow: 'Left: producers write to leaders. Middle: brokers store leaders and followers. Right: consumer groups fetch, process and commit. Moving paths are sampled flows, not individual records. Metric cards cover all topics.',
    selection: `${broker.id.toUpperCase()} hosts ${partitions.filter(p => p.replicas.some(r => r.brokerId === broker.id)).length} replicas for this topic. Selected P${partition.index}: leader ${partition.leader?.toUpperCase() ?? 'not available'}, ISR ${partition.isr.length}/${topic.replicationFactor}, minimum required ${topic.minIsr}.`, findings, sampledAtMs: state.metrics.atMs,
  };
}
export function currentValue(id: string, state: SimulationState, s: KnowledgeSelection): string {
  const p = state.producers.find(p => p.id === s.producerId);
  const g = state.groups.find(g => g.id === s.groupId);
  const t = state.topics.find(t => t.id === s.topicId);
  switch (id) {
    case 'rate': return p ? `${n(p.rate)} records/s` : 'No producer selected';
    case 'skew': return p ? `${p.hotKeyPercent}% extra to P0` : 'No producer selected';
    case 'linger': return p ? `${p.lingerMs} ms` : 'No producer selected';
    case 'batch': return p ? `${p.batchBytes / 1024} KiB` : 'No producer selected';
    case 'min-isr': return t ? `${t.minIsr} replicas` : 'No topic selected';
    case 'replicas': return t ? `${t.replicationFactor}` : 'No topic selected';
    case 'partitions': return t ? `${t.partitions.length} partitions` : 'No topic selected';
    case 'acks': return 'all (fixed)';
    case 'group': return g ? `${g.members} members` : 'No group selected';
    case 'capacity': return g ? `${n(g.capacityPerMember)} records/s per member` : 'No group selected';
    case 'offset-reset': return g?.offsetReset ?? 'No group selected';
    case 'commits': return g ? `${g.autoCommit ? 'On' : 'Off'}; ${g.commitIntervalMs} ms cadence` : 'No group selected';
    case 'throttle': return state.reassignment?.throttleActive ? `${state.reassignment.throttleMiB} MiB/s` : 'No active copy throttle';
    case 'throughput': return `${n(state.metrics.acknowledgedRate)} acknowledged / ${n(state.metrics.offeredRate)} offered / ${n(state.metrics.failedRate)} failed per second`;
    case 'lag': return `${n(state.metrics.lag)} committed lag / ${n(state.metrics.processedLag)} processing lag`;
    case 'cpu': return `${n(state.metrics.cpu)}% estimated maximum`;
    case 'latency': return state.metrics.acknowledgedRate ? `${n(state.metrics.latencyMs)} ms estimated mean` : 'No successful acknowledgements in this sample';
    default: return 'Inspect the selected topic on the simulator';
  }
}

/** Evidence about metric movement, with no inferred one-cause diagnosis. */
export function explainMetric(id: string, state: SimulationState): { evidence: string; investigate: string } | null {
  const m = state.metrics;
  const previous = state.history.length > 1 ? state.history[state.history.length - 2] : null;
  if (state.nowMs < 1000) return { evidence: 'No complete one-second metric sample yet.', investigate: 'Close help and Step +1s before interpreting a zero.' };
  switch (id) {
    case 'throughput': return { evidence: `${n(m.offeredRate)}/s offered, ${n(m.acknowledgedRate)}/s acknowledged, ${n(m.failedRate)}/s failed; ${n(m.buffered)} records queued at producers. ${m.unavailablePartitions} partitions currently reported unavailable in the sample.`, investigate: 'Check leadership and ISR for failures; compare producer buffering, batching and broker work for limited throughput.' };
    case 'lag': {
      const change = previous ? m.processedLag - previous.processedLag : null;
      const missing = state.groups.reduce((sum, g) => sum + state.partitions.filter(p => p.topicId === g.topicId && !g.positions[p.id]).length, 0);
      return { evidence: `${n(m.lag)} committed lag versus ${n(m.processedLag)} processing lag across groups. ${change === null ? 'A second sample is needed for a trend.' : `Processing lag changed by ${change >= 0 ? '+' : ''}${n(change)} records since the previous sample.`} ${missing} group/partition positions are unknown and omitted.`, investigate: 'A growing processing backlog suggests work is not keeping up; a commit-only gap can reflect commit policy. Topology or assignment changes can also affect the totals.' };
    }
    case 'cpu': return { evidence: `${state.brokers.map(b => `${b.id.toUpperCase()}: ${n(b.cpu)}%${b.up ? '' : ' (offline)'}`).join('; ')}. The card selects the maximum, not the average.`, investigate: 'Inspect hot-key routing, request batching, replica placement and active copying. No OS CPU is measured, and high utilisation alone does not prove the cause.' };
    case 'latency': return { evidence: m.acknowledgedRate ? `${n(m.latencyMs)} ms estimated mean over successful acknowledgements in the sample. ${n(m.buffered)} records remain queued; unfinished work is not included in the completed mean.` : 'No successful acknowledgements in this sample. A displayed zero is not a zero-latency service.', investigate: 'Compare throughput and failures as well as batching and replication. A falling mean can hide unsuccessful or unfinished work.' };
    default: return null;
  }
}
