# Architecture

## Boundaries

One repository, one deployable static application, no application server. The
preview server is a development convenience, not a Kafka gateway or production API.
Packages are internal source boundaries, not separately published npm packages.

```text
User input
  -> typed worker request
  -> runtime command validation
  -> session dispatch + timestamped journal
  -> deterministic simulation transition
  -> authoritative state and causal events
  -> selectors, exercise assessment, view model
  -> SVG, controls, metric samples, timeline
```

`packages/simulator` imports no UI or browser APIs and reads no wall clock or random
source. `packages/session` adds persistence semantics, not another source of truth.
`packages/scenarios` supplies initial commands, explanatory content, and objectives.
`apps/web/src/simulation.worker.ts` owns the live session. It is the only running
application component allowed to advance time or dispatch model commands.

## Engine

Time advances in fixed 20 ms quanta. The worker translates elapsed timer ticks and
selected speed into those quanta; the renderer does not drive simulation correctness.
At each quantum the model refills illustrative work budgets, detects failures,
updates elections and replicas, resolves acknowledgements, offers/flushes producer
batches, and advances consumers. Metrics are sampled once per simulated second.

The replica state is explicit: end offsets, ISR membership, leadership, and a shared
readable boundary. Producer queues retain counts and enqueue times, not user payloads.
Groups separately track fetched, processed, committed, and previously processed
positions. All offsets are exclusive next offsets.

The resource model is intentionally small: per-broker work tokens, per-request cost,
per-record costs, replication progress, and copy bandwidth. It is not CPU profiling,
a queueing-theory model of Kafka internals, or a calibrated capacity forecast.
See BEHAVIOR-CONTRACT.md for equations, boundaries, and unmodelled mechanisms.

Commands validate fully before mutation. Invariants are checked by tests and import
reconstruction. Event IDs and cause references are deterministic; the visible event
history is bounded to 300 entries and metric history to 90 samples. The command
journal is independent of those presentation windows and supports full replay.

## Worker and interface

The worker protocol is a discriminated TypeScript union. Operations include init,
command, play, speed, step, seek, replay, export, and import. Replies are authoritative
views, exported runs, restored layout, or human-readable errors.

The interface maintains only selection, canvas positions, dialogs, and display
preferences. It renders received state and never edits replica offsets or metrics.
Animations are sampled flows rather than per-record particles, and are disabled
when paused or reduced motion is requested. A flow does not imply a specific record
was acknowledged; the inspector and event timeline are authoritative.

SVG node positions survive normal metric updates. Pointer drag and Alt+arrow
movement change layout only. Topic selection changes visibility, not cluster state.
Additive topology editing and partition-count increases are implemented. Deletion,
partition-count decreases and general replication-factor changes are not supported.

The native SVG renderer is deliberately replaceable. A future React Flow renderer
must consume the same view and send the same commands; engine or replay code should
not need framework changes.

## Persistence and replay

A saved run contains format/schema identifiers, engine/profile versions, scenario,
seed, virtual cursor, ordered commands, and layout. Initial scenario actions are
part of the versioned scenario, not duplicated as user commands.

Import validates schema, versions, time alignment/order, command counts, layout
bounds, and each command against reconstructed state. It never trusts a dumped
engine object. Replacement sessions are constructed before replacing the active
one, so a rejected import is atomic.

Replay reconstructs from the starting state and applies edits at their original
virtual timestamps. Equal-timestamp commands retain journal order. Editing a
rewound run discards its future and creates a branch. Invalid edits retain the
recording. A restored checkpoint is paused but can continue normally.

There is no periodic engine snapshot cache in v0.1. Seek therefore rebuilds from
zero. The 15-minute and topology bounds limit this work. Add measured, versioned
checkpoints only if reconstruction becomes a demonstrated bottleneck.

IndexedDB stores a manual checkpoint and an autosave for the origin. Exported JSON
is independent of browser storage. Browser deletion, eviction, private mode, or
changing the origin can make local saves unavailable. Storage failures are surfaced
without taking down the simulation; export remains available.

## Testing seams

Node tests exercise the pure engine and session. Worker tests execute the actual
worker module through a test-only CommonJS transport and a controlled timer. Browser
tests default to real HTTP and module workers. The restricted in-memory transport
is never included in `dist/` and cannot validate IndexedDB reload.

The Kafka fixture uses a separate control plane and an official Java client. Its
comparison runner checks selected success/failure and recovery outcomes, not timing
or every internal transition. CPU estimates are never validated by treating live
broker CPU as an expected numeric value.

## Deployment

`npm run build` emits ES modules, type declarations, source maps, and static assets
under `dist/`. The local server serves only that directory, refuses writes/path
traversal, and supplies a restrictive Content Security Policy. A hosted deployment
must configure equivalent headers itself; Node server headers do not travel with
static files. A source-map publication policy is a deployment decision.

There is no telemetry, login, secret, remote command execution, or live-cluster
connection. Add a separate authenticated backend and security review before any
feature that executes operations on real infrastructure.

## v0.2 extension boundaries

`packages/simulator/src/partitions.ts` provides a pure expansion placement preview
used by validation, commands, and UI. Engine-owned discovery events update producers
and groups; the canvas never mutates partition state directly.

`packages/scenarios/src/guidance.ts` computes state-aware teaching advice.
`packages/session/src/assistance.ts` executes that advice through normal dispatch.
The worker owns scheduling, stopping and manual override. The guide is not part of
the engine state and cannot bypass exercise assessment. Recorded assisted commands
are replayable without executing the policy again. Run schema 2 includes the assisted
marker and engine 0.2.0; older recordings are explicitly rejected, not silently migrated.

## Read-only learning layer (v0.2.1)

`packages/knowledge` consumes types, state and recorded events. Its catalog is
shared by inline help, metrics, the Knowledge Centre and lessons. Its functions are
pure and tested not to mutate the engine. The isolated example functions do not
predict the running cluster or send commands. No LLM or network is involved.

`apps/web/src/learning.ts` presents the explanations, native modal help, hash-routed
reference page, interactive legend and guided introduction. It stores optional
learning preferences separately from saved experiments and pauses the worker for
reference reading. The existing renderer and worker command interface are retained.

See LEARNING-EXPERIENCE.md for boundaries and the still-unimplemented per-record
tracing milestone. Application 0.2.1 does not change engine 0.2.0 or saved-run schema 2.
