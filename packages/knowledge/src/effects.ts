import type { LabEvent } from '../../simulator/src/index.js';
export interface Effect { eventId: number; atMs: number; title: string; changed: string; unchanged: string; observe: string; article: string }
/** Describes recorded transitions, never claims a predicted improvement was observed. */
export function explainEvent(event: LabEvent): Effect | null {
  const common = { eventId: event.id, atMs: event.atMs, changed: event.message };
  switch (event.type) {
    case 'BrokerAdded': return { ...common, title: 'New capacity, not new placement', unchanged: 'Existing replicas and leaders stayed where they were.', observe: 'The new broker is empty. Select a partition and plan a follower move.', article: 'reassignment' };
    case 'PartitionsIncreased': return { ...common, title: 'More logs, not redistributed history', unchanged: 'Old records, offsets, RF and minimum ISR are preserved.', observe: 'Clients must discover the new logs. Explicit P0 skew is not spread out by adding partitions.', article: 'partitions' };
    case 'TopicCreated': return { ...common, title: 'A separate topic is ready', unchanged: 'Existing clients still target their original topic.', observe: 'Attach a producer and consumer group to the new topic to generate activity.', article: 'topic' };
    case 'ProducerCreated': return { ...common, title: 'Another writing application', unchanged: 'Existing producers and their workloads remain active.', observe: 'Metric cards aggregate all producers, including this one.', article: 'producer' };
    case 'ConsumerGroupCreated': return { ...common, title: 'An independent reader', unchanged: 'Other groups keep their own positions. Records are not removed by reading.', observe: 'This lab starts new groups at the current readable end, not historical offset zero.', article: 'group' };
    case 'ProducerConfigured': return { ...common, title: 'Producer input changed', unchanged: 'This edit does not move replicas or increase broker hardware capacity.', observe: 'Compare offered, acknowledged and failed rates after a full sample. A predicted batching benefit is not guaranteed.', article: 'linger' };
    case 'ConsumerConfigured': return { ...common, title: 'Consumer policy or capacity changed', unchanged: 'Broker CPU allocation and existing log records did not change.', observe: 'Check assignments and processing lag. Offset reset does not rewind an established position.', article: 'capacity' };
    case 'MinimumIsrChanged': return { ...common, title: 'The write safety gate changed', unchanged: 'The replication factor and failed replicas were not repaired.', observe: 'acks=all still requires every current ISR replica. A weaker gate is not safe recovery for these exercises.', article: 'min-isr' };
    case 'BrokerStopped': return { ...common, title: 'A broker stopped', unchanged: 'Other brokers and the assumed-healthy controller quorum remain.', observe: 'Failure detection precedes leadership changes. Reduced redundancy and write unavailability are different.', article: 'outage' };
    case 'BrokerStarted': return { ...common, title: 'Online is not yet caught up', unchanged: 'Restoring the process does not instantly restore all replica positions.', observe: 'Wait for catch-up and ISR recovery, then verify service.', article: 'isr' };
    case 'ConsumerOffsetsCommitted': return { ...common, title: 'Restart positions recorded', unchanged: 'The log and completed application work remain.', observe: 'Committed lag can fall without any additional processing.', article: 'commits' };
    case 'ConsumerGroupRestarted': return { ...common, title: 'Consumers restart from committed positions', unchanged: 'Stored records are still in the log.', observe: 'Work beyond the last committed position may be processed again.', article: 'offsets' };
    case 'ReassignmentStarted': return { ...common, title: 'Copy first, remove later', unchanged: 'The source replica is retained while the target catches up.', observe: 'Copy progress and resource pressure. A follower move need not move leadership.', article: 'reassignment' };
    case 'CopyThrottleChanged': return { ...common, title: 'Copy budget changed', unchanged: 'The destination and source placement plan is unchanged.', observe: 'Check whether catch-up improves without starving application traffic.', article: 'throttle' };
    case 'ReassignmentVerified': return { ...common, title: 'Verified and cleaned up', unchanged: 'Replication factor remains the same.', observe: 'Temporary migration throttling is removed. Continue watching service and redundancy.', article: 'reassignment' };
    default: return null;
  }
}
