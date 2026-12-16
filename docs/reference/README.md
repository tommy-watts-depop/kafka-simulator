# Bootstrap evidence

These are selected evidence files from the v0.1.0 working tree, not fabricated CI
badges or claims of a hosted release.

- `bootstrap-validation.json`: passed checks and explicit unverified gates.
- `browser-results.txt`, `browser-environment.json`: actual local browser run and
  its in-memory transport limitation. The IndexedDB/reload journey is skipped.
- `app-*.png`: actual screenshots from that browser run.
- `node-coverage.txt`: Node's experimental coverage output. It includes generated
  modules, test code, and test helpers; the overall percentage is not UI coverage.
- `benchmark.json`: one development-container reference measurement, not an SLO.
- `kafka-contract-status.json`: the invoked contract runner recorded `not-run`
  because Docker was unavailable. Syntax checks do not replace a real fixture run.

After publishing a remote, retain fresh CI and Docker evidence for the actual
release commit. Do not edit this evidence to mark unexecuted checks as passing.
