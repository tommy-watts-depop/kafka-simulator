import type { Command, SimulationState } from '../../simulator/src/index.js';
export type ScenarioId = 'sandbox' | 'outage' | 'cpu' | 'reassignment' | 'lag';
export interface Scenario {
  id: ScenarioId;
  title: string;
  subtitle: string;
  brief: string;
  hint: string;
  success: string;
  initialCommands: Command[];
}
export interface Objective { label: string; done: boolean }
export interface Assessment { objectives: Objective[]; stableSeconds: number; completed: boolean }
export const SCENARIOS: Record<ScenarioId, Scenario> = {
  sandbox: { id: 'sandbox', title: 'Free-build sandbox', subtitle: 'Build, change, observe.', brief: 'Create a topology, change one variable and watch the consequences. Select a broker or partition to inspect its state. Save an experiment and replay it exactly.', hint: 'Try disabling automatic commits, let consumers process records, then restart the group. Processing and committed positions are different.', success: 'Keep experimenting. Replay a saved run and make a change to branch into a new experiment.', initialCommands: [] },
  outage: { id: 'outage', title: 'Broker outage', subtitle: 'Lose a node. Follow leadership.', brief: 'Broker 1 has failed. Inspect leadership and ISR, then restore full redundancy without weakening the original durability policy. Verify ten healthy simulated seconds.', hint: 'One broker down can still allow writes with RF=3 and minISR=2. Stop another to see the write gate close, then use Restore all. Recovery requires catch-up, not just a green broker.', success: 'Service and redundancy recovered at the original durability setting. The timeline explains detection, election and ISR catch-up.', initialCommands: [{ type: 'StopBroker', brokerId: 'b1' }] },
  cpu: { id: 'cpu', title: 'CPU saturation', subtitle: 'Find the hot spot. Keep the load.', brief: 'The workload is 3,000 records/s and mostly targets P0. Relieve the bottleneck while sustaining the workload and draining the processing backlog. Lowering traffic is not full recovery.', hint: 'Try distributing keys evenly, a 64 KiB batch with 80 ms linger, and six consumers at 700 records/s each. Keep the offered rate at 3,000/s. Resource estimates are illustrative.', success: 'The same offered workload is served with acceptable estimated utilisation and processing lag. Batching and distribution changed the work, not a magic CPU multiplier.', initialCommands: [{ type: 'ConfigureProducer', producerId: 'checkout-service', changes: { rate: 3000, hotKeyPercent: 80, lingerMs: 0 } }] },
  reassignment: { id: 'reassignment', title: 'Replica reassignment', subtitle: 'Copy, catch up, verify, clean up.', brief: 'A P0 follower is moving from B3 to a new B4. Keep the source until the target catches up. After placement changes, explicitly verify it and remove the temporary throttle.', hint: 'Higher copy bandwidth adds resource work. Stop B4 to observe a stalled copy; restart it to resume. The throttle remains after copying until you verify and clean up.', success: 'The replica moved without removing the source too early. Placement is verified and the temporary throttle is gone.', initialCommands: [{ type: 'AddBroker' }, { type: 'MoveReplica', partitionId: 'orders.events:0', source: 'b3', target: 'b4', throttleMiB: 4 }] },
  lag: { id: 'lag', title: 'Consumer lag', subtitle: 'Separate reading from processing.', brief: 'The analytics consumer is too slow. Restore processing capacity while sustaining 720 records/s. Observe fetched, processed and committed positions separately.', hint: 'Increasing members helps only up to the number of partitions in this ordinary consumer group. Two members at 600 records/s each are enough for the baseline workload.', success: 'Processing has caught up under the required workload. Committed lag can briefly remain because commits occur on a separate cadence.', initialCommands: [{ type: 'ConfigureGroup', groupId: 'analytics', changes: { members: 1, capacityPerMember: 100 } }] },
};
export function assess(state: SimulationState, scenarioId: ScenarioId): Assessment {
  const original = state.topics.find(t => t.id === 'orders.events')!;
  const producer = state.producers.find(p => p.id === 'checkout-service')!;
  const move = state.reassignment;
  const minimumRate = scenarioId === 'cpu' ? 3000 : 720;
  const stable = state.history.slice(-10);
  const service = (sample: SimulationState['metrics']) => sample.acknowledgedRate >= minimumRate * .95 && sample.failedRate === 0 && sample.unavailablePartitions === 0;
  const stableSeconds = [...stable].reverse().findIndex(sample => !service(sample) || sample.processedLag > 300 || (scenarioId === 'cpu' && sample.cpu >= 85));
  const streak = stableSeconds === -1 ? stable.length : stableSeconds;
  const objectives: Objective[] = [
    { label: `Sustain at least ${minimumRate.toLocaleString('en-US')} offered records/s`, done: producer.rate >= minimumRate },
    { label: 'Keep minISR >= 2 and restore all replicas', done: original.minIsr >= 2 && state.partitions.filter(p => p.topicId === original.id).every(p => p.isr.filter(id => state.brokers.find(b => b.id === id)!.up).length >= original.replicationFactor) },
    { label: 'Clients discover every partition and finish assignment', done: state.producers.every(p => p.metadataRefreshAtMs === null && p.knownPartitions.length === state.topics.find(t => t.id === p.topicId)!.partitions.length) && state.groups.every(g => g.metadataRefreshAtMs === null && state.nowMs >= g.rebalanceUntilMs && Object.keys(g.positions).length === state.topics.find(t => t.id === g.topicId)!.partitions.length) },
    { label: 'Verify 10 seconds of service with processing lag at most 300', done: streak >= 10 },
  ];
  if (scenarioId === 'cpu') objectives.push({ label: 'Keep estimated broker CPU below 85%', done: state.metrics.cpu < 85 });
  if (scenarioId === 'reassignment') objectives.push({ label: 'Verify new placement and remove temporary throttle', done: move?.phase === 'verified' && !move.throttleActive });
  return { objectives, stableSeconds: streak, completed: scenarioId !== 'sandbox' && objectives.every(o => o.done) };
}
