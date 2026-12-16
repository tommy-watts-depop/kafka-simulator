# Kafka Flight Lab

**Build a cluster. Change a setting. Break something. Understand the consequence.**

A local-first, animated Kafka learning laboratory. This repository turns the original
single-file visual demo into an independently testable simulation engine, modular
web application, versioned experiments, and an engineering workflow.

**Status: v0.2.1 learning-experience preview, not a production service or certified Kafka emulator.**
There is no Kafka connection in the learner application. Resource usage, timings, and
latency are illustrative. Read [model boundaries](docs/BEHAVIOR-CONTRACT.md) before
using it to teach operational guarantees.

![Kafka Flight Lab learning view](docs/reference/v0.2.1/learning-overview.png)

## Run locally

Use a patched Node.js 22 release and npm. `.nvmrc` selects the 22.x line.
The baseline was executed with Node 22.16.0 and npm 10.9.2.

```bash
# Extract the source ZIP, then enter its kafka-flight-lab directory.
# For an existing repository, copy/update the release files without replacing .git.
cd kafka-flight-lab

# With nvm installed, select the supported Node line before installing dependencies:
nvm install
nvm use
npm ci
npm run dev
```

Open **http://127.0.0.1:4173**. TypeScript and static assets are watched; refresh the
browser after edits. This development server does not implement hot-module replacement.

For a production-style static build:

```bash
npm run build
npm run preview
```

The deployable application is `dist/`. Serve it over HTTP(S), not `file://`:
ES modules and the module worker need a normal origin. No database, Docker, API key,
backend, or cloud account is required for the application.

## New in v0.2.1: understand what you are seeing

Start in **Beginner** view for the live **What am I looking at?** explanation.
Use the interactive **Highlight** legend to isolate flows and **?** beside each
setting or metric to read its meaning, trade-offs and current value. Help pauses the
run for reading; press Play to resume.

**Knowledge Centre** contains 26 searchable, source-linked guides and isolated
batching/ISR examples. **Guided introduction** supplies eight prediction-and-action
lessons on the actual simulator. The **Your change, explained** panel describes
recorded changes, including Autosolve actions, without claiming predicted benefits
have already occurred. Engineering view keeps detailed controls visible.

**Compatibility:** only application/knowledge code changed. The engine remains
0.2.0 and saved-run schema remains 2, so v0.2 experiments and checkpoints still work.
No new runtime dependencies, Kafka backend or live-cluster connection were added.
Per-record tracing remains a separate, explicitly deferred feature.

See [the learning experience guide](docs/LEARNING-EXPERIENCE.md) and
[validation evidence](docs/VALIDATION.md). Node 22 is still selected by `.nvmrc`;
Node 26 remains outside the supported/tested range.

## New in v0.2: partitions and assisted recovery

Select an existing topic and click **Increase partitions** beside its partition
count. Enter the **new total**, review new-replica placement, and acknowledge the
routing warning before applying. Existing records, offsets, replica placement and
replication factor stay unchanged. Only new, empty partitions are added. Producers
and consumer groups discover them after modelled metadata delays; group assignment
changes are visible. Counts cannot be decreased. The 12-per-topic and 48-per-cluster
limits are simulator limits, not Kafka limits.

Kafka's keyed routing can change when partition counts change. The simulator warns
about this but does not implement a real key hash, sticky partitioner, or per-key
ordering guarantee. The **auto.offset.reset** control demonstrates `earliest` versus
`latest` for newly discovered partitions without committed offsets. `latest` can
skip records produced before discovery; existing valid committed positions are not
reset.

For an incident, **Hint** reveals Inspect, Why, then Action guidance based on the
current state. **Locate control** focuses the relevant setting; **Apply this step**
executes the proposed ordinary command. **Autosolve** shows a confirmation and runs
a stoppable guided walkthrough, one normal action at a time. Pausing freezes virtual
time and the guide; a manual edit stops it. Recovery still requires the same service,
durability, lag and stable-window checks. Runs are marked assisted and exported
commands replay without restarting the guide. Recipes target the four stock
exercises, not arbitrary added workloads or production Kafka.

