import { QUANTUM_MS, MAX_RUN_MS, RECORD_BYTES } from './profile.js';
import { emit, relatedEvent } from './events.js';
import { brokerById, canWrite, topicById, assignedPartitions, producerById } from './selectors.js';
import { commit } from './commands.js';
import type { Broker, Partition, SimulationState } from './types.js';

const STEP_SECONDS = QUANTUM_MS / 1000;
const REPLICATION_RECORDS_PER_SECOND = 12000;
const REPLICA_WORK_PER_RECORD = 0.12;
const REQUEST_WORK = 8;
const MAX_BUFFER = 20000;
const DELIVERY_TIMEOUT_MS = 5000;

function useWork(broker: Broker, requested: number): boolean {
  if (broker.tokens + 1e-9 < requested) return false;
  broker.tokens = Math.max(0, broker.tokens - requested);
  broker.windowWork += requested;
  return true;
}
function fail(state: SimulationState, producerId: string, count: number): void {
  const producer = producerById(state, producerId);
  producer.failed += count;
  producer.windowFailures += count;
  state.window.failed += count;
}
function detectAndElect(state: SimulationState): void {
  for (const broker of state.brokers) {
    if (broker.up || broker.failureDetected || state.nowMs < broker.detectAtMs) continue;
    broker.failureDetected = true;
    const cause = relatedEvent(state, broker.id, ['BrokerStopped']);
    const eventId = emit(state, 'BrokerFailureDetected', `${broker.id.toUpperCase()} failure detected; its replicas leave the live ISR.`, 'warning', broker.id, cause);
    for (const p of state.partitions) {
      if (!p.replicas.some(r => r.brokerId === broker.id)) continue;
      if (p.leader === broker.id) {
        p.recoveryCandidates = [...p.isr];
        p.leader = null;
        p.electionAtMs = state.nowMs + 400;
        emit(state, 'PartitionLeaderLost', `${p.id}: leadership unavailable; clean election scheduled.`, 'warning', p.id, eventId);
      }
      p.isr = p.isr.filter(id => id !== broker.id);
    }
  }
  for (const p of state.partitions) {
    if (p.leader !== null) continue;
    for (const r of p.replicas) {
      const b = brokerById(state, r.brokerId);
      if (b.up && state.nowMs >= b.readyAtMs && p.recoveryCandidates.includes(b.id) && r.end >= p.highWatermark && !p.isr.includes(b.id)) p.isr.push(b.id);
    }
    if (state.nowMs < (p.electionAtMs ?? state.nowMs)) continue;
    const candidate = p.isr.find(id => {
      const b = brokerById(state, id);
      return b.up && state.nowMs >= b.readyAtMs && p.replicas.find(r => r.brokerId === id)!.end >= p.highWatermark;
    });
    if (!candidate) continue;
    p.leader = candidate;
    p.electionAtMs = null;
    p.end = p.replicas.find(r => r.brokerId === candidate)!.end;
    // No unclean election. An unacknowledged tail may be truncated to the new leader.
    for (const r of p.replicas) r.end = Math.min(r.end, p.end);
    emit(state, 'PartitionLeaderChanged', `${p.id}: ${candidate.toUpperCase()} elected from an eligible in-sync replica.`, 'success', p.id, relatedEvent(state, p.id, ['PartitionLeaderLost']));
  }
}
function replicate(state: SimulationState): void {
  for (const p of state.partitions) {
    if (p.leader === null || !brokerById(state, p.leader).up) continue;
    const leader = brokerById(state, p.leader);
    for (const r of p.replicas) {
      if (r.brokerId === p.leader) continue;
      const broker = brokerById(state, r.brokerId);
      if (!broker.up || state.nowMs < broker.readyAtMs) continue;
      const moving = state.reassignment?.phase === 'copying' && state.reassignment.partitionId === p.id && state.reassignment.target === r.brokerId;
      const rate = moving ? state.reassignment!.throttleMiB * 1024 * 1024 / RECORD_BYTES : REPLICATION_RECORDS_PER_SECOND;
      r.credit = Math.min(rate * .2, r.credit + rate * STEP_SECONDS);
      // Replication is a separate transition, at least one quantum after append.
      const cost = moving ? 0.18 : REPLICA_WORK_PER_RECORD;
      const records = Math.max(0, Math.min(p.end - r.end, Math.floor(r.credit), Math.floor(broker.tokens / cost), Math.floor(leader.tokens / (cost / 2))));
      if (records > 0 && state.nowMs > p.lastAppendMs) {
        useWork(broker, records * cost);
        useWork(leader, records * cost / 2);
        r.end += records;
        r.credit -= records;
        r.lastProgressMs = state.nowMs;
      }
      if (r.end === p.end && !p.isr.includes(r.brokerId)) {
        p.isr.push(r.brokerId);
        emit(state, 'ReplicaRejoinedIsr', `${p.id}: ${r.brokerId.toUpperCase()} caught up and rejoined ISR.`, 'success', p.id, relatedEvent(state, r.brokerId, ['BrokerStarted']));
      } else if (r.end < p.end && p.isr.includes(r.brokerId) && state.nowMs - r.lastProgressMs > 1000) {
        p.isr = p.isr.filter(id => id !== r.brokerId);
        emit(state, 'ReplicaLeftIsr', `${p.id}: ${r.brokerId.toUpperCase()} is lagging and left ISR.`, 'warning', p.id);
      }
    }
    if (p.isr.length >= topicById(state, p.topicId).minIsr) {
      const replicatedEnd = Math.min(...p.isr.map(id => p.replicas.find(r => r.brokerId === id)!.end));
      // Kafka 4.1 strict minimum ISR also gates HW advancement, even with ELR disabled.
      p.highWatermark = Math.max(p.highWatermark, Math.min(p.end, replicatedEnd));
    }
  }
  const move = state.reassignment;
  if (!move || move.phase !== 'copying') return;
  const p = state.partitions.find(p => p.id === move.partitionId)!;
  const stalled = !brokerById(state, move.target).up || p.leader === null || !brokerById(state, p.leader).up;
  if (move.stalled !== stalled) {
    move.stalled = stalled;
    emit(state, stalled ? 'ReassignmentStalled' : 'ReassignmentResumed', stalled ? 'Replica copy paused: source leader or destination unavailable.' : 'Replica copy resumed.', stalled ? 'warning' : 'info', p.id);
  }
  const replica = p.replicas.find(r => r.brokerId === move.target)!;
  move.progress = p.end === 0 ? 1 : Math.min(1, replica.end / p.end);
  if (!stalled && replica.end === p.end && p.isr.includes(move.target)) {
    if (p.leader === move.source) {
      p.leader = move.target;
      emit(state, 'PartitionLeaderChanged', `${p.id}: leadership transferred to the caught-up target before source removal.`, 'info', p.id);
    }
    p.replicas = p.replicas.filter(r => r.brokerId !== move.source);
    p.isr = p.isr.filter(id => id !== move.source);
    p.recoveryCandidates = p.recoveryCandidates.filter(id => id !== move.source);
    move.phase = 'awaiting-verification';
    move.completedAtMs = state.nowMs;
    move.progress = 1;
    emit(state, 'ReassignmentCompleted', `${p.id}: new placement reached. Verify and remove the temporary throttle.`, 'success', p.id, relatedEvent(state, p.id, ['ReassignmentStarted']));
  }
}
function acknowledge(state: SimulationState): void {
  state.pending = state.pending.filter(batch => {
    const p = state.partitions.find(p => p.id === batch.partitionId)!;
    const count = batch.end - batch.start;
    const invalidated = p.leader !== batch.leader || !canWrite(state, p) || state.nowMs - batch.appendedAtMs >= DELIVERY_TIMEOUT_MS;
    if (invalidated) { fail(state, batch.producerId, count); return false; }
    // Every CURRENT ISR replica must have the full batch, not just minISR replicas.
    if (p.highWatermark >= batch.end) {
      producerById(state, batch.producerId).acknowledged += count;
      state.window.acknowledged += count;
      state.window.latencyTotal += (state.nowMs - batch.enqueuedAtMs) * count;
      state.window.latencyCount += count;
      return false;
    }
    return true;
  });
}
function produce(state: SimulationState): void {
  for (const producer of state.producers) {
    const maxBatch = producer.batchBytes / RECORD_BYTES;
    // Rotate service order to avoid permanently favouring partition zero under contention.
    const ids = [...producer.knownPartitions];
    const rotation = state.tick % ids.length;
    ids.push(...ids.splice(0, rotation));
    for (const pid of ids) {
      const p = state.partitions.find(p => p.id === pid)!;
      const buffer = producer.buffers[pid];
      const skew = producer.hotKeyPercent / 100;
      const weight = (1 - skew) / producer.knownPartitions.length + (p.index === 0 ? skew : 0);
      buffer.fraction += producer.rate * STEP_SECONDS * weight;
      const offered = Math.floor(buffer.fraction + 1e-9);
      buffer.fraction -= offered;
      if (offered && buffer.oldestMs === null) buffer.oldestMs = state.nowMs;
      buffer.count += offered;
      if (buffer.count > MAX_BUFFER) { fail(state, producer.id, buffer.count - MAX_BUFFER); buffer.count = MAX_BUFFER; }
      if (!buffer.count) continue;
      if (state.nowMs - (buffer.oldestMs ?? state.nowMs) >= DELIVERY_TIMEOUT_MS) {
        fail(state, producer.id, buffer.count); buffer.count = 0; buffer.oldestMs = null; continue;
      }
      if (buffer.count < maxBatch && state.nowMs - (buffer.oldestMs ?? state.nowMs) < producer.lingerMs) continue;
      if (!canWrite(state, p)) {
        fail(state, producer.id, buffer.count); buffer.count = 0; buffer.oldestMs = null; continue;
      }
      const broker = brokerById(state, p.leader!);
      for (let request = 0; request < 8 && buffer.count > 0; request++) {
        const count = Math.min(maxBatch, buffer.count);
        if (!useWork(broker, count + REQUEST_WORK)) break;
        const start = p.end;
        p.end += count;
        p.lastAppendMs = state.nowMs;
        p.replicas.find(r => r.brokerId === p.leader)!.end = p.end;
        state.pending.push({ id: state.nextBatchId++, producerId: producer.id, partitionId: p.id, leader: p.leader!, start, end: p.end, enqueuedAtMs: buffer.oldestMs ?? state.nowMs, appendedAtMs: state.nowMs });
        buffer.count -= count;
        if (!buffer.count) buffer.oldestMs = null;
        // Non-full remainders wait for their linger deadline instead of being flushed for free.
        if (buffer.count < maxBatch && state.nowMs - (buffer.oldestMs ?? state.nowMs) < producer.lingerMs) break;
      }
    }
  }
}
function refreshMetadata(state: SimulationState): void {
  for (const producer of state.producers) {
    if (producer.metadataRefreshAtMs === null || state.nowMs < producer.metadataRefreshAtMs) continue;
    const topic = topicById(state, producer.topicId);
    for (const pid of topic.partitions) producer.buffers[pid] ??= { count: 0, fraction: 0, oldestMs: null };
    producer.knownPartitions = [...topic.partitions];
    producer.metadataRefreshAtMs = null;
    emit(state, 'ProducerMetadataRefreshed', `${producer.id}: discovered ${topic.partitions.length} partitions. Buffered records keep their original destinations; only new routing uses the expanded set.`, 'info', producer.id, relatedEvent(state, topic.id, ['PartitionsIncreased']));
  }
  for (const group of state.groups) {
    if (group.metadataRefreshAtMs === null || state.nowMs < group.metadataRefreshAtMs) continue;
    const topic = topicById(state, group.topicId);
    group.knownPartitions = [...topic.partitions];
    group.metadataRefreshAtMs = null;
    group.rebalanceUntilMs = Math.max(group.rebalanceUntilMs, state.nowMs + 600);
    group.credits = Array.from({ length: group.members }, () => 0);
    emit(state, 'ConsumerAssignmentStarted', `${group.id}: discovered ${topic.partitions.length} partitions; reassigning ownership. Existing progress is retained. New partition offsets use auto.offset.reset=${group.offsetReset} when assignment completes.`, 'warning', group.id, relatedEvent(state, topic.id, ['PartitionsIncreased']));
  }
}
function consume(state: SimulationState): void {
  for (const group of state.groups) {
    if (group.members === 0 || state.nowMs < group.rebalanceUntilMs) continue;
    if (group.rebalanceUntilMs !== 0) {
      let skipped = 0;
      for (const pid of group.knownPartitions) {
        if (Object.hasOwn(group.positions, pid)) continue;
        const p = state.partitions.find(p => p.id === pid)!;
        const initial = group.offsetReset === 'latest' ? p.highWatermark : 0;
        group.positions[pid] = { fetched: initial, processed: initial, committed: initial, seen: initial };
        skipped += initial;
      }
      if (skipped) emit(state, 'NewPartitionOffsetsReset', `${group.id}: auto.offset.reset=latest started after ${skipped} records already readable on newly discovered partitions. Those records were not deleted, but this group skips them. Set earliest BEFORE expansion to read from offset 0. Reset policy only applies without a stored position.`, 'warning', group.id);
      emit(state, 'ConsumerAssignmentCompleted', `${group.id}: assignments active across ${group.members} member(s).`, 'success', group.id);
      group.rebalanceUntilMs = 0;
    }
    for (let member = 0; member < group.members; member++) {
      group.credits[member] = Math.min(group.capacityPerMember * .2, (group.credits[member] ?? 0) + group.capacityPerMember * STEP_SECONDS);
      const assigned = assignedPartitions(state, group.id, member);
      const active = assigned.filter(p => group.positions[p.id].fetched > group.positions[p.id].processed);
      for (let index = 0; index < active.length; index++) {
        const pos = group.positions[active[index].id];
        const allowance = Math.floor(group.credits[member] / (active.length - index));
        const count = Math.max(0, Math.min(allowance, pos.fetched - pos.processed));
        group.duplicateProcessing += Math.max(0, Math.min(pos.seen, pos.processed + count) - pos.processed);
        pos.processed += count;
        pos.seen = Math.max(pos.seen, pos.processed);
        group.credits[member] -= count;
      }
      if (state.nowMs % 100 === 0) {
        for (const p of assigned) {
          if (p.leader === null || !brokerById(state, p.leader).up) continue;
          const pos = group.positions[p.id];
          pos.fetched = Math.max(pos.fetched, Math.min(p.highWatermark, pos.processed + 500));
        }
      }
    }
    if (group.autoCommit && state.nowMs - group.lastCommitMs >= group.commitIntervalMs) commit(group, state);
  }
}
function updateMetrics(state: SimulationState): void {
  if (state.nowMs - state.window.sinceMs < 1000) return;
  const seconds = (state.nowMs - state.window.sinceMs) / 1000;
  for (const broker of state.brokers) {
    broker.cpu = broker.up ? Math.min(100, broker.windowWork / (broker.capacity * seconds) * 100) : 0;
    broker.windowWork = 0;
  }
  let lag = 0, processedLag = 0;
  for (const group of state.groups) for (const p of state.partitions.filter(p => p.topicId === group.topicId)) {
    const position = group.positions[p.id];
    if (!position) continue; // Undiscovered/unassigned offsets are unknown, not a fabricated zero lag.
    lag += p.highWatermark - position.committed;
    processedLag += p.highWatermark - position.processed;
  }
  const old = state.metrics;
  state.metrics = {
    atMs: state.nowMs, offeredRate: state.producers.reduce((sum, p) => sum + p.rate, 0),
    acknowledgedRate: state.window.acknowledged / seconds, failedRate: state.window.failed / seconds,
    lag, processedLag, cpu: Math.max(...state.brokers.map(b => b.cpu)),
    latencyMs: state.window.latencyCount ? state.window.latencyTotal / state.window.latencyCount : 0,
    buffered: state.producers.reduce((sum, p) => sum + Object.values(p.buffers).reduce((n, b) => n + b.count, 0), 0),
    unavailablePartitions: state.partitions.filter(p => !canWrite(state, p)).length,
    underReplicated: state.partitions.filter(p => p.isr.filter(id => brokerById(state, id).up).length < topicById(state, p.topicId).replicationFactor).length,
    duplicates: state.groups.reduce((sum, g) => sum + g.duplicateProcessing, 0),
  };
  if (state.metrics.unavailablePartitions > 0 && old.unavailablePartitions === 0) emit(state, 'WriteAvailabilityLost', 'Some partitions cannot accept acks=all writes. Inspect leadership and minimum ISR.', 'error');
  if (state.metrics.unavailablePartitions === 0 && old.unavailablePartitions > 0) emit(state, 'WriteAvailabilityRestored', 'All partitions can accept writes again. Check redundancy and lag before declaring recovery.', 'success');
  if (state.metrics.cpu >= 85 && old.cpu < 85) emit(state, 'CpuAlert', 'Estimated broker CPU exceeded 85%. Inspect batching, placement and workload.', 'warning');
  if (state.metrics.cpu < 85 && old.cpu >= 85) emit(state, 'CpuRecovered', 'Estimated CPU fell below 85%. Verify throughput has not been sacrificed.', 'success');
  for (const producer of state.producers) {
    if (producer.windowFailures) emit(state, 'ProduceFailed', `${producer.id}: ${producer.windowFailures} records failed in the last simulated second. Automatic retry is not modelled.`, 'error', producer.id);
    producer.windowFailures = 0;
  }
  state.history.push({ ...state.metrics });
  if (state.history.length > 90) state.history.shift();
  state.window = { acknowledged: 0, failed: 0, latencyTotal: 0, latencyCount: 0, sinceMs: state.nowMs };
}
/** One atomic 20 ms quantum. Presentation frequency cannot affect the simulation. */
export function step(state: SimulationState): void {
  if (state.nowMs >= MAX_RUN_MS) return;
  state.nowMs += QUANTUM_MS;
  state.tick++;
  for (const broker of state.brokers) if (broker.up) broker.tokens = Math.min(broker.capacity * .2, broker.tokens + broker.capacity * STEP_SECONDS);
  detectAndElect(state);
  refreshMetadata(state);
  replicate(state);
  acknowledge(state);
  produce(state);
  consume(state);
  updateMetrics(state);
}
export function advance(state: SimulationState, durationMs: number): void {
  if (!Number.isSafeInteger(durationMs) || durationMs < 0 || durationMs % QUANTUM_MS !== 0 || state.nowMs + durationMs > MAX_RUN_MS) throw new Error('Advance must be a non-negative multiple of 20 ms within the 15-minute run limit.');
  const steps = durationMs / QUANTUM_MS;
  for (let index = 0; index < steps; index++) step(state);
}
export function partitionHealth(state: SimulationState, p: Partition): 'healthy' | 'degraded' | 'unavailable' {
  if (!canWrite(state, p)) return 'unavailable';
  return p.isr.filter(id => brokerById(state, id).up).length < topicById(state, p.topicId).replicationFactor ? 'degraded' : 'healthy';
}
