import { LIMITS } from './profile.js';
import { topicById } from './selectors.js';
import type { SimulationState } from './types.js';
export interface NewPartitionPlacement { id: string; index: number; replicaIds: string[] }
/** Pure preview shared by validation, command execution, and the UI.
 * Deterministic round-robin placement is a teaching policy, not Kafka's allocator.
 * Only NEW partitions are allocated: no existing replica, log or offset is changed.
 */
export function planPartitionIncrease(state: SimulationState, topicId: string, totalCount: number): NewPartitionPlacement[] {
  const topic = topicById(state, topicId);
  if (topic.name.startsWith('__')) throw new Error('Internal topics cannot be expanded in this simulator.');
  if (!Number.isSafeInteger(totalCount) || totalCount <= topic.partitions.length) throw new Error(`New total must be an integer greater than ${topic.partitions.length}. Kafka cannot decrease a topic's partition count.`);
  if (totalCount > LIMITS.partitionsPerTopic) throw new Error(`This simulator supports at most ${LIMITS.partitionsPerTopic} partitions per topic. This is not a Kafka limit.`);
  if (state.partitions.length + totalCount - topic.partitions.length > LIMITS.partitions) throw new Error('This simulator supports at most 48 partitions across the cluster.');
  const available = state.brokers.filter(b => b.up && state.nowMs >= b.readyAtMs);
  if (available.length < topic.replicationFactor) throw new Error(`This simulator requires ${topic.replicationFactor} ready online brokers to place RF=${topic.replicationFactor} new partitions. Restore brokers first.`);
  return Array.from({ length: totalCount - topic.partitions.length }, (_, offset) => {
    const index = topic.partitions.length + offset;
    return { id: `${topicId}:${index}`, index, replicaIds: Array.from({ length: topic.replicationFactor }, (_, replica) => available[(index + replica) % available.length].id) };
  });
}