**Upgrade note:** v0.2 changes the engine and saved-run schema (version 2). It does
not silently reinterpret v0.1 JSON recordings. Export important old experiments
before upgrading and retain v0.1 to replay them. Browser storage is version-isolated;
the old database is not overwritten. Git history and remotes are not included in
the source ZIP, so it can be copied into an existing clean repository.

## What works

- Animated SVG cluster view with selectable brokers and partitions; drag headers
  or use **Alt + arrow keys** to rearrange nodes. Canvas layout is separate from simulation state.
- Add brokers, topics, producers, and ordinary consumer groups. View one topic at
  a time while metrics report the overall simulation.
- Change offered rate, hot-partition concentration, batching, minimum ISR, group
  membership, processing capacity, and a replica-copy throttle.
- Explicit record append, replica catch-up, acknowledgements, clean leadership
  changes, fetched/processed/committed offsets, and duplicate processing after restart.
- Broker-outage, CPU-saturation, replica-reassignment, and consumer-lag exercises
  with objectives, hints, verification periods, and recovery explanations.
- Pause, single-step, change speed, rewind, replay, and branch a recorded experiment.
- Manual checkpoint and autosave in IndexedDB; versioned JSON export/import.
  **Save/Load is local to this browser origin. Export is the portable backup.**
- Keyboard controls, reduced-motion support, responsive panels, and a horizontally
  scrollable topology on smaller screens. This is not a formal accessibility certification.

Start with **Broker outage**. Stop another broker, inspect the minimum-ISR write
threshold, use **Restore all**, then export and replay the run. For the CPU exercise,
keep the 3,000-record/s workload: merely turning off traffic is not recovery.

## Architecture

```text
apps/web/                 UI, SVG topology, worker adapter, local storage
packages/simulator/       Pure deterministic model, commands, validation, invariants
packages/session/         Command journal, saved-run schema, reconstruction and replay
packages/scenarios/       Exercise definitions and objective evaluation
scripts/                  Build, local serving, checks, benchmark, release packaging
tests/unit/               Engine, validation, worker-protocol and server tests
tests/e2e/                Playwright browser journeys
tests/contracts/          Real-Kafka Java probe and comparison runner
infra/kafka/              Disposable multi-broker KRaft validation fixture
.github/workflows/        Regular checks and manually triggered Kafka contracts
docs/                     Architecture, behaviour contracts, decisions and evidence
```

The application sends typed commands to a real Web Worker. The worker owns the
session and virtual clock. Views, metrics, animations, and exercise checks derive
from its state; moving a node never changes Kafka placement by itself.

There are **no third-party runtime JavaScript dependencies**. The initial renderer
uses TypeScript and native SVG instead of the proposed React/React Flow stack.
That deliberate v0.1 trade-off kept the project installable and testable in the
restricted build environment. The worker protocol and packages preserve a clean
boundary for replacing the renderer later; see [ADR 001](docs/adr/001-modular-native-ui.md).

## Engineering commands

| Command | Purpose |
| --- | --- |
| `npm run dev` | Compile, watch source, and serve locally |
| `npm run build` | Strict TypeScript compilation and static output |
| `npm run typecheck` | Type checking without output |
| `npm run lint` | Repository hygiene and deterministic-engine boundary checks |
| `npm test` | Build and run the Node test suite |
| `npm run check` | Type checking, hygiene checks, and Node tests |
| `npm run test:coverage` | Node's experimental coverage report |
| `npm run test:e2e` | Browser journeys; see setup below |
| `npm run test:kafka` | Destructive tests of this project's disposable Kafka fixture |
| `npm run benchmark` | Reference simulation/replay measurement, not Kafka sizing |
| `npm run release:archive` | Source ZIP and Git bundle from a clean committed tree |

`lint` is intentionally a small repository check, not an ESLint rule set.
The lockfile pins the TypeScript compiler. Browser tooling is a separate Python
installation, so it is not required for running or building the application.

### Browser tests

