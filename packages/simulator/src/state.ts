import { ENGINE_VERSION, PROFILE_ID } from './profile.js';
import { emit } from './events.js';
import type { Broker, ConsumerGroup, MetricSample, Partition, Producer, SimulationState, Topic } from './types.js';
export const emptyMetric = (): MetricSample => ({ atMs: 0, offeredRate: 0, acknowledgedRate: 0, failedRate: 0, lag: 0, processedLag: 0, cpu: 0, latencyMs: 0, buffered: 0, unavailablePartitions: 0, underReplicated: 0, duplicates: 0 });
export function newBroker(id: string): Broker {
  return { id, up: true, failureDetected: false, detectAtMs: 0, readyAtMs: 0, capacity: 2000, tokens: 40, windowWork: 0, cpu: 0 };
}
export function newPartition(topicId: string, index: number, replicaIds: string[], nowMs: number, initialEnd = 0): Partition {
  return { id: `${topicId}:${index}`, topicId, index, leader: replicaIds[0], replicas: replicaIds.map(brokerId => ({ brokerId, end: initialEnd, credit: 0, lastProgressMs: nowMs })), isr: [...replicaIds], recoveryCandidates: [...replicaIds], end: initialEnd, highWatermark: initialEnd, electionAtMs: null, lastAppendMs: 0 };
}
export function addTopic(state: SimulationState, name: string, count: number, rf: number, minIsr: number, initialEnd = 0): Topic {
  const topic: Topic = { id: name, name, partitions: [], replicationFactor: rf, minIsr };
  const available = state.brokers.filter(broker => broker.up);
  for (let index = 0; index < count; index++) {
    const id = `${name}:${index}`;
    const replicaIds = Array.from({ length: rf }, (_, replica) => available[(index + replica) % available.length].id);
    topic.partitions.push(id);
    state.partitions.push(newPartition(name, index, replicaIds, state.nowMs, initialEnd));
  }
  state.topics.push(topic);
  return topic;
}
export function newProducer(topic: Topic, id: string): Producer {
  return { id, topicId: topic.id, rate: 720, hotKeyPercent: 0, lingerMs: 20, batchBytes: 16384, acknowledged: 0, failed: 0, windowFailures: 0, generation: 1, knownPartitions: [...topic.partitions], metadataRefreshAtMs: null, buffers: Object.fromEntries(topic.partitions.map(pid => [pid, { count: 0, fraction: 0, oldestMs: null }])) };
}
export function newGroup(state: SimulationState, topic: Topic, id: string): ConsumerGroup {
  return { id, topicId: topic.id, members: 2, capacityPerMember: 600, autoCommit: true, commitIntervalMs: 1000, lastCommitMs: state.nowMs, rebalanceUntilMs: state.nowMs, credits: [0, 0], duplicateProcessing: 0, knownPartitions: [...topic.partitions], metadataRefreshAtMs: null, offsetReset: 'latest', positions: Object.fromEntries(topic.partitions.map(pid => {
    const end = state.partitions.find(p => p.id === pid)!.highWatermark;
    return [pid, { fetched: end, processed: end, committed: end, seen: end }];
  })) };
}
export function createState(seed = 42): SimulationState {
  const state: SimulationState = { engineVersion: ENGINE_VERSION, profileId: PROFILE_ID, seed, nowMs: 0, tick: 0, nextEventId: 1, nextBatchId: 1, brokers: [newBroker('b1'), newBroker('b2'), newBroker('b3')], topics: [], partitions: [], producers: [], groups: [], pending: [], reassignment: null, events: [], metrics: emptyMetric(), history: [], window: { acknowledged: 0, failed: 0, latencyTotal: 0, latencyCount: 0, sinceMs: 0 } };
  const topic = addTopic(state, 'orders.events', 6, 3, 2, 65536);
  state.producers.push(newProducer(topic, 'checkout-service'));
  state.groups.push(newGroup(state, topic, 'analytics'));
  emit(state, 'ClusterReady', 'Three brokers, six partitions, RF=3. Controller quorum is assumed healthy.', 'success');
  emit(state, 'ProfileSelected', 'acks=all; minimum ISR=2. Classic-group subset; ELR disabled. Seed retained for replay compatibility.');
  return state;
}
