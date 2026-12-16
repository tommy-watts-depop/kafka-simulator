# Engineering backlog

## Delivered - v0.2.1 learning experience

- [x] Live orientation panel, interactive legend and contextual help for all controls.
- [x] Searchable shared reference, metric evidence and isolated configuration examples.
- [x] Recorded-action explanations, including Autosolve, plus eight guided lessons.
- [x] Beginner/Engineering presentation modes without changing the engine or replay.
- [ ] Per-record lifecycle tracing: needs real event provenance, not animated guesses.
- [ ] Independent Kafka content review and observed beginner usability sessions.

## P0 - Close the validation gap

1. Run normal HTTP/module-worker browser tests, including IndexedDB/reload, on a
   networked developer machine and CI. Acceptance: all 33 journeys pass with transport
   evidence, screenshots, no uncaught errors, and the exact release commit recorded. Include learning preference reload/deep links.
2. Execute the Docker contracts and fix any container/client API assumptions.
   Acceptance: observed profile and all six outcome groups pass; cleanup is verified;
   logs retained. This is an explicit unverified dependency of the teaching release.
3. Have a Kafka practitioner review BEHAVIOR-CONTRACT.md and failure transitions.
   Acceptance: review findings resolved or visibly documented; no timing/CPU claims
   are mistaken for Kafka guarantees.
4. Choose repository visibility, licence, owners, branch rules, and dependency policy.
   Acceptance: CI required on protected main; release environment/permissions reviewed.

## P1 - Live Kafka lab (target v0.3)

- [ ] Add a Simulation / Live Kafka mode selector and a separate execution adapter.
- [ ] Extend the disposable Docker fixture into a local lab lifecycle (start, stop,
  reset, health checks and cleanup); retain the validation fixture separately.
- [ ] Implement a local backend using Kafka Admin and producer/consumer clients for
  real topics, partition expansion, workloads, consumer groups and replica reassignment.
- [ ] Drive topology, ISR, leadership, lag and traffic from observed Kafka state;
  collect real broker CPU and request metrics and label unavailable measurements.
- [ ] Support broker outage, CPU pressure, reassignment and consumer lag exercises
  with evidence-based hints and verified recovery. Live autosolve must use bounded,
  approved operations; no pause, rewind or deterministic replay of a live cluster.
- [ ] Restrict destructive operations to owned disposable lab containers; bind the
  backend locally, enforce resource limits and reject production endpoints.
- [ ] Acceptance: run the live lab end to end against pinned Kafka, verify real
  administrative changes and record delivery, recover a stopped broker, and clean
  up all lab resources. Preserve the existing browser-only simulation mode.

## P1 - Make the core teaching journey stronger

- Add guided prediction/observation prompts and a structured debrief tied to event
  IDs. Accept multiple safe recoveries; distinguish temporary mitigation from recovery.
- Test with target developers. Ask them to predict unseen outcomes, not merely click
  through a known answer. Record misunderstandings and improve explanations.
- Add a keyboard-accessible configuration change preview and effective/pending value
  distinction. Add tests for reset/recreation semantics before adding more controls.
- Improve causal visibility of producer buffering versus replication lag versus
  consumer processing/commit lag. Introduce explicit sampled-record inspection only
  when its state can remain correct under failures and replay. Production, replication,
  acknowledgement, processing and commit events need attributable per-record evidence;
  the v0.2.1 UI deliberately does not fabricate that trace.
- Add reviewed fixtures for interrupted reassignment and group restart/commit outcomes.
  Never calibrate pedagogical CPU constants from one test container's utilisation.

## P2 - Editor and experiment depth

- Decide whether editor complexity justifies the React/React Flow migration described
  by ADR 001. Keep command/session and renderer changes in separate reviewable steps.
- Add named experiment libraries and branch comparison. Define version migration and
  deletion semantics. Add snapshot caches only after a measured seek-time problem.
- Generalize scenario objective primitives and validation. Add a content schema and
  authoring checks rather than accepting arbitrary executable scenario scripts.
- Add deletion/online admin operations only with behaviour contracts, safety previews,
  and tests. Cover topic scope, resource bounds, and interaction with existing groups.

## P3 - Shared or live systems (separate security design)

Accounts, cloud project sharing, instructor views, telemetry, and hosted real-cluster labs
need privacy requirements, access control, rate/resource limits, auditability, and
isolated infrastructure. A hosted lab must use disposable approved operations, not
arbitrary commands or production-cluster endpoints.

Transactions, retention/compaction, Streams, Connect, share groups, cross-cluster
replication, controller outages, and rack/network faults require new model contracts.
Do not surface their settings before they do real, tested work.