```bash
python3 -m venv .venv
. .venv/bin/activate
python -m pip install -r tests/e2e/requirements.txt
python -m playwright install chromium
npm run build
npm run test:e2e
```

On Linux CI, use `python -m playwright install --with-deps chromium` to install
browser system dependencies too. `CHROMIUM_PATH` optionally selects a local browser.
The suite starts its own HTTP server on port 4180. Set `LAB_URL` to test an already
running build. Screenshots and environment evidence go to `artifacts/e2e/`.

### Real Kafka comparisons

Docker Engine and Docker Compose are optional and required only for this suite.
Allow approximately 4 GB of available memory for the isolated multi-node fixture.
This is a resource provision, not a measured minimum or performance guarantee.

```bash
npm run build
npm run test:kafka
```

The runner owns the Compose project **`kafka-flight-lab-validation`**. It removes
that project's old containers and volumes before starting, and cleans up afterward.
**Do not put anything valuable in that project or its volumes.** Set `KEEP_KAFKA=1`
to retain a failed fixture for investigation. `npm run kafka:down` removes it.

The fixture uses three separate controllers, three initial brokers, an additional
broker for reassignment, and an official Java-client probe. No ports are published
on the host. It checks selected outcomes, not complete Kafka conformance or matching
timings. See [validation](docs/VALIDATION.md) and [fixture instructions](infra/kafka/README.md).

## Verification delivered with v0.1.0

| Check | Recorded result |
| --- | --- |
| Strict TypeScript, source checks, static build | Passed |
| Engine, input-validation, replay, worker, server tests | **78 passed** |
| Browser journeys in the restricted environment | **12 passed; 1 explicitly skipped** |
| Native HTTP/module-worker/IndexedDB reload journey | Defined in CI; not executed here |
| Real-Kafka contracts | Fixture supplied; **not run because Docker is unavailable** |
| GitHub Actions | Workflow files supplied; **not run or published to a remote** |

The restricted browser prohibited URL navigation. The local browser suite therefore
loaded the actual application code in memory and used a real classic Blob worker.
It did not mock the engine or UI. IndexedDB persistence/reload needs a real origin
and was not represented as passing. CI defaults to native HTTP, a module worker,
and the full storage test. See the [evidence report](docs/VALIDATION.md).

## Scope and compatibility

The model profile is pinned to a **Kafka 4.1.2-inspired subset**, metadata 4.0-IV3,
ELR disabled, `acks=all`, no producer retries, ordinary/classic-group concepts, and
an assumed-healthy controller quorum. These are deliberate profile choices,
**not claims about the latest Kafka release or its defaults**.

Bounds: six brokers, four topics, 48 total partitions, six producers, six consumer
groups, 2,000 user commands, 15 simulated minutes, and 1 MiB imported JSON files.
Each newly created topic has at most 12 partitions. The initial six-partition topic
means the current UI reaches 42 partitions across four topics.

Saved runs require matching engine/profile versions. v0.1 reconstructs from the
starting scenario plus commands; periodic engine-state checkpoints and version
migrations are not implemented. A seed is retained for future compatibility but
this release does not generate random simulation behaviour.

No transactions, exactly-once mode, actual payloads, retention/compaction, network
partitions, storage corruption, controller failures, Kafka Connect, Kafka Streams,
share groups, authentication, or hosted real-cluster labs are implemented.

## Next engineering gates

Before treating this as a reviewed teaching release: run the native browser and
live-Kafka suites in a normal environment, review the model with a Kafka operator,
observe target learners, and complete the [release checklist](docs/RELEASE-CHECKLIST.md).
The [roadmap](docs/ROADMAP.md) turns those gates into concrete follow-on work.

Read [CONTRIBUTING](CONTRIBUTING.md), [SECURITY](SECURITY.md), and the
[architecture](docs/ARCHITECTURE.md) before changing semantics or deployment.
The repository is private/unlicensed by default; the owner must select a licence
before public distribution. Apache Kafka is an Apache Software Foundation project;
this independent simulator is not an official Apache product.
