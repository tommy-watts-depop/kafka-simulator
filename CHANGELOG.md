# Changelog

## 0.2.0 - Partition expansion and assisted recovery

- Added a validated IncreasePartitions command, dry-run placement preview, routing
  acknowledgement, empty new replicas, and preservation of all existing partition
  logs, offsets, replication factor and placement.
- Added modelled producer metadata discovery and consumer discovery/reassignment,
  with visible progress and earliest/latest offset reset for new partitions.
- Added progressive state-aware hints, locate-control, one-step help, and stoppable
  autosolve using normal journalled commands and unchanged recovery objectives.
- Marked assisted runs and preserved exact command replay without rerunning automation.
- Added unit, worker and browser regressions and a live-Kafka partition-increase
  contract (Docker execution remains unverified in this environment).
- Bumped engine to 0.2.0 and saved-run schema to 2; isolated browser storage by engine.
  Old recordings require the matching old engine; no implicit migration is performed.
- Added the missing nvm selection steps to installation instructions.

## 0.1.0 - Engineering preview

- Replaced the single-file prototype with a typed, modular static application.
- Added independent deterministic simulator, session journal and scenario packages.
- Added explicit replica progress, strict minimum-ISR read/write gating, clean failure
  recovery, separate fetched/processed/committed progress, and safe commit policy.
- Added workload-aware batching, illustrative resource contention, and explicit
  reassignment verification/throttle cleanup.
- Preserved animated cluster design; added additive topology editing, draggable and
  keyboard-positionable nodes, accessible controls, reduced motion, mobile layout.
- Added local checkpoint/autosave, versioned JSON import/export, replay and branching.
- Added engine, input, worker, server, and browser regression suites; Docker-based
  selected Kafka contract fixture and CI workflows.
- Documented version/profile boundaries, architecture decisions, security assumptions,
  contribution workflow and release gates.

Known validation gaps: native HTTP/module-worker/IndexedDB browser run and actual
Docker/Kafka fixture execution remain unverified in the restricted bootstrap environment.
No hosted repository, cloud deployment, full Kafka fidelity, or production readiness
is claimed by this release.
