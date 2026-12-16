# Validation and evidence

## v0.2.1 learning-experience evidence

Executed on 16 December 2026: strict TypeScript, source hygiene checks, static build,
and **139 passing Node tests** (114 existing plus 25 knowledge/learning checks).
The engine, session, scenario and worker code were not changed by this release.
Engine 0.2.0 / schema 2 and all v0.2 run compatibility constraints are preserved.

Browser journeys were executed against the actual application code with the real
worker, using the restricted in-memory transport described below: **31 passed,
2 explicitly skipped**, across split execution. Tests 01-16 completed before the
combined command hit the execution time limit during 17; test 17 (all four stock
Autosolve cases) then passed independently, and tests 18-33 passed in a final split
run. A transient early-export assertion in test 20 was corrected to wait for the
worker's replay-start acknowledgement before waiting for completion; final replay
round trips pass. No simulator result was changed to satisfy the assertion.

The new journeys cover help/defaults, search and empty results, keyboard legend,
empty-broker explanations, processing-versus-commit evidence, isolated examples,
all eight guided lessons, beginner-mode reveal/focus, markup-safe search, mobile
layout, reduced motion, Autosolve explanations and dialog keyboard behaviour.
Screenshots were visually inspected and clean reference captures are supplied.

**Still not verified here:** native HTTP/ES-module worker loading, IndexedDB reload,
learning-preference reload/deep links on a normal origin, live Kafka contracts,
hosted CI, a formal accessibility audit, and independent Kafka practitioner review.
The two skipped browser tests are 13 (experiment storage/reload) and 32 (learning
preferences/reload/deep links). The HTTP attempt returned
`net::ERR_BLOCKED_BY_ADMINISTRATOR`; no browser policy was bypassed.

The environment provides Node 22.16.0, npm 10.9.2 and TypeScript 5.8.3. Registry
access was unavailable (`EAI_AGAIN`), so the existing compiler installation was
reused locally; a fresh network `npm ci` was not validated in this environment.
No dependencies were added or compiler versions changed. A developer installation
and the supplied normal-HTTP CI suite remain release gates.

Reference material and output excerpts are under `docs/reference/v0.2.1/`.
See LEARNING-EXPERIENCE.md for the delivered scope and explicitly deferred features.

## v0.2.0 update evidence

Executed in the current environment: strict TypeScript, repository source checks,
static build, and **114 passing Node tests**. New tests cover partition expansion,
validation without mutation, old offset/placement preservation, metadata discovery,
earliest/latest discovery, guided recovery of all four stock exercises, manual
intervention, unchanged assessment thresholds, assisted markers and exact replay.

Browser verification uses the same restricted in-memory transport described below.
The update rerun passed tests 01-12 and 14-16 (15 journeys); test 13 explicitly skipped
IndexedDB/reload. The command time budget expired during test 17. Tests 17-20 were
then executed separately. That run exposed a completion-status lag after reassignment
verification; it was fixed with a new unit regression. The final 17-20 rerun passed
all four tests, including all four stock autosolve scenarios: **19 browser journeys
passed across split execution, one storage journey skipped**. This is not evidence
of the native HTTP or IndexedDB path. Output is retained under docs/reference/v0.2/.

Docker/live Kafka and native HTTP/module-worker/IndexedDB browser paths remain
unverified here. The Java/Node contract now includes partition expansion and
unchanged existing data, RF and placement. Supplying that contract is not equivalent
to executing it. No new live-Kafka validation claim is made.

## Bootstrap evidence: v0.1.0

**Executed:** strict TypeScript, repository source checks, static build, 78 Node tests,
12 browser journeys, and a bounded reference workload measurement.

**Not executed:** the native HTTP/module-worker/IndexedDB reload path; live Kafka
containers; hosted GitHub Actions. These are explicit next gates, not passing checks.

The environment had Node 22.16.0, npm 10.9.2, Python Playwright 1.57.0, and Chromium
144.0.7559.96. Network access to package registries was unavailable. TypeScript 5.8.3
was installed from the local npm cache; no third-party runtime code was required.
Docker was absent. The contract runner was invoked and recorded `status: not-run`
with `spawnSync docker ENOENT`; it did not silently pass or replace Kafka with a mock.

