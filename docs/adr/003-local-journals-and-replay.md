# ADR 003: Local-first, versioned command journals

Status: accepted.

Store scenario/profile identity, virtual cursor, ordered commands, and presentation
layout. Reconstruct imported runs rather than trusting engine-state objects. Persist
manual/autosave slots in IndexedDB and offer JSON export as the portable backup.
Strictly reject mismatched engine/profile versions and malformed/oversized input.

No account, server, sharing ACL, or cloud data retention is required. The trade-offs
are local-storage eviction and replay cost proportional to recorded duration. The
initial 15-minute/2,000-command bounds keep reconstruction bounded. Snapshot caches,
file migrations, named project libraries, and cloud collaboration are later features,
not implied by the current Save button.
