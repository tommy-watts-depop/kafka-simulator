import { planPartitionIncrease } from './partitions.js';
import { emit } from './events.js';
import { addTopic, newBroker, newGroup, newProducer, newPartition } from './state.js';
import { brokerById, groupById, partitionById, producerById, topicById } from './selectors.js';
import { validateCommand } from './validation.js';
import type { Command, ConsumerGroup, SimulationState } from './types.js';

export function commit(group: ConsumerGroup, state: SimulationState): void {
  for (const pos of Object.values(group.positions)) pos.committed = pos.processed;
  group.lastCommitMs = state.nowMs;
}
function restart(state: SimulationState, id: string): void {
  const broker = brokerById(state, id);
  if (broker.up) return;
  broker.up = true;
  broker.failureDetected = false;
  broker.readyAtMs = state.nowMs + 400;
  broker.tokens = 0;
  emit(state, 'BrokerStarted', `${id.toUpperCase()} restarted. Its replicas must catch up before rejoining ISR.`, 'info', id);
}
/** Validate completely before mutating. Invalid commands leave the state unchanged. */
export function applyCommand(state: SimulationState, input: unknown): void {
  validateCommand(state, input);
  const command: Command = input;
  switch (command.type) {
    case 'StopBroker': {
      const broker = brokerById(state, command.brokerId);
      if (!broker.up) return;
      broker.up = false;
      broker.failureDetected = false;
      broker.detectAtMs = state.nowMs + 200;
      broker.cpu = 0;
      broker.tokens = 0;
      emit(state, 'BrokerStopped', `${broker.id.toUpperCase()} stopped. Failure detection is pending (simulated 200 ms).`, 'error', broker.id);
      break;
    }
    case 'StartBroker': restart(state, command.brokerId); break;
    case 'RestoreBrokers': for (const b of state.brokers) restart(state, b.id); break;
    case 'AddBroker': {
      const broker = newBroker(`b${state.brokers.length + 1}`);
      state.brokers.push(broker);
      emit(state, 'BrokerAdded', `${broker.id.toUpperCase()} joined empty. Existing replicas do not move automatically.`, 'success', broker.id);
      break;
    }
    case 'IncreasePartitions': {
      const topic = topicById(state, command.topicId);
      const oldCount = topic.partitions.length;
      const additions = planPartitionIncrease(state, command.topicId, command.totalCount);
      for (const addition of additions) {
        topic.partitions.push(addition.id);
        state.partitions.push(newPartition(topic.id, addition.index, addition.replicaIds, state.nowMs));
      }
      for (const producer of state.producers.filter(p => p.topicId === topic.id)) producer.metadataRefreshAtMs ??= state.nowMs + 400;
      for (const group of state.groups.filter(g => g.topicId === topic.id)) group.metadataRefreshAtMs ??= state.nowMs + 600;
      emit(state, 'PartitionsIncreased', `${topic.name}: ${oldCount} -> ${command.totalCount} partitions. New logs start empty; old records, replicas and offsets stay in place. RF=${topic.replicationFactor} and minISR=${topic.minIsr} unchanged. Clients discover the new metadata separately.`, 'success', topic.id);
      emit(state, 'PartitionRoutingWarning', 'Real keyed producers may route future records differently after expansion. Existing records are not redistributed. This model uses aggregate traffic; explicit P0 skew still targets P0.', 'warning', topic.id);
      break;
    }
    case 'CreateTopic': {
      addTopic(state, command.name, command.partitions, command.replicationFactor, command.minIsr);
      emit(state, 'TopicCreated', `${command.name}: ${command.partitions} partitions, RF=${command.replicationFactor}, minimum ISR=${command.minIsr}.`, 'success', command.name);
      break;
    }
    case 'AddProducer': {
      state.producers.push(newProducer(topicById(state, command.topicId), command.id));
      emit(state, 'ProducerCreated', `${command.id} is producing to ${command.topicId}.`, 'success', command.id);
      break;
    }
    case 'AddConsumerGroup': {
      state.groups.push(newGroup(state, topicById(state, command.topicId), command.id));
      emit(state, 'ConsumerGroupCreated', `${command.id} joined at the current readable end of ${command.topicId}.`, 'success', command.id);
      break;
    }
    case 'ConfigureProducer': {
      const producer = producerById(state, command.producerId);
      Object.assign(producer, command.changes);
      const recreated = 'lingerMs' in command.changes || 'batchBytes' in command.changes;
      if (recreated) producer.generation++;
      emit(state, 'ProducerConfigured', `${producer.id}: ${Object.entries(command.changes).map(([k, v]) => `${k}=${v}`).join(', ')}.${recreated ? ' Client recreation is abstracted; queued records are retained.' : ' Workload input updated.'}`, 'info', producer.id);
      break;
    }
    case 'ConfigureGroup': {
      const group = groupById(state, command.groupId);
      const reassign = command.changes.members !== undefined && command.changes.members !== group.members;
      Object.assign(group, command.changes);
      if (reassign) {
        group.rebalanceUntilMs = state.nowMs + 600;
        group.credits = Array.from({ length: group.members }, () => 0);
        emit(state, 'ConsumerAssignmentStarted', `${group.id}: changing to ${group.members} members. Assignments resume in 600 simulated ms.`, 'warning', group.id);
      }
      emit(state, 'ConsumerConfigured', `${group.id}: ${Object.entries(command.changes).map(([k, v]) => `${k}=${v}`).join(', ')}.`, 'info', group.id);
      break;
    }
    case 'SetMinIsr': {
      topicById(state, command.topicId).minIsr = command.value;
      emit(state, 'MinimumIsrChanged', `${command.topicId}: min.insync.replicas=${command.value}. This changes the durability gate, not the number of acks requested.`, command.value < 2 ? 'warning' : 'info', command.topicId);
      break;
    }
    case 'CommitOffsets': {
      const group = groupById(state, command.groupId);
      commit(group, state);
      emit(state, 'ConsumerOffsetsCommitted', `${group.id}: processed positions committed as restart positions.`, 'success', group.id);
      break;
    }
    case 'RestartConsumerGroup': {
      const group = groupById(state, command.groupId);
      for (const pos of Object.values(group.positions)) { pos.fetched = pos.committed; pos.processed = pos.committed; }
      group.rebalanceUntilMs = state.nowMs + 600;
      group.credits = Array.from({ length: group.members }, () => 0);
      emit(state, 'ConsumerGroupRestarted', `${group.id}: restarting from committed offsets. Uncommitted work may be processed again.`, 'warning', group.id);
      break;
    }
    case 'MoveReplica': {
      const p = partitionById(state, command.partitionId);
      p.replicas.push({ brokerId: command.target, end: 0, credit: 0, lastProgressMs: state.nowMs });
      state.reassignment = { partitionId: p.id, source: command.source, target: command.target, phase: 'copying', throttleMiB: command.throttleMiB, throttleActive: true, startedAtMs: state.nowMs, completedAtMs: null, stalled: false, progress: 0 };
      emit(state, 'ReassignmentStarted', `${p.id}: copy to ${command.target.toUpperCase()}, then remove the ${command.source.toUpperCase()} replica. Source retained until catch-up.`, 'info', p.id);
      break;
    }
    case 'SetCopyThrottle': {
      state.reassignment!.throttleMiB = command.value;
      emit(state, 'CopyThrottleChanged', `Replica-copy throttle: ${command.value} MiB/s (simulated).`, 'info', state.reassignment!.partitionId);
      break;
    }
    case 'VerifyReassignment': {
      const move = state.reassignment!;
      move.phase = 'verified';
      move.throttleActive = false;
      emit(state, 'ReassignmentVerified', 'Placement verified; temporary migration throttle removed.', 'success', move.partitionId);
      break;
    }
  }
}
