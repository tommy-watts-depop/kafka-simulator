import type { Assistance } from '../../../packages/session/src/assistance.js';
import type { Command, SimulationState } from '../../../packages/simulator/src/index.js';
import type { SavedRun, Layout } from '../../../packages/session/src/index.js';
import type { ScenarioId, Assessment } from '../../../packages/scenarios/src/index.js';
export type Request =
  | { kind: 'init'; scenarioId: ScenarioId }
  | { kind: 'command'; command: Command }
  | { kind: 'play'; playing: boolean }
  | { kind: 'speed'; value: number }
  | { kind: 'step' }
  | { kind: 'assist-start' }
  | { kind: 'assist-stop' }
  | { kind: 'assist-step' }
  | { kind: 'export'; requestId: number; layout: Layout }
  | { kind: 'import'; run: unknown }
  | { kind: 'replay' }
  | { kind: 'seek'; atMs: number };
export interface ViewState { state: SimulationState; scenarioId: ScenarioId; playing: boolean; speed: number; replay: boolean; replayEndMs: number; assessment: Assessment; commandCount: number; assistance: Assistance; assisted: boolean }
export type Response = { kind: 'state'; view: ViewState } | { kind: 'run'; requestId: number; run: SavedRun } | { kind: 'error'; message: string } | { kind: 'layout'; layout: Layout };
