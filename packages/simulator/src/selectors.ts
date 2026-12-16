import type { SimulationState, Partition } from './types.js';
export const brokerById = (state: SimulationState, id: string) => {
  const found = state.brokers.find(b => b.id === id);
  if (!found) throw new Error(`Unknown broker: ${id}`);
  return found;
};
export const topicById = (state: SimulationState, id: string) => {
  const found = state.topics.find(t => t.id === id);
  if (!found) throw new Error(`Unknown topic: ${id}`);
  return found;
};
export const partitionById = (state: SimulationState, id: string) => {
  const found = state.partitions.find(p => p.id === id);
  if (!found) throw new Error(`Unknown partition: ${id}`);
  return found;
};
export const groupById = (state: SimulationState, id: string) => {
  const found = state.groups.find(g => g.id === id);
  if (!found) throw new Error(`Unknown group: ${id}`);
  return found;
};
export const producerById = (state: SimulationState, id: string) => {
  const found = state.producers.find(p => p.id === id);
  if (!found) throw new Error(`Unknown producer: ${id}`);
  return found;
};
export function canWrite(state: SimulationState, p: Partition): boolean {
  return p.leader !== null && brokerById(state, p.leader).up && p.isr.length >= topicById(state, p.topicId).minIsr;
}
export function assignedPartitions(state: SimulationState, groupId: string, member: number): Partition[] {
  const group = groupById(state, groupId);
  if (state.nowMs < group.rebalanceUntilMs || group.members === 0) return [];
  return state.partitions.filter(p => group.knownPartitions.includes(p.id) && Object.hasOwn(group.positions, p.id)).filter((_, index) => index % group.members === member);
}
