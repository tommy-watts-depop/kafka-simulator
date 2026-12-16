/** All offsets are exclusive next offsets. The engine uses no browser or wall clock APIs. */
export type BrokerId = string;
export type PartitionId = string;
export type Severity = 'info' | 'success' | 'warning' | 'error';
export interface LabEvent {
  id: number;
  atMs: number;
  type: string;
  severity: Severity;
  message: string;
  entityId?: string;
  causeId?: number;
}
export interface Broker {
  id: BrokerId;
  up: boolean;
  failureDetected: boolean;
  detectAtMs: number;
  readyAtMs: number;
  capacity: number;
  tokens: number;
  windowWork: number;
  cpu: number;
}
export interface Replica { brokerId: BrokerId; end: number; lastProgressMs: number; credit: number }
export interface Partition {
  id: PartitionId;
  topicId: string;
  index: number;
  leader: BrokerId | null;
  replicas: Replica[];
  isr: BrokerId[];
  recoveryCandidates: BrokerId[];
  end: number;
  highWatermark: number;
  electionAtMs: number | null;
  lastAppendMs: number;
}
export interface Topic { id: string; name: string; partitions: PartitionId[]; replicationFactor: number; minIsr: number }
export interface ProducerBuffer { count: number; fraction: number; oldestMs: number | null }
export interface Producer {
  id: string;
  topicId: string;
  rate: number;
  hotKeyPercent: number;
  lingerMs: number;
  batchBytes: number;
  buffers: Record<PartitionId, ProducerBuffer>;
  knownPartitions: PartitionId[];
  metadataRefreshAtMs: number | null;
  acknowledged: number;
  failed: number;
  windowFailures: number;
  generation: number;
}
export interface ConsumerPosition { fetched: number; processed: number; committed: number; seen: number }
export interface ConsumerGroup {
  id: string;
  topicId: string;
  members: number;
  capacityPerMember: number;
  autoCommit: boolean;
  commitIntervalMs: number;
  lastCommitMs: number;
  rebalanceUntilMs: number;
  credits: number[];
  positions: Record<PartitionId, ConsumerPosition>;
  duplicateProcessing: number;
  knownPartitions: PartitionId[];
  metadataRefreshAtMs: number | null;
  offsetReset: 'earliest' | 'latest';
}
export interface PendingBatch {
  id: number;
  producerId: string;
  partitionId: PartitionId;
  leader: BrokerId;
  start: number;
  end: number;
  enqueuedAtMs: number;
  appendedAtMs: number;
}
export interface Reassignment {
  partitionId: PartitionId;
  source: BrokerId;
  target: BrokerId;
  phase: 'copying' | 'awaiting-verification' | 'verified';
  throttleMiB: number;
  throttleActive: boolean;
  startedAtMs: number;
  completedAtMs: number | null;
  stalled: boolean;
  progress: number;
}
export interface MetricSample {
  atMs: number;
  offeredRate: number;
  acknowledgedRate: number;
  failedRate: number;
  lag: number;
  processedLag: number;
  cpu: number;
  latencyMs: number;
  buffered: number;
  unavailablePartitions: number;
  underReplicated: number;
  duplicates: number;
}
export interface SimulationState {
  engineVersion: string;
  profileId: string;
  seed: number;
  nowMs: number;
  tick: number;
  nextEventId: number;
  nextBatchId: number;
  brokers: Broker[];
  topics: Topic[];
  partitions: Partition[];
  producers: Producer[];
  groups: ConsumerGroup[];
  pending: PendingBatch[];
  reassignment: Reassignment | null;
  events: LabEvent[];
  metrics: MetricSample;
  history: MetricSample[];
  window: { acknowledged: number; failed: number; latencyTotal: number; latencyCount: number; sinceMs: number };
}
export type ProducerChanges = Partial<Pick<Producer, 'rate' | 'hotKeyPercent' | 'lingerMs' | 'batchBytes'>>;
export type GroupChanges = Partial<Pick<ConsumerGroup, 'members' | 'capacityPerMember' | 'autoCommit' | 'commitIntervalMs' | 'offsetReset'>>;
export type Command =
  | { type: 'StopBroker'; brokerId: string }
  | { type: 'StartBroker'; brokerId: string }
  | { type: 'RestoreBrokers' }
  | { type: 'AddBroker' }
  | { type: 'IncreasePartitions'; topicId: string; totalCount: number }
  | { type: 'CreateTopic'; name: string; partitions: number; replicationFactor: number; minIsr: number }
  | { type: 'AddProducer'; topicId: string; id: string }
  | { type: 'AddConsumerGroup'; topicId: string; id: string }
  | { type: 'ConfigureProducer'; producerId: string; changes: ProducerChanges }
  | { type: 'ConfigureGroup'; groupId: string; changes: GroupChanges }
  | { type: 'SetMinIsr'; topicId: string; value: number }
  | { type: 'CommitOffsets'; groupId: string }
  | { type: 'RestartConsumerGroup'; groupId: string }
  | { type: 'MoveReplica'; partitionId: string; source: string; target: string; throttleMiB: number }
  | { type: 'SetCopyThrottle'; value: number }
  | { type: 'VerifyReassignment' };
