export const ENGINE_VERSION = '0.2.0';
export const PROFILE_ID = 'kafka-4.1.2-classic-elr0-v1';
export const QUANTUM_MS = 20;
export const MAX_RUN_MS = 15 * 60 * 1000;
export const RECORD_BYTES = 1024;
export const LIMITS = { brokers: 6, topics: 4, partitions: 48, partitionsPerTopic: 12, producers: 6, groups: 6, commands: 2000 } as const;
export const PROFILE = {
  id: PROFILE_ID,
  brokerVersion: '4.1.2',
  metadataVersion: '4.0-IV3',
  groupProtocol: 'classic (simplified assignment)',
  eligibleLeaderReplicas: false,
  acks: 'all',
  uncleanLeaderElection: false,
  controllerQuorum: 'assumed healthy',
  granularityMs: QUANTUM_MS,
  disclaimer: 'Semantics subset. CPU, timing, capacity and latency are illustrative, not Kafka benchmarks.',
} as const;
