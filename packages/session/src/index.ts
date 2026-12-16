import { applyCommand, assertInvariants, createState, advance, ENGINE_VERSION, PROFILE_ID, QUANTUM_MS, MAX_RUN_MS, LIMITS, object, integer } from '../../simulator/src/index.js';
import type { Command, SimulationState } from '../../simulator/src/index.js';
import { SCENARIOS } from '../../scenarios/src/index.js';
import type { ScenarioId } from '../../scenarios/src/index.js';
export interface JournalEntry { atMs: number; command: Command }
export interface Layout { [id: string]: { x: number; y: number } }
export interface SavedRun {
  format: 'kafka-flight-lab/run';
  schemaVersion: 2;
  assisted: boolean;
  engineVersion: string;
  profileId: string;
  scenarioId: ScenarioId;
  seed: number;
  cursorMs: number;
  journal: JournalEntry[];
  layout: Layout;
}
export interface Session { state: SimulationState; scenarioId: ScenarioId; journal: JournalEntry[]; assisted: boolean }
export function createSession(scenarioId: ScenarioId = 'sandbox', seed = 42): Session {
  if (!Object.hasOwn(SCENARIOS, scenarioId)) throw new Error('Unknown scenario.');
  integer(seed, 0, 0xffffffff, 'Seed');
  const state = createState(seed);
  for (const command of SCENARIOS[scenarioId].initialCommands) applyCommand(state, command);
  return { state, scenarioId, journal: [], assisted: false };
}
export function dispatch(session: Session, command: unknown): void {
  if (session.journal.length >= LIMITS.commands) throw new Error('This run reached the 2,000-command limit. Save it and start a new run.');
  applyCommand(session.state, command);
  session.journal.push({ atMs: session.state.nowMs, command: structuredClone(command as Command) });
}
export function saveRun(session: Session, layout: Layout = {}): SavedRun {
  return { format: 'kafka-flight-lab/run', schemaVersion: 2, assisted: session.assisted, engineVersion: ENGINE_VERSION, profileId: PROFILE_ID, scenarioId: session.scenarioId, seed: session.state.seed, cursorMs: session.state.nowMs, journal: structuredClone(session.journal), layout: structuredClone(layout) };
}
/** Imports are reconstructed from validated commands. Arbitrary imported engine state is never trusted. */
export function validateRun(input: unknown): SavedRun {
  object(input);
  const allowed = ['format', 'schemaVersion', 'assisted', 'engineVersion', 'profileId', 'scenarioId', 'seed', 'cursorMs', 'journal', 'layout'];
  if (Object.keys(input).some(key => !allowed.includes(key))) throw new Error('Unexpected saved-run field.');
  if (input.format !== 'kafka-flight-lab/run' || input.schemaVersion !== 2) throw new Error('Unsupported saved-run format.');
  if (input.engineVersion !== ENGINE_VERSION || input.profileId !== PROFILE_ID) throw new Error('This run uses a different engine/profile. Exact replay requires the matching version; automatic migration is not supported.');
  if (typeof input.assisted !== 'boolean') throw new Error('Assisted-run marker must be a boolean.');
  if (typeof input.scenarioId !== 'string' || !Object.hasOwn(SCENARIOS, input.scenarioId)) throw new Error('Unknown scenario in saved run.');
  integer(input.seed, 0, 0xffffffff, 'Seed');
  integer(input.cursorMs, 0, MAX_RUN_MS, 'Duration');
  if (input.cursorMs % QUANTUM_MS) throw new Error('Saved time must align to the simulation quantum.');
  if (!Array.isArray(input.journal) || input.journal.length > LIMITS.commands) throw new Error('Invalid command journal.');
  let previous = 0;
  for (const entry of input.journal) {
    object(entry);
    if (Object.keys(entry).some(key => key !== 'atMs' && key !== 'command')) throw new Error('Unexpected journal field.');
    integer(entry.atMs, previous, input.cursorMs, 'Command timestamp');
    if (entry.atMs % QUANTUM_MS) throw new Error('Command time must align to the simulation quantum.');
    object(entry.command);
    previous = entry.atMs;
  }
  object(input.layout);
  if (Object.keys(input.layout).length > 32) throw new Error('Too many canvas positions.');
  for (const [id, position] of Object.entries(input.layout)) {
    if (!/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,70}$/.test(id) || ['__proto__', 'constructor', 'prototype'].includes(id)) throw new Error('Invalid layout ID.');
    object(position);
    if (Object.keys(position).some(key => !['x', 'y'].includes(key))) throw new Error('Unexpected position field.');
    for (const value of [position.x, position.y]) if (typeof value !== 'number' || !Number.isFinite(value) || Math.abs(value) > 5000) throw new Error('Canvas position out of bounds.');
  }
  return structuredClone(input) as unknown as SavedRun;
}
export function parseRun(json: string): SavedRun {
  if (new TextEncoder().encode(json).length > 1024 * 1024) throw new Error('Saved runs are limited to 1 MiB.');
  return validateRun(JSON.parse(json) as unknown);
}
export function replayTo(run: SavedRun, targetMs = run.cursorMs): Session {
  integer(targetMs, 0, run.cursorMs, 'Replay target');
  if (targetMs % QUANTUM_MS) throw new Error('Replay target must align to 20 ms.');
  const session = createSession(run.scenarioId, run.seed);
  session.assisted = run.assisted;
  for (const entry of run.journal) {
    if (entry.atMs > targetMs) break;
    advance(session.state, entry.atMs - session.state.nowMs);
    dispatch(session, entry.command);
  }
  advance(session.state, targetMs - session.state.nowMs);
  assertInvariants(session.state);
  return session;
}
export function loadRun(input: unknown): { run: SavedRun; session: Session } {
  const run = validateRun(input);
  const session = replayTo(run);
  return { run, session };
}
