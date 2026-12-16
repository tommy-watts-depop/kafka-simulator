import { assess, SCENARIOS } from './index.js';
import type { ScenarioId } from './index.js';
import type { Command, SimulationState } from '../../simulator/src/index.js';
export interface Guidance {
  kind: 'command' | 'wait' | 'complete' | 'blocked' | 'explore';
  title: string;
  inspect: string;
  why: string;
  action: string;
  control?: string;
  command?: Command;
}
/** Read-only, state-aware teaching recipes. Never mutate state or success thresholds.
 * Commands are recommendations for the bounded stock exercises, not production tuning.
 */
export function nextGuidance(state: SimulationState, id: ScenarioId): Guidance {
  if (id === 'sandbox') return { kind: 'explore', title: 'One change at a time', inspect: 'Select a broker or partition, then compare the metrics and timeline before and after a change.', why: 'Sandbox has no single correct end state. More brokers or partitions do not automatically fix a hot key or move existing data.', action: SCENARIOS.sandbox.hint, control: 'auto-commit' };
  if (assess(state, id).completed) return { kind: 'complete', title: 'Recovery verified', inspect: 'Every objective has passed using the normal exercise evaluator.', why: 'Service, processing lag and replica health matter together. A green CPU gauge alone is not recovery.', action: 'Replay the experiment to inspect each action and its consequences.' };
  const topic = state.topics.find(t => t.id === 'orders.events')!;
  const producer = state.producers.find(p => p.id === 'checkout-service')!;
  const group = state.groups.find(g => g.id === 'analytics')!;
  const requiredRate = id === 'cpu' ? 3000 : 720;
  if (state.topics.length !== 1 || state.producers.length !== 1 || state.groups.length !== 1) return { kind: 'blocked', title: 'Custom topology needs a manual diagnosis', inspect: 'This run has extra topics or clients. Automatic recipes are limited to the original exercise, including extra brokers and expanded partitions.', why: 'Silencing additional workloads to pass an objective would hide the problem. Your added components are kept intact.', action: 'Resolve the additional workload manually, or save this run and reload the exercise for a guided solution.' };
  const propose = (command: Command, title: string, inspect: string, why: string, action: string, control: string): Guidance => ({ kind: 'command', command, title, inspect, why, action, control });
  const offline = state.brokers.filter(b => !b.up);
  if (offline.length) return propose({ type: 'RestoreBrokers' }, 'Restore the offline brokers', `${offline.map(b => b.id.toUpperCase()).join(', ')} offline. Inspect ISR and partition leadership, not just the broker status.`, 'Restarting makes a broker available; its replicas still need to catch up before they rejoin ISR.', 'Click Restore all. Keep the simulation running for catch-up.', 'restore');
  if (topic.minIsr < 2) return propose({ type: 'SetMinIsr', topicId: topic.id, value: 2 }, 'Restore the durability requirement', `min.insync.replicas is ${topic.minIsr}; this exercise requires at least 2.`, 'Reducing durability can hide write failures without repairing redundancy. The guide never lowers this policy.', 'Set min.insync.replicas back to 2.', 'min-isr');
  if (producer.rate < requiredRate) return propose({ type: 'ConfigureProducer', producerId: producer.id, changes: { rate: requiredRate } }, 'Restore the required workload', `Offered rate is ${producer.rate}/s; the exercise requires ${requiredRate}/s.`, 'Turning off demand is not full recovery. The guide will not reduce your offered rate.', `Set Offered message rate to ${requiredRate}/s.`, 'rate');
  if (producer.hotKeyPercent > 0) return propose({ type: 'ConfigureProducer', producerId: producer.id, changes: { hotKeyPercent: 0 } }, 'Spread the hot-partition traffic', `Extra traffic share to P0 is ${producer.hotKeyPercent}%. Compare leader placement with the CPU heatmap.`, 'Extra partitions cannot split an explicitly hot key. In this exercise, changing the workload distribution spreads new records across the known partitions.', 'Set Extra traffic share to P0 to 0%. This changes the simulated workload, not a broker property.', 'skew');
  if (id === 'cpu' && producer.lingerMs !== 80) return propose({ type: 'ConfigureProducer', producerId: producer.id, changes: { lingerMs: 80 } }, 'Allow batches to form', `linger.ms is ${producer.lingerMs} ms. Check batch size and the acknowledgement latency together.`, 'Waiting briefly can reduce the number of requests per record, at the cost of batching delay. 80 ms is an exercise recipe, not a production default.', 'Set linger.ms to 80 ms.', 'linger');
  if (id === 'cpu' && producer.batchBytes < 65536) return propose({ type: 'ConfigureProducer', producerId: producer.id, changes: { batchBytes: 65536 } }, 'Increase the batch size limit', `batch.size is ${producer.batchBytes / 1024} KiB. Records for each partition accumulate separately.`, 'A tiny size cap can flush batches before the linger timer matters. A larger cap permits more useful batching.', 'Set batch.size to 64 KiB.', 'batch');
  const members = id === 'cpu' ? Math.min(topic.partitions.length, 6) : 2;
  if (group.members < members) return propose({ type: 'ConfigureGroup', groupId: group.id, changes: { members } }, 'Add consumer processing parallelism', `${topic.partitions.length} partitions, ${group.members} consumer members, ${state.metrics.processedLag} records of processing lag.`, 'Members share partitions within an ordinary group. Adding members beyond the partition count does not add parallel readers.', `Set Members to at least ${members}. Existing offsets survive the assignment change.`, 'members');
  const activeMembers = Math.max(1, Math.min(group.members, topic.partitions.length));
  const targetCapacity = Math.min(2000, Math.max(id === 'cpu' ? 700 : 600, Math.ceil(producer.rate / activeMembers * 1.4 / 50) * 50));
  if (group.capacityPerMember < targetCapacity) return propose({ type: 'ConfigureGroup', groupId: group.id, changes: { capacityPerMember: targetCapacity } }, 'Give processing room to catch up', `Each consumer can process ${group.capacityPerMember}/s; offered traffic is ${producer.rate}/s.`, 'Processing must outpace arrivals to drain an existing backlog. This control changes application capacity, not broker CPU.', `Set Processing capacity / member to ${targetCapacity}/s.`, 'capacity');
  const move = state.reassignment;
  if (move && move.phase === 'copying' && move.throttleMiB !== 4) return propose({ type: 'SetCopyThrottle', value: 4 }, 'Use a bounded copy bandwidth', `Copy throttle is ${move.throttleMiB} MiB/s; progress is ${Math.floor(move.progress * 100)}%.`, 'A low throttle can prevent catch-up; an excessive one can compete with live traffic. Four MiB/s is the tested exercise setting.', 'Set Copy throttle to 4 MiB/s and watch progress.', 'throttle');
  if (move?.phase === 'awaiting-verification') return propose({ type: 'VerifyReassignment' }, 'Verify placement and clean up', `Copy is complete for ${move.partitionId}, but the temporary throttle is still active.`, 'Copy completion and operational completion are separate. The guide uses the same verification command as the manual control.', 'Click Verify & remove throttle.', 'verify');
  const reason = move?.phase === 'copying' ? `Replica copy is ${Math.floor(move.progress * 100)}% complete. The source is retained until catch-up.`
    : state.metrics.underReplicated ? `${state.metrics.underReplicated} partitions still need replica catch-up.`
    : state.metrics.processedLag > 300 ? `Processing backlog is ${state.metrics.processedLag} records. Leave demand running while it drains.`
    : `The evaluator has observed ${assess(state, id).stableSeconds}/10 stable simulated seconds.`;
  return { kind: 'wait', title: 'Observe recovery, then verify', inspect: `${reason} CPU estimate: ${Math.round(state.metrics.cpu)}%; acknowledged: ${Math.round(state.metrics.acknowledgedRate)}/s.`, why: 'The solver cannot make copying, processing or the observation window disappear. It advances the same simulation and uses unchanged objectives.', action: 'Keep the simulation playing (4x is available). The next action appears when state changes. Custom excessive load may still require manual diagnosis.', control: 'play' };
}
