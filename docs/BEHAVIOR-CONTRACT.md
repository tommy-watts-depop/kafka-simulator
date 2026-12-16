# Supported behaviour and model boundaries

This is a teaching model with explicit assumptions. **Simulator regression tests are
not proof of complete Kafka conformance.** The live comparison fixture has not been
executed in the restricted bootstrap environment.

## Versioned profile

| Dimension | v0.2.0 choice |
| --- | --- |
| Broker/client reference | Kafka 4.1.2; deliberately not the latest-release claim |
| Metadata | 4.0-IV3 |
| ELR | Disabled explicitly; do not inherit 4.1 defaults |
| Acknowledgements | `acks=all`; full current ISR, minimum ISR is an additional gate |
| Producer retries / idempotence | Not simulated; comparison client disables both |
| Leadership | Clean elections only; no unclean promotion |
| Consumer grouping | Ordinary-group concepts; simplified deterministic assignment |
| Controller quorum | Assumed healthy; separately deployed in the test fixture |
| Storage | Retained through broker stop/start; no corruption, truncation, or disk loss |
| Time | 20 ms quanta; short pedagogical delays, not Kafka defaults |

## Rules and verification

| Rule | Implementation / expected observation | Evidence level |
| --- | --- | --- |
| Consumption does not delete the log | Consumer positions advance independently of replicated end offsets | Unit tests; source-reviewed concept |
| Failure is not instant knowledge | Broker stops before simulated failure detection and election | Unit tests; deliberately approximate delays |
| Full ISR acknowledgement | A batch is acknowledged after its end is covered by the readable boundary and the write gate is met | Unit tests; selected outage contracts supplied |
| Strict minimum ISR | In the 4.1 profile, the high watermark cannot advance below minimum ISR, even with ELR disabled | Regression test; Apache implementation reference |
| One failure with RF=3/minISR=2 | Writes resume if an eligible remaining leader/replica set exists | Unit tests; live fixture defined, unexecuted |
| Two failures with RF=3/minISR=2 | Write availability is lost without weakening the policy | Unit tests; live fixture requires an ISR error, not any timeout |
| Replica return | A restarted replica must catch up before rejoining ISR | Unit and browser tests |
| Adding a broker | Existing placement stays unchanged until an explicit operation | Unit and browser tests |
| Replica movement | Destination copies; source remains until destination is caught up; verification removes the temporary throttle | Unit and browser tests; live final-placement/cleanup contract supplied |
| Partition expansion | New total must increase; new empty logs; existing replicas, offsets and RF unchanged; client discovery follows | Unit and browser tests; live contract supplied, unexecuted |
| Offset reset on new partitions | earliest starts at zero; latest starts at the readable end at discovery; existing offsets preserved | Unit tests; educational discovery delay |
| Assisted recovery | Normal commands, unchanged objectives, explicit assisted marker and exact command replay | Unit and worker tests; bounded stock recipes |
| Fetch/process/commit | Three separate positions; a restart resumes from committed progress | Unit and browser tests |
| Ordinary-group parallelism | Each partition has one owning member per group; excess members have no work | Unit tests; simplified assignment |
| Replay | Same engine/profile/scenario and timestamped commands yield the same state | Full-state equality and worker/browser tests |

References are collected in SOURCES.md. In particular, the Kafka 4.1.2 Partition
implementation checks `isUnderMinIsr` before increasing the high watermark. The
simulator follows that boundary rather than assuming the rule is conditional on ELR.

## Deliberate simplifications

**Batches.** Each record is assumed to be 1 KiB. Buffers accumulate per partition,
flush at the supported size or time condition, and consume illustrative request and
record work. Changing linger/batch settings represents client recreation with queued
work retained; client shutdown/flush/retry handshakes are not reproduced. A configured
linger shorter than one quantum cannot receive sub-20-ms timing fidelity.

**Work and CPU.** Each broker has 2,000 abstract work units per second. Produce
requests cost eight units plus one per record. Replication and reassignment consume
smaller per-record costs at their endpoints. Estimated CPU is work consumed divided
by the model budget. These constants explain direction and contention; they are not
measurements of Kafka, compression, hardware, syscalls, or a network stack.

