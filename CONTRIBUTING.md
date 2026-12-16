# Contributing

Use a branch per change and keep behaviour changes separate from visual refactors.
Read README, docs/ARCHITECTURE.md, and docs/BEHAVIOR-CONTRACT.md first. Run the app
with `npm ci && npm run dev`; use the local URL printed by the server.

## Before a pull request

Run `npm run check`. Run browser journeys when changing the interface, worker,
persistence, or imports. Add a regression for a bug before fixing it when practical.
A Kafka semantics change needs a primary reference, a model contract, and an explicit
statement of what the live fixture does and does not validate. Changes to simulation
results need an engine/profile version decision because existing runs are replayed.

Use two-space indentation, LF, descriptive types, and small cohesive modules.
Never add wall-clock reads, `Math.random`, DOM access, network access, or animation
state to the engine. Workload and infrastructure assumptions must not be presented
as real Kafka configuration keys. Keep display positions separate from placement.

Imported runs and names are untrusted. Preserve size/count/range checks and escape
user-controlled text. Do not accept scripts or executable expressions as scenario
content. Never add credentials or production endpoints to local fixtures.

## Tests and evidence

Node tests use the built modules, so `npm test` builds first. The browser suite uses
Python Playwright separately. Normal CI runs HTTP with native module workers and
real IndexedDB; the in-memory transport is for restricted environments only. Do not
replace a required path with a mock simply to make it green.

The Docker suite is intentionally explicit and destructive only to the named local
fixture. Check its logs and profile assertions. Do not report it as run without
executing it. Generated output belongs in ignored `artifacts/`; selected reviewed
reference images/evidence may be committed under `docs/reference/`.

## Ownership and release

The owner should configure CODEOWNERS with actual identities, required CI checks,
protected branches, security reporting, and release permissions after publishing a
remote. No invented maintainer identity or organization is embedded here. Choose
an appropriate licence before public distribution; dependencies retain their own.
