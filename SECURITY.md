# Security boundaries

This preview is a local learning simulator, not an operational control plane. It
has no authentication, backend, credentials, telemetry, or Kafka connection. Do not
add production Kafka access to the browser incident buttons.

The preview server binds to loopback by default, serves only `dist/`, accepts GET
and HEAD, prevents path traversal, and supplies a restrictive CSP. `HOST=0.0.0.0`
changes exposure and must be an intentional local choice. For static hosting,
configure headers on that platform; merely uploading files does not copy the Node
server's policy. Review source-map publication before exposing proprietary code.

Runs are untrusted input: size limit 1 MiB at file parsing, bounded commands and
simulation duration, strict fields/profile versions, bounded layout and names,
validated command execution, and reconstruction instead of arbitrary state import.
Store only experiments that are safe on the device; IndexedDB is not encrypted
application storage or a durable backup. Exported topology/client names can reveal
private system descriptions even though real Kafka payloads are not stored.

The disposable Docker network has no published host ports. It uses plaintext
internally, a fixed test cluster identity, and no security credentials; never reuse
it as a production configuration. The contract runner deletes only its explicitly
named Compose project, but everything inside that project must be treated as disposable.

The project is private/unlicensed pending owner decisions. Do not post sensitive
findings publicly. After a remote is created, its owner should enable private
security reporting or supply an appropriate contact. No security inbox is invented
in this template. Dependency/image scanning and immutable digest/action pinning are
release gates, not completed claims in this engineering preview.
