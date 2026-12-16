# Engineering backlog

## P0 - Close the validation gap

1. Run normal HTTP/module-worker browser tests, including IndexedDB/reload, on a
   networked developer machine and CI. Acceptance: all 13 journeys pass with transport
   evidence, screenshots, no uncaught errors, and the exact release commit recorded.
2. Execute the Docker contracts and fix any container/client API assumptions.
   Acceptance: observed profile and all six outcome groups pass; cleanup is verified;
   logs retained. This is an explicit unverified dependency of the teaching release.
3. Have a Kafka practitioner review BEHAVIOR-CONTRACT.md and failure transitions.
   Acceptance: review findings resolved or visibly documented; no timing/CPU claims
   are mistaken for Kafka guarantees.
4. Choose repository visibility, licence, owners, branch rules, and dependency policy.
   Acceptance: CI required on protected main; release environment/permissions reviewed.

## P1 - Make the core teaching journey stronger

- Add guided prediction/observation prompts and a structured debrief tied to event
  IDs. Accept multiple safe recoveries; distinguish temporary mitigation from recovery.
- Test with target developers. Ask them to predict unseen outcomes, not merely click
  through a known answer. Record misunderstandings and improve explanations.
- Add a keyboard-accessible configuration change preview and effective/pending value
  distinction. Add tests for reset/recreation semantics before adding more controls.
- Improve causal visibility of producer buffering versus replication lag versus
  consumer processing/commit lag. Introduce explicit sampled-record inspection only
  when its state can remain correct under failures and replay.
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

Accounts, cloud project sharing, instructor views, telemetry, and real-cluster labs
need privacy requirements, access control, rate/resource limits, auditability, and
isolated infrastructure. A hosted lab must use disposable approved operations, not
arbitrary commands or production-cluster endpoints.

Transactions, retention/compaction, Streams, Connect, share groups, cross-cluster
replication, controller outages, and rack/network faults require new model contracts.
Do not surface their settings before they do real, tested work.
