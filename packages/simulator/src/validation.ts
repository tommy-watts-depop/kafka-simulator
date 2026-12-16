import { planPartitionIncrease } from './partitions.js';
import { LIMITS, QUANTUM_MS } from './profile.js';
import { brokerById, groupById, partitionById, producerById, topicById } from './selectors.js';
import type { Command, SimulationState } from './types.js';
export function integer(value: unknown, min: number, max: number, label: string): asserts value is number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min || value > max) throw new Error(`${label} must be an integer from ${min} to ${max}.`);
}
function name(value: unknown): asserts value is string {
  if (typeof value !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,47}$/.test(value) || value === '__proto__' || value === 'constructor' || value === 'prototype') throw new Error('Use 1-48 letters, numbers, dots, hyphens or underscores, starting with a letter or number.');
}
export function object(value: unknown): asserts value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Expected a JSON object.');
}
/** Runtime validation is used for UI commands AND untrusted imported journals. */
export function validateCommand(state: SimulationState, input: unknown): asserts input is Command {
  object(input);
  const command = input as unknown as Command;
  const keys: Record<Command['type'], string[]> = {
    StopBroker: ['brokerId'], StartBroker: ['brokerId'], RestoreBrokers: [], AddBroker: [],
    IncreasePartitions: ['topicId', 'totalCount'],
    CreateTopic: ['name', 'partitions', 'replicationFactor', 'minIsr'], AddProducer: ['topicId', 'id'], AddConsumerGroup: ['topicId', 'id'],
    ConfigureProducer: ['producerId', 'changes'], ConfigureGroup: ['groupId', 'changes'], SetMinIsr: ['topicId', 'value'],
    CommitOffsets: ['groupId'], RestartConsumerGroup: ['groupId'], MoveReplica: ['partitionId', 'source', 'target', 'throttleMiB'], SetCopyThrottle: ['value'], VerifyReassignment: [],
  };
  if (!Object.hasOwn(keys, command.type)) throw new Error('Unknown command type.');
  if (Object.keys(input).some(key => key !== 'type' && !keys[command.type].includes(key))) throw new Error('Unexpected command field.');
  switch (command.type) {
    case 'StopBroker': case 'StartBroker': brokerById(state, command.brokerId); break;
    case 'RestoreBrokers': break;
    case 'AddBroker': if (state.brokers.length >= LIMITS.brokers) throw new Error('This profile supports at most six brokers.'); break;
    case 'IncreasePartitions': planPartitionIncrease(state, command.topicId, command.totalCount); break;
    case 'CreateTopic': {
      name(command.name);
      if (state.topics.some(t => t.id === command.name)) throw new Error('A topic with this name already exists.');
      if (state.topics.length >= LIMITS.topics) throw new Error('At most four topics are supported.');
      integer(command.partitions, 1, Math.min(LIMITS.partitionsPerTopic, LIMITS.partitions - state.partitions.length), 'Partitions');
      integer(command.replicationFactor, 1, state.brokers.filter(b => b.up).length, 'Replication factor');
      integer(command.minIsr, 1, command.replicationFactor, 'Minimum ISR');
      break;
    }
    case 'AddProducer': case 'AddConsumerGroup': {
      topicById(state, command.topicId); name(command.id);
      const list = command.type === 'AddProducer' ? state.producers : state.groups;
      if (list.length >= 6 || list.some(x => x.id === command.id)) throw new Error('Client name must be unique; at most six clients of each type are supported.');
      break;
    }
    case 'ConfigureProducer': {
      producerById(state, command.producerId); object(command.changes);
      for (const [key, value] of Object.entries(command.changes)) {
        if (key === 'rate') integer(value, 0, 6000, 'Record rate');
        else if (key === 'hotKeyPercent') integer(value, 0, 95, 'Hot-key share');
        else if (key === 'lingerMs') { integer(value, 0, 200, 'linger.ms'); if (value % QUANTUM_MS) throw new Error('linger.ms uses 20 ms steps in this profile.'); }
        else if (key === 'batchBytes') { integer(value, 1024, 131072, 'batch.size'); if (value % 1024) throw new Error('Batch size must be a multiple of 1 KiB.'); }
        else throw new Error(`Unsupported producer field: ${key}`);
      }
      break;
    }
    case 'ConfigureGroup': {
      groupById(state, command.groupId); object(command.changes);
      for (const [key, value] of Object.entries(command.changes)) {
        if (key === 'members') integer(value, 0, 12, 'Members');
        else if (key === 'capacityPerMember') integer(value, 50, 2000, 'Processing capacity');
        else if (key === 'commitIntervalMs') integer(value, 200, 10000, 'Commit interval');
        else if (key === 'offsetReset') { if (value !== 'earliest' && value !== 'latest') throw new Error('Offset reset must be earliest or latest in this profile.'); }
        else if (key === 'autoCommit') { if (typeof value !== 'boolean') throw new Error('Commit policy must be a boolean.'); }
        else throw new Error(`Unsupported group field: ${key}`);
      }
      break;
    }
    case 'SetMinIsr': integer(command.value, 1, topicById(state, command.topicId).replicationFactor, 'Minimum ISR'); break;
    case 'CommitOffsets': case 'RestartConsumerGroup': groupById(state, command.groupId); break;
    case 'MoveReplica': {
      const p = partitionById(state, command.partitionId);
      brokerById(state, command.source);
      const target = brokerById(state, command.target);
      if (state.reassignment && state.reassignment.phase !== 'verified') throw new Error('Verify and clean up the current reassignment first.');
      if (!p.replicas.some(r => r.brokerId === command.source) || p.leader === command.source) throw new Error('Select an existing follower as the source to replace.');
      if (!target.up || p.replicas.some(r => r.brokerId === command.target)) throw new Error('Destination must be online and not already hold this partition.');
      integer(command.throttleMiB, 1, 32, 'Copy throttle');
      break;
    }
    case 'SetCopyThrottle':
      if (!state.reassignment || !state.reassignment.throttleActive) throw new Error('No active reassignment throttle.');
      integer(command.value, 1, 32, 'Copy throttle'); break;
    case 'VerifyReassignment':
      if (state.reassignment?.phase !== 'awaiting-verification') throw new Error('Wait until the replica copy and placement change have completed.');
      break;
    default: { const exhaustive: never = command; throw new Error(`Unsupported command: ${String(exhaustive)}`); }
  }
}
