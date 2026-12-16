# v0.2 release-check evidence

- checks.txt: final type checks, repository hygiene, build and 114 passing Node tests.
- browser-first-part.txt: partial in-memory browser execution, terminated by the
  command time budget during test 17; tests 01-12 and 14-16 passed, test 13 skipped.
- browser-final-part.txt: separate successful execution of tests 17-20 after fixing
  immediate guided-completion status. The all-scenario test covers four exercises.

No native HTTP/module-worker/IndexedDB or live-Kafka pass is claimed. This evidence
uses Node 22.16.0 and Chromium 144.0.7559.96 with an in-memory browser transport.