## What the tests establish

The Node suite covers deterministic clock chunking, configuration rejection without
mutation, ISR/leadership recovery, full-ISR acknowledgement, strict minimum-ISR
readability, no auto-rebalance on broker addition, follower migration, processing
and committed offsets, repeated processing, ordinary-group parallelism, workload
preservation, bounded runs, schema rejection, full-state replay, branching, worker
message ordering, atomic import, and static-server security boundaries.

Generated fault/action sequences check invariants across 12 seeds and 90 actions per
seed. The seed drives the test-action generator, not random behaviour inside the
production simulator. This is bounded generated regression coverage, not a proof
over every possible execution.

The browser suite exercises the actual UI and worker: outage/recovery, minimum-ISR
blocking, topic/client creation, interrupted reassignment/cleanup, CPU recovery at
the original load, saved-run exports/imports, invalid versions, replay/branching,
separate offsets, keyboard controls, reduced motion, mobile layout, invalid topic
submission, and absence of runtime external application requests.

## Restricted-browser transport

The local Chromium policy blocked navigation to all URLs. Tests did not alter the
policy. Instead `BROWSER_TRANSPORT=memory` loaded the actual source in memory using
`scripts/test-bundle.mjs`, with a **real classic Blob Web Worker**. Only the module
loading/worker construction transport changes. It is not shipped in `dist/`.

An opaque in-memory origin cannot establish the real IndexedDB/reload behaviour.
That journey is explicitly skipped. This transport also does not establish native
ES-module loading, hosting CSP compatibility, or a full browser accessibility audit.
The Node server tests check response headers and module MIME types separately.

Normal local/CI execution uses HTTP and a native module worker, and includes the
storage journey. Do not set `BROWSER_TRANSPORT=memory` in normal CI to hide a failure.

```bash
# Normal validation, including IndexedDB/reload
npm run build
npm run test:e2e

# Restricted-environment diagnostic only
BROWSER_TRANSPORT=memory CHROMIUM_PATH=/usr/bin/chromium npm run test:e2e
```

## Live Kafka contracts

`npm run test:kafka` creates a disposable independent-controller, three-broker
cluster. A fourth broker is started for reassignment. The Java probe uses the client
and server-common jars copied from `apache/kafka:4.1.2`; no Maven installation or
extra Node Kafka client is required.

The setup asserts metadata 4.0-IV3 and disabled ELR. The probe waits for observed ISR
states rather than assuming an arbitrary fixed sleep implies recovery. It checks:
healthy acknowledged writes and readback; one-broker failover; a specific ISR failure
with two brokers down; full recovery/readback; follower placement change and throttle
cleanup. The Node runner compares those supported outcomes with the simulator.

These are **selected behavioural contracts**, not Kafka protocol certification.
They do not validate consumer-group rebalance fidelity, CPU estimates, timing,
latency percentiles, controller faults, every ISR race, or every failure ordering.
The Java probe could not be compiled/executed here without its container-provided
jars. YAML and shell syntax were checked, not represented as a working Docker run.

Review `artifacts/kafka/result.json` and `compose.log` after execution. A missing
Docker binary is a non-zero command result with `status: not-run`, not a skip-as-pass.
The manually triggered GitHub workflow performs this gate separately from fast CI.

## Reference workload, not an SLO

`scripts/benchmark.mjs` creates six brokers, 42 partitions, six producers, and six
groups, advances 60 simulated seconds, then reconstructs the same run. One bootstrap
measurement on this Linux x64 container recorded 135 ms advancing and 90 ms replaying,
with a 1,501-byte exported journal. These are a single development observation,
not browser-frame-rate measurements, supported-hardware guarantees, or Kafka capacity.
Rerun on the target device before defining a performance budget.

## Release evidence to retain

Record tool versions and transport, test output, screenshots, the fixture's observed
profile, and a commit identifier. Keep generated output under `artifacts/` (ignored
by Git); selected bootstrap summaries/screenshots live under `docs/reference/`.
Never mark a live-Kafka row passed solely because a simulator unit test passed.
