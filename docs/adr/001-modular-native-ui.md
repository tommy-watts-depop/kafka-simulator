# ADR 001: Framework-independent engine and native UI for v0.1

Status: accepted for the engineering preview; review before a larger editor rollout.

## Context

The prototype established a useful visual language but combined model and interface.
The proposed target was React/TypeScript with React Flow and Vite. Package registries
were unavailable during bootstrap, while a pinned TypeScript compiler and Chromium
were available. Shipping uninstalled framework imports would not provide a verified
working baseline.

## Decision

Use native TypeScript ES modules, SVG, CSS, and an actual Web Worker. Build with
TypeScript and small Node scripts. Keep engine, session, scenarios, and worker
protocol independent of the renderer. No framework code, CDN scripts, or fabricated
lockfile entries are used. A real npm lockfile pins the available compiler.

## Consequences

The current project is executable and has a small dependency surface. Dragging,
keyboard navigation, stable rendering, and responsive behaviour are our responsibility.
There is no HMR, framework component ecosystem, or automatic graph layout. Do not
add a growing generic graph editor to this renderer by accident.

React/React Flow remains a reasonable future choice. Introduce it in a normal
networked environment with an ADR, dependency/security review, and equivalent browser
journeys. Keep the worker protocol and testable model unchanged unless requirements
justify a separate semantic change. A framework migration is not a prerequisite to
running or reviewing the delivered v0.1.
