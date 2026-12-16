# Disposable Kafka validation fixture

**Not a production cluster. No real data. No published host ports.**

The normal web application does not need this fixture. `npm run test:kafka` owns the
fixed Compose project `kafka-flight-lab-validation`, removes old volumes, starts
three independent controllers and three brokers, executes official-client probes,
adds a fourth broker for reassignment, and cleans up in a finally block.

Prerequisites: a functioning Docker daemon, Compose plugin, image registry access,
and adequate memory (provision approximately 4 GB for this multi-node lab). The
pinned broker image is `apache/kafka:4.1.2`; its bundled jars supply the probe client.
A JDK 21 image compiles/runs the probe via the Java source-file launcher. The JDK
image uses a major-version tag; pin reviewed image digests before a teaching release.

```bash
npm run build
npm run test:kafka
# Preserve a failing fixture deliberately:
KEEP_KAFKA=1 npm run test:kafka
# Inspect and remove it:
docker compose -f infra/kafka/compose.yaml --profile validation ps
docker compose -f infra/kafka/compose.yaml --profile validation logs broker-1
npm run kafka:down
```

For manual exploration, `npm run kafka:up` starts only the initial six server nodes.
The validation runner will still clear this same project's volumes when invoked.
Do not run two validations against the same named project at once.

Formatting explicitly requests metadata 4.0-IV3, ELR level 0, and static-quorum
`kraft.version=0`. The probe checks the observed metadata/ELR profile rather than
assuming the format command was sufficient. Broker and controller roles are separate
so broker-loss tests do not unintentionally remove controller voters.

The fixture waits for observed ISR size and rejects generic connectivity timeouts
as evidence of minimum-ISR enforcement. Reassignment is an explicit Admin operation
with temporary broker/topic throttles and explicit cleanup. The probe asserts final
placement, ISR membership, readback, and removal of dynamic throttle settings.

The `client-libs` service runs only to copy image-provided jars into a disposable
volume. The `probe` service does not install packages into the host. Containers have
no production credentials. The source archive does not include Kafka jars.

Validation status at bootstrap: shell and YAML syntax checked; Docker unavailable,
so the Java client and real-cluster contract have **not** been compiled or run.
Treat a first clean run as an engineering gate, not an assumed formality.
