# Learning experience, v0.2.1

## Getting oriented

Beginner view opens **What am I looking at?** above the diagram. It explains the
selected topic's topology, sampled flow directions, selected broker/partition and
current evidence needing attention. The evidence drawer lists additional findings
without pretending a CPU alert identifies a unique root cause. Metric cards cover
the entire cluster; placement and client controls follow the selected topic.

The **Highlight** legend filters production, selected-partition replication,
consumption, assumed-healthy controllers, and catching-up/offline replicas. These
are visual filters only. All categories include text, keyboard controls and pressed
state; colour is not the only information channel. Reduced motion remains supported.

Click **?** beside a setting or metric for an explanation. Reading pauses the run;
closing help does not automatically resume it. Current values are explicitly a
snapshot, with the selected topic and virtual time. **Find this control** returns
to the simulator, reveals advanced controls when necessary, and focuses the input.
Some controls are contextual: copy bandwidth needs an active reassignment.

## Knowledge Centre

A separate hash-routed page provides 26 searchable guides across concepts,
producer controls, consumer controls, topics, metrics and operations. Example URL:
`/#knowledge/linger`. It shares the same article definitions as contextual help.
External Kafka references open only when followed; no network or LLM is used for
explanations. Search is case-insensitive, term-based, and filterable by category.

Each guide distinguishes its kind (Kafka setting, simulator input, application
policy, metric, concept or administrative operation), current value, relevant Kafka
default, lab starter value, scope, application requirements, trade-offs, worked
example, model boundary and related guides. Not every concept has a default.
Simulator convenience controls must never be presented as Kafka configuration keys.

The batching example holds 100 evenly spaced 1 KiB records for one partition
constant and varies wait/capacity. Its request count and batching delay are computed,
not hardcoded illustrations. The ISR example holds RF=3 and acks=all fixed and shows
the minimum-ISR eligibility gate separately from the full-ISR acknowledgement count.
Both examples are isolated: they send no commands and are not performance forecasts.

## Reading metrics

Metric help includes sampled evidence and investigations, not just a static glossary.
Committed lag and processing lag are separate; group/partition positions not yet
known to the model are omitted and reported as such. The CPU card is the maximum
estimated broker utilisation, not an OS measurement or cluster average. Latency is
an estimated mean over successful acknowledgements, not a percentile; a sample with
no successes is not evidence of zero-delay service.

## Explanations of changes

The action panel shows what was recorded, what did not change and what to observe
next. **Review changes** includes normal user edits and Autosolve actions. Expected
benefits are explicitly distinguished from observed measurements. The explanation
list uses the engine's bounded event history, not a second authoritative journal;
replaying an earlier part of a run reconstructs the corresponding explanations.

## Guided introduction

Eight interactive steps cover brokers, partitions, offered traffic, replication,
group membership, processing/commits, batching and failure/recovery. Each asks for a
prediction, gives feedback and requires an observable task condition before Next.
An incorrect prediction is explained, not scored as a permanent failure. These are
learning checks, not a certification or robust independent student assessment.

The introduction uses the current run. It does not reset or silently undo work, and
its final screen reminds learners to restore commits/brokers or reset/save the run.
Lessons pause neither time nor the worker by themselves; normal Play and Step apply.

Beginner view hides commit/offset-reset details and the experiment replay strip
until **Show advanced controls** is selected. Engineering view exposes them. Both
views use the identical engine and offer help. View, introduction dismissal and
lesson index are optional browser-local preferences. They are not saved-run data;
storage failures do not block the app.

## Engineering boundaries

`packages/knowledge` is a pure package: catalog, current-state interpretation,
recorded-event explanations, isolated examples and lesson predicates. It reads
engine types/selectors but does not dispatch commands, advance time or mutate state.
`apps/web/src/learning.ts` owns presentation, reference routing, help dialogs and
preferences. The worker remains the only authority for simulation behaviour.

This release intentionally keeps **engine version 0.2.0 and saved-run schema 2**.
Existing v0.2 recordings and browser checkpoints remain compatible. v0.1 recordings
still need v0.1. Learning preferences have a separate namespaced storage key.

## Not implemented in this release

- Per-record production/batching/acknowledgement tracing. Aggregate counters cannot
  honestly supply that provenance. The diagram remains labelled sampled flows.
- Live Kafka execution. `infra/kafka/compose.yaml` is still contract-test
  infrastructure; the prioritised live-lab milestone remains in the roadmap.
- Full consumer protocol, controller failures, every Kafka configuration, or
  automatic root-cause attribution of hardware metrics.
- A formal accessibility audit or a completed native-browser/storage release gate
  in the restricted build environment. See VALIDATION.md.

## Manual acceptance on a normal browser

Run `npm ci && npm run check`, install the browser-test requirements, and run
`npm run test:e2e` without `BROWSER_TRANSPORT=memory`. Check saved-run reload and
learning-preference reload; open a direct Knowledge Centre link; use back/forward;
verify every help button and keyboard focus; repeat core incidents. Try the full
introduction without an instructor and record terms or visual states that remain
unclear. Semantic content still needs a Kafka practitioner review.
