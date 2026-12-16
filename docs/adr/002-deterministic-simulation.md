# ADR 002: Deterministic simulation, not a real-cluster facade

Status: accepted.

A learner needs pause, replay, controlled failures, and causal explanations. Live
Kafka is useful for validation but is not a reproducible virtual clock. The product
therefore runs a bounded headless model with 20 ms transitions and explicit typed
commands. The UI is never authoritative. Resource estimates remain visibly labelled.

We pin a narrow Kafka/client/feature profile and preserve an explicit unsupported
list. Real-cluster contracts test selected outcomes independently; they do not turn
approximate timing and CPU into measurements. A new profile must not reinterpret
old experiments silently.

This trades complete Kafka fidelity for teachability and repeatability. A healthy
controller quorum, simplified assignment, and omitted catastrophic recovery must
remain visible limitations. No production endpoints or secrets may be connected to
the browser failure controls.
