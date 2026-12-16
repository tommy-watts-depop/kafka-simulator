/** Reviewed teaching content for the pinned 4.1 profile; no network or UI dependency. */
export type Category = 'Concepts' | 'Producer' | 'Consumer' | 'Topics' | 'Metrics' | 'Operations';
export type KnowledgeKind = 'Kafka concept' | 'Kafka setting' | 'Simulator input' | 'Application policy' | 'Simulated metric' | 'Administrative operation';
export interface Article {
  id: string; title: string; category: Category; kind: KnowledgeKind;
  summary: string; why: string; tradeoff: string; example: string;
  scope: string; applies: string; limits: string; related: string[];
  kafkaDefault?: string; labDefault?: string; control?: string; sources: string[];
}
export const SOURCES = {
  producer: { title: 'Apache Kafka 4.1: producer configuration', url: 'https://kafka.apache.org/41/configuration/producer-configs/' },
  consumer: { title: 'Apache Kafka 4.1: consumer configuration', url: 'https://kafka.apache.org/41/configuration/consumer-configs/' },
  topic: { title: 'Apache Kafka 4.1: topic configuration', url: 'https://kafka.apache.org/41/configuration/topic-configs/' },
  design: { title: 'Apache Kafka 4.1: design', url: 'https://kafka.apache.org/41/design/design/' },
  operations: { title: 'Apache Kafka 4.1: basic operations', url: 'https://kafka.apache.org/41/operations/basic-kafka-operations/' },
  kraft: { title: 'Apache Kafka 4.1: KRaft', url: 'https://kafka.apache.org/41/operations/kraft/' },
  monitoring: { title: 'Apache Kafka 4.1: monitoring', url: 'https://kafka.apache.org/41/operations/monitoring/' },
  implementation: { title: 'This simulator: model and limitations', url: '#model' },
} as const;
const a = (id: string, title: string, category: Category, kind: KnowledgeKind, summary: string, fields: Partial<Omit<Article, 'id' | 'title' | 'category' | 'kind' | 'summary'>> = {}): Article => ({
  id, title, category, kind, summary, why: 'Use the current experiment to compare one change at a time.',
  tradeoff: 'Read the model boundary before translating a result to a real cluster.', example: 'Pause, inspect the selected topic, then Step +1s to observe the change.',
  scope: 'Selected topic', applies: 'Observation only', limits: 'The browser is a simulation, not a Kafka connection.', related: [], sources: ['implementation'], ...fields,
});
export const ARTICLES: readonly Article[] = [
  a('broker', 'Broker: a Kafka server', 'Concepts', 'Kafka concept', 'A server hosting partition replicas and serving client requests.', {
    why: 'The boxes in the middle are brokers; each row is one replica, not a separate topic.', tradeoff: 'An empty broker supplies spare capacity, but hosts no existing data until placement changes.',
    example: 'Add a broker. Its empty rows are expected. Plan a follower move to place data there.', control: 'add-broker', related: ['replicas', 'reassignment', 'cpu'], sources: ['design', 'operations'],
  }),
  a('controller', 'KRaft controllers', 'Concepts', 'Kafka concept', 'The metadata control plane manages cluster metadata and leadership decisions.', {
    why: 'Controllers are not extra storage replicas for the topic.', limits: 'Controller quorum is assumed healthy here; the three dots are illustrative, not live health measurements.',
    example: 'A broker outage in this lab does not also stop the controller quorum.', related: ['broker', 'leader'], sources: ['kraft'],
  }),
  a('topic', 'Topic: a named stream', 'Concepts', 'Kafka concept', 'A named collection of partition logs.', {
    why: 'The topic selector changes which data placement is drawn. The metric cards still aggregate the whole simulated cluster.',
    example: 'Create payments.events, then attach its own producer and consumer group.', limits: 'The starter topic is pre-seeded with 65,536 records per partition; its consumers begin at the readable end. New topics start empty.', tradeoff: 'Creating a topic does not migrate records or move existing clients onto it.', control: 'add-topic', related: ['partitions', 'producer', 'group'], sources: ['design'],
  }),
  a('partitions', 'Partitions: parallel logs', 'Topics', 'Administrative operation', 'A topic is split into ordered logs. P0 means partition zero, not broker zero.', {
    why: 'More logs allow more independent ownership in an ordinary consumer group.', tradeoff: 'Expansion is not reversible in place. Old records stay put; future keyed routing can change.',
    example: 'Increase from six to eight: P6 and P7 start empty. The original six logs keep their offsets.',
    scope: 'Topic administration', applies: 'Admin change, followed by client metadata discovery and group assignment.', limits: 'This lab allows 1-12 per topic, 48 total. Placement and discovery timing are simplified; key hashing is not modelled.',
    labDefault: '6 in the starter topic', control: 'increase-partitions', related: ['replicas', 'offset-reset', 'skew'], sources: ['operations'],
  }),
  a('replicas', 'Replication factor: copies of each log', 'Topics', 'Kafka concept', 'Replication factor counts copies, including the leader.', {
    why: 'Six partitions at replication factor three have eighteen normal replica rows.', tradeoff: 'Copies add redundancy and replication work; they are not extra partitions.',
    example: 'P0 appears on three brokers but represents one logical partition.', scope: 'Topic placement', labDefault: '3',
    limits: 'RF is chosen at topic creation. Follower movement preserves it; general RF changes are not exposed.', related: ['leader', 'isr', 'min-isr'], sources: ['design'],
  }),
  a('leader', 'Leader and follower roles', 'Concepts', 'Kafka concept', 'The leader handles writes for a partition; followers replicate its log.', {
    why: 'A green LEADER label identifies a role for this partition, not a permanent master broker.', example: 'One broker can lead P0 while following P1.',
    tradeoff: 'Moving a follower need not move leadership, so producer arrows may stay on the original broker.', related: ['replicas', 'isr', 'outage'], sources: ['design'],
  }),
  a('isr', 'ISR: in-sync replicas', 'Concepts', 'Kafka concept', 'The replicas currently considered in sync, including the leader.', {
    why: 'Compare the current ISR with the required minimum before diagnosing a write failure.', tradeoff: 'A restarted broker is not necessarily caught up. Being online and being in ISR are different.',
    example: 'RF=3, ISR=2, minimum ISR=2: reduced redundancy can coexist with writable partitions.', related: ['min-isr', 'acks', 'outage'], sources: ['topic'],
  }),
  a('producer', 'Producer: the writing application', 'Concepts', 'Kafka concept', 'The client on the left supplies records to partition leaders.', {
    why: 'The green paths show sampled traffic, not a count of individual records.', example: 'Click the producer header to select which client the controls edit.',
    tradeoff: 'Offered traffic, acknowledged traffic, and consumer processing are different rates.', related: ['rate', 'linger', 'throughput'], sources: ['implementation'],
  }),
  a('group', 'Consumer group and members', 'Consumer', 'Kafka concept', 'Members share partition ownership within this ordinary consumer group.', {
    why: 'Independent groups can read the same topic without sharing progress.', tradeoff: 'Extra members beyond the assigned partition count remain idle in this profile.',
    example: 'With six known partitions, a seventh member cannot add a seventh simultaneous partition owner.',
    scope: 'Selected consumer group', applies: 'Membership changes trigger a simulated assignment delay.', labDefault: '2 members', control: 'members',
    limits: 'Simple round-robin ordinary-group model, not the full coordinator protocol or share groups.', related: ['capacity', 'lag', 'offsets'], sources: ['consumer', 'implementation'],
  }),
  a('offsets', 'Offsets: fetched, processed, committed', 'Consumer', 'Kafka concept', 'An offset is a position in one partition. This lab displays the next position at each stage.', {
    why: 'Fetching is not finishing application work, and finishing work is not recording a restart position.',
    tradeoff: 'Restarting before committing can repeat processing. Reading does not delete the log.', example: 'Turn off Commit after processing, step, and compare Processed with Committed.',
    control: 'auto-commit', related: ['lag', 'commits', 'offset-reset'], sources: ['design', 'implementation'],
  }),
  a('rate', 'Offered message rate', 'Producer', 'Simulator input', 'How many records per second this simulated producer attempts to supply.', {
    why: 'This is the workload, not achieved throughput.', tradeoff: 'Reducing demand may hide a bottleneck rather than satisfy an incident recovery objective.',
    example: 'The CPU exercise still requires at least 3,000 offered records/s.', scope: 'Selected producer', applies: 'Workload update at the next engine step.',
    limits: '0-6,000 records/s; fixed 1 KiB records. Not a Kafka client property.', labDefault: '720 records/s', control: 'rate', related: ['throughput', 'cpu', 'skew'],
  }),
  a('skew', 'Extra traffic share to P0', 'Producer', 'Simulator input', 'Diverts a fraction of traffic to P0; the remainder is spread across known partitions.', {
    why: 'A single hot partition can constrain throughput even when other brokers have spare capacity.',
    tradeoff: 'Adding partitions does not split the explicitly hot P0 traffic in this model.',
    example: 'At 80% skew and six known partitions, P0 gets about 83.3%, not exactly 80%. At 0%, each gets about 16.7%.',
    scope: 'Selected producer', applies: 'Routing workload update, not a real Kafka setting.', limits: '0-95%. Aggregate routing approximates a hot key; no actual key hashing.', labDefault: '0%', control: 'skew', related: ['partitions', 'cpu'],
  }),
  a('linger', 'linger.ms: batching wait', 'Producer', 'Kafka setting', 'Time allowed to gather more records before sending an underfilled partition batch.', {
    why: 'Batching can reduce per-request overhead.', tradeoff: 'A full batch can send earlier. This is not an end-to-end latency limit; backpressure can delay sending further.',
    example: 'Compare 0 and 80 ms at the same offered workload, alongside batch.size and acknowledgement latency.',
    scope: 'Producer client', applies: 'Client recreation is abstracted; this lab retains queued records.', limits: 'Lab: 0-200 ms in 20 ms steps. Real Kafka permits non-negative values.',
    kafkaDefault: '5 ms (Kafka 4.1 Java producer)', labDefault: '20 ms (starter workload)', control: 'linger', related: ['batch', 'latency', 'cpu'], sources: ['producer'],
  }),
  a('batch', 'batch.size: partition batch limit', 'Producer', 'Kafka setting', 'Target batch capacity in bytes, per partition.', {
    why: 'Together with linger, it changes how often the producer sends requests.', tradeoff: 'Larger batches use more memory and are not guaranteed to fill at low traffic rates.',
    example: '64 KiB holds up to 64 of this simulator\'s 1 KiB records; it is not 64 records for every real workload.',
    scope: 'Producer client', applies: 'Abstracted client recreation.', limits: 'Lab menu: 4, 16, 32, 64, 128 KiB. No compression or batch protocol overhead model.',
    kafkaDefault: '16,384 bytes', labDefault: '16 KiB', control: 'batch', related: ['linger', 'cpu'], sources: ['producer'],
  }),
  a('acks', 'acks=all: acknowledgement policy', 'Producer', 'Kafka setting', 'A successful write requires acknowledgement from every current ISR member.', {
    why: 'Minimum ISR is a separate eligibility condition, not the number of acknowledgements requested.', tradeoff: 'Do not confuse configured replication factor with the current ISR.',
    example: 'RF=3, ISR=3, minimum ISR=2 still waits for all three ISR members.',
    scope: 'Producer client', applies: 'Fixed in this learning profile.', limits: 'Other acknowledgement modes and retries are not simulated.', labDefault: 'all (not editable)', related: ['min-isr', 'isr'], sources: ['topic'],
  }),
  a('min-isr', 'min.insync.replicas: write safety gate', 'Topics', 'Kafka setting', 'Minimum in-sync replica count required for the profile\'s acknowledged writes.', {
    why: 'Too few eligible replicas blocks writes rather than silently weakening the policy.', tradeoff: 'Lowering this gate changes durability; it does not repair failed replicas.',
    example: 'With RF=3 and minimum ISR=2, losing a second replica can block writes.',
    scope: 'Selected topic override', applies: 'Administrative configuration change.', limits: 'Lab range: 1 through the topic RF. ELR is disabled.',
    kafkaDefault: '1 unless overridden', labDefault: '2', control: 'min-isr', related: ['acks', 'isr', 'outage'], sources: ['topic'],
  }),
  a('capacity', 'Processing capacity per member', 'Consumer', 'Simulator input', 'Application work a consumer member can finish per simulated second.', {
    why: 'The slider models consumer application speed, not broker CPU allocation.', tradeoff: 'Nominal total capacity assumes useful ownership and balanced traffic; hot partitions and rebalances can reduce it.',
    example: 'Six active members at 700/s have 4,200/s nominal capacity, not a guarantee of that processing rate.',
    scope: 'Selected group application', applies: 'Next simulation step.', limits: '50-2,000 records/s per member in this UI. Not a Kafka configuration.', labDefault: '600 records/s', control: 'capacity', related: ['group', 'lag', 'cpu'],
  }),
  a('offset-reset', 'auto.offset.reset: missing-position policy', 'Consumer', 'Kafka setting', 'Chooses where to begin when a usable offset is missing.', {
    why: 'Newly discovered partitions may not yet have a stored position.', tradeoff: 'Changing it does not rewind an existing valid position.',
    example: 'Set earliest before expanding a topic to read new partitions from their beginning when discovered.',
    scope: 'Consumer client / group model', applies: 'Used when establishing a missing position, not on every fetch.',
    limits: 'Lab supports earliest and latest. Retention, missing historical offsets and other real-client options are outside this model.', kafkaDefault: 'latest', labDefault: 'latest', control: 'offset-reset', related: ['partitions', 'offsets'], sources: ['consumer'],
  }),
  a('commits', 'Commit after processing', 'Consumer', 'Application policy', 'Periodically records completed processing as the next restart position.', {
    why: 'The lab deliberately separates processing from commits.', tradeoff: 'With it off, committed lag can grow while processing keeps up.',
    example: 'Use Commit now to catch committed positions up to processed positions; records remain in the log.',
    scope: 'Selected consumer group', applies: 'Safe application commit policy every simulated second.', limits: 'This is NOT a faithful implementation of Java enable.auto.commit or its defaults.',
    labDefault: 'On; 1 second application cadence', control: 'auto-commit', related: ['offsets', 'lag'], sources: ['implementation'],
  }),
  a('throughput', 'Acknowledged writes', 'Metrics', 'Simulated metric', 'Successfully acknowledged records per second across all producers.', {
    why: 'Compare offered, acknowledged and failed rates. They refer to different stages.', tradeoff: 'No acknowledgements is not proof that no records were appended; buffered and in-flight work exist.',
    scope: 'Whole cluster; latest one-second simulation window', example: 'After changing a workload, step for a full second before comparing rates.',
    limits: 'A simulator counter, not a JMX measurement. It does not measure consumer processing.', control: 'metric-throughput', related: ['rate', 'acks', 'latency'],
  }),
  a('lag', 'Committed lag versus processing lag', 'Metrics', 'Simulated metric', 'Readable log end minus each group\'s committed position; processing lag uses processed positions instead.', {
    why: 'The card sums known positions across all groups. Multiple groups count the same source records independently.',
    tradeoff: 'High committed lag alone does not prove slow processing. Check commit policy and processing lag.',
    scope: 'All groups with established positions; unknown positions omitted', example: 'Processing lag near zero plus high committed lag suggests a commit-position gap.',
    limits: 'Based on this model\'s readable end. Not a claim that all Kafka monitoring tools define lag this way.', control: 'metric-lag', related: ['commits', 'capacity', 'offsets'],
  }),
  a('cpu', 'Hottest broker CPU estimate', 'Metrics', 'Simulated metric', 'The largest estimated broker work-to-capacity ratio in the last simulation window.', {
    why: 'The card is the hottest broker, not cluster-average CPU.', tradeoff: 'No OS CPU is sampled. Request overhead and replication are modelled work; these numbers are not sizing evidence.',
    scope: 'Maximum across brokers; one-second window', example: 'Compare hot-key share and batching while keeping the offered workload unchanged.',
    limits: 'Illustrative work budget capped at 100%; not request-handler utilisation or a real CPU measurement.', control: 'metric-cpu', related: ['skew', 'linger', 'batch', 'reassignment'],
  }),
  a('latency', 'Acknowledgement latency estimate', 'Metrics', 'Simulated metric', 'Mean modelled time from queued records to successful acknowledgement in the sample.', {
    why: 'Batching, broker work and replication can affect the result.', tradeoff: 'This is a mean of successful work, not p99 and not producer-to-consumer latency.',
    scope: 'Whole cluster; completed acknowledgements in the latest window', example: 'When no writes succeed, the engine displays 0; read it as no successful samples, not zero-delay delivery.',
    limits: '20 ms engine quantisation; hardware and network are not benchmarked.', control: 'metric-latency', related: ['linger', 'throughput'],
  }),
  a('reassignment', 'Move a follower replica', 'Operations', 'Administrative operation', 'Copy an existing replica to a different broker, then complete placement and clean up.', {
    why: 'This is how the lab gives an empty broker existing data to store.', tradeoff: 'Copying competes for resources. Moving a follower usually leaves producer leadership unchanged.',
    example: 'Add B4; select P0; Plan a follower move; wait for catch-up; Verify & remove throttle.',
    scope: 'One partition replica', applies: 'Asynchronous administrative operation.', limits: 'Only one follower move at a time. Arbitrary reassignment plans and RF changes are not exposed.',
    control: 'move', related: ['broker', 'throttle', 'leader'], sources: ['operations'],
  }),
  a('throttle', 'Replica copy bandwidth', 'Operations', 'Simulator input', 'A simplified ceiling for the destination replica\'s copy rate.', {
    why: 'Copying must catch up with incoming writes to finish.', tradeoff: 'Too low can stall progress; too high adds competing work. Real Kafka throttles use broker and topic settings.',
    example: 'After placement changes, Verify & remove throttle performs the explicit cleanup.',
    scope: 'Active follower move', applies: 'Changes the ongoing simulated copy.', limits: '1-32 MiB/s; convenience control, not one exact Kafka property.', labDefault: '4 MiB/s when planning', control: 'throttle', related: ['reassignment', 'cpu'], sources: ['operations'],
  }),
  a('outage', 'Broker outage: recover safely', 'Operations', 'Administrative operation', 'Restore a failed broker, then observe leader changes and replica catch-up.', {
    why: 'Online status, write availability and full redundancy are separate recovery milestones.',
    tradeoff: 'Reducing minimum ISR can remove an alert without restoring the original safety requirement.',
    example: 'Select Broker outage, inspect P0, Restore all, and observe ten healthy simulated seconds.',
    scope: 'Simulated cluster', applies: 'Normal stop/start commands; no real containers are touched.', control: 'restore', related: ['isr', 'min-isr', 'broker'], sources: ['implementation'],
  }),
];
export const CATEGORIES: Category[] = ['Concepts', 'Producer', 'Consumer', 'Topics', 'Metrics', 'Operations'];
export const getArticle = (id: string): Article | undefined => ARTICLES.find(entry => entry.id === id);
export function searchArticles(query: string, category = 'All'): Article[] {
  const terms = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  return ARTICLES.filter(entry => (category === 'All' || entry.category === category) && terms.every(term =>
    `${entry.id} ${entry.title} ${entry.summary} ${entry.why} ${entry.kind} ${entry.related.join(' ')}`.toLowerCase().includes(term)));
}
export const CONTROL_HELP: Readonly<Record<string, string>> = {
  rate: 'rate', skew: 'skew', linger: 'linger', batch: 'batch', 'min-isr': 'min-isr', members: 'group', capacity: 'capacity',
  'offset-reset': 'offset-reset', 'auto-commit': 'commits', throttle: 'throttle',
};
