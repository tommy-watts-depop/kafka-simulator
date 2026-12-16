import type { SimulationState } from '../../simulator/src/index.js';
import type { KnowledgeSelection } from './context.js';
export interface Lesson {
  id: string; title: string; introduction: string; task: string; control: string; article: string;
  question: string; choices: [string, string]; answer: 0 | 1; explanation: string;
}
export const LESSONS: readonly Lesson[] = [
  { id: 'broker', title: 'Meet the brokers', introduction: 'The central boxes are servers. The rows inside them are copies of partition logs.', task: 'Select Broker 2 by clicking its header.', control: 'topology', article: 'broker', question: 'Does adding a broker automatically move existing data?', choices: ['Yes, it immediately rebalances', 'No, placement must change separately'], answer: 1, explanation: 'An empty broker adds capacity, not automatic placement.' },
  { id: 'partition', title: 'One log, several copies', introduction: 'Repeated P1 rows are replicas of the same partition, not three different partitions.', task: 'Select any P1 row inside a broker.', control: 'topology', article: 'partitions', question: 'Six partitions with three replicas each gives how many logical partitions?', choices: ['Six', 'Eighteen'], answer: 0, explanation: 'Replication adds copies, not independent partition logs.' },
  { id: 'producer', title: 'Change the offered workload', introduction: 'A producer offers records; acknowledged writes tell you how many succeeded.', task: 'Change Offered message rate away from 720/s, then Step +1s.', control: 'rate', article: 'rate', question: 'Is offered traffic the same as acknowledged traffic?', choices: ['Always', 'No, buffering and failures can separate them'], answer: 1, explanation: 'Compare the separate counters after a complete sample.' },
  { id: 'replication', title: 'See the replication paths', introduction: 'The blue links show replication for the selected partition. Each follower has its own progress.', task: 'Choose Replication in the interactive legend.', control: 'legend-replica', article: 'replicas', question: 'Do all replicas handle writes independently?', choices: ['No, writes go to the partition leader', 'Yes, each follower accepts its own writes'], answer: 0, explanation: 'The leader handles writes and followers copy its log in this profile.' },
  { id: 'consumers', title: 'Share work inside a group', introduction: 'The members on the right own partition work. Another group would have independent progress.', task: 'Set Members to 3 or more, then Step +1s to complete the assignment change.', control: 'members', article: 'group', question: 'Will twelve members double parallelism for six partitions?', choices: ['Yes', 'No, extra members remain idle'], answer: 1, explanation: 'Ordinary group ownership is limited by available partitions.' },
  { id: 'offsets', title: 'Processing is not committing', introduction: 'A commit records where to resume. It does not perform application work or delete records.', task: 'Turn off Commit after processing, step twice, and compare processed with committed positions.', control: 'auto-commit', article: 'offsets', question: 'What can happen after a restart with uncommitted work?', choices: ['That work can be processed again', 'Kafka necessarily deletes it'], answer: 0, explanation: 'The group resumes from committed positions. Restore periodic commits when finished.' },
  { id: 'batching', title: 'Explore a configuration trade-off', introduction: 'Producer batching combines per-partition records, balancing request overhead and waiting.', task: 'Set linger.ms to at least 40 ms and batch.size to at least 64 KiB.', control: 'linger', article: 'linger', question: 'Does more batching always improve every metric?', choices: ['Yes', 'No, workload and latency requirements matter'], answer: 1, explanation: 'These are experiment settings, not universal recommendations. Use the isolated example in the reference.' },
  { id: 'failure', title: 'Your first failure and recovery', introduction: 'Stopping a broker is a simulated fault. Restoring it begins recovery, not instant catch-up.', task: 'Stop a broker, Step +1s, Restore all, then step until every replica is in ISR.', control: 'toggle-broker', article: 'outage', question: 'Does online immediately mean fully redundant?', choices: ['No, replicas must catch up', 'Yes, no further check is needed'], answer: 0, explanation: 'Check availability, redundancy and lag before declaring recovery. Save or reset your experiment when finished.' },
];
export function lessonAchieved(id: string, state: SimulationState, s: KnowledgeSelection, legend: string): boolean {
  const p = state.producers.find(p => p.id === s.producerId);
  const g = state.groups.find(g => g.id === s.groupId);
  switch (id) {
    case 'broker': return s.brokerId === 'b2';
    case 'partition': return state.partitions.find(p => p.id === s.partitionId)?.index === 1;
    case 'producer': return !!p && p.rate !== 720 && state.history.some(h => h.offeredRate === state.producers.reduce((v, p) => v + p.rate, 0));
    case 'replication': return legend === 'replica';
    case 'consumers': return !!g && g.members >= 3 && state.nowMs >= g.rebalanceUntilMs;
    case 'offsets': return !!g && !g.autoCommit && Object.values(g.positions).some(p => p.processed > p.committed);
    case 'batching': return !!p && p.lingerMs >= 40 && p.batchBytes >= 65536;
    case 'failure': return state.events.some(e => e.type === 'BrokerStopped') && state.events.some(e => e.type === 'BrokerStarted') && state.brokers.every(b => b.up && state.nowMs >= b.readyAtMs) && state.partitions.every(p => p.isr.length >= (state.topics.find(t => t.id === p.topicId)?.replicationFactor ?? Infinity));
    default: return false;
  }
}