**Hot keys.** The concentration control adds a share of traffic to partition zero,
with the remainder distributed evenly. It does not implement a Kafka client hash
function, key payloads, sticky partitioner, or key-ordering migrations.

**Replication.** Replicas have explicit progress, but byte-level storage, leader
epoch reconciliation, distributed controller races, maximal/pending ISR, fsync,
log truncation, recovery of divergent tails, and data corruption are not implemented.
A returning replica rejoins after matching the current end; real Kafka's detailed
eligibility tests are more nuanced. Claims about catastrophic data-loss recovery
must not be inferred from this model.

**Faults and retries.** Stop/start preserves replica data. Failed sends are counted;
there is no automatic retry policy or idempotent sequence tracking. The simulator
cannot demonstrate Kafka exactly-once semantics. Detection, warmup, election, and
rebalance delays are chosen for visible learning, not copied from production settings.

**Consumers.** Assignment is deterministic modulo partition index, not a faithful
implementation of Range, Sticky, Cooperative Sticky, or the new consumer protocol.
Each group subscribes to one topic. Fetches have bounded lookahead and processing
uses application capacity. 'Commit after processing' is a safe application policy
on a separate cadence, **not Java consumer poll-driven auto-commit semantics**.
The initial group starts at the existing end, so the preloaded log is not an initial backlog.

**Administrative operations.** One follower move at a time; no cancellation,
multi-partition optimization, rack awareness, disk-capacity planning, or reassignment
rollback. Copy bandwidth competes with the resource budget. Completion and throttle
cleanup are separate. Starting a new run is a simulator reset, not a Kafka rollback.

**Metrics.** One-second samples aggregate all topics/groups. The inspector can be
more current than a sampled card. Latency is measured from a model enqueue time to
model acknowledgement, so zero acknowledged records yields zero displayed latency,
not evidence of a healthy service. Committed and processing lag are relative to the
model readable boundary; no monitoring-agent, transaction, or log-start semantics
are implied. Producer buffering is shown separately.

**Curriculum.** Scenario recipes and text are data; objective evaluation is a typed
function in `packages/scenarios/src/index.ts`. Adding a new objective family requires
code and tests. There is not yet a general scenario DSL, instructor authoring UI,
formal learner scoring, counterfactual evaluator, or research-validated pedagogy.

**Supported controls.** Existing topic partition counts can increase but not decrease.
Replication factors cannot be changed online in v0.2. No deletion, retention, compression, TLS/ACLs, transactions,
Connect, Streams, share groups, or controller-incident controls are decorative: they
are intentionally absent rather than fake settings.

## Partition-expansion and assistance boundaries

New partitions are allocated deterministically across ready online brokers. This is
an explicit teaching allocator, not Kafka's rack-aware allocator. The ready-broker
and maximum-count guards are simulator constraints. Existing records are not moved,
old replicas are not rebalanced, and new partitions do not split a hot key. New
replicas receive the topic's existing RF and settings. Internal topics are excluded.

Metadata-discovery and consumer-assignment delays are deliberately short and fixed,
not Kafka defaults. Consumer assignment remains simplified. `auto.offset.reset`
applies to missing offsets on newly discovered partitions; it does not rewind valid
existing offsets. The fixture tests selected partition-expansion outcomes, not a
complete rebalance protocol or every metadata race.

Guidance observes current state. Its recommendations are bounded stock-exercise
recipes, not production advice. Autosolve dispatches ordinary commands through the
same validation and journals them; it cannot edit metrics, fabricate healthy history,
weaken objective thresholds or force completion. There is a 30-action / 180-second
virtual-time limit, and unsupported custom topologies fail closed. Help is marked in
saved runs. Pausing, stopping and manual intervention are supported. Automatic policy
execution is not resumed by import/replay, which replays recorded commands instead.

## Future changes

A semantics change needs a behaviour contract, a regression, a relevant live check
where feasible, and an explicit saved-run compatibility decision. Update the engine
or profile version before releasing a change that would reinterpret an old run.
