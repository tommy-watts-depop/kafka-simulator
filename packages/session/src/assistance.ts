import { nextGuidance } from '../../scenarios/src/guidance.js';
import { dispatch } from './index.js';
import type { Session } from './index.js';
export interface Assistance {
  running: boolean;
  status: 'idle' | 'running' | 'waiting' | 'stopped' | 'complete' | 'blocked';
  startedAtMs: number;
  nextCheckAtMs: number;
  actionCount: number;
  message: string;
}
export const newAssistance = (): Assistance => ({ running: false, status: 'idle', startedAtMs: 0, nextCheckAtMs: 0, actionCount: 0, message: '' });
export function stopAssistance(assistant: Assistance, message = 'Stopped. Changes already applied are retained.'): void {
  assistant.running = false; assistant.status = 'stopped'; assistant.message = message;
}
export function applyGuidedStep(session: Session): string {
  const guidance = nextGuidance(session.state, session.scenarioId);
  if (!guidance.command) throw new Error(guidance.action);
  dispatch(session, guidance.command);
  session.assisted = true;
  return guidance.action;
}
export function startAssistance(session: Session): Assistance {
  const guidance = nextGuidance(session.state, session.scenarioId);
  if (guidance.kind === 'blocked' || guidance.kind === 'explore') throw new Error(guidance.action);
  if (guidance.kind === 'complete') return { ...newAssistance(), status: 'complete', message: 'Already recovered; no automatic changes were needed.' };
  session.assisted = true;
  return { ...newAssistance(), running: true, status: 'running', startedAtMs: session.state.nowMs, nextCheckAtMs: session.state.nowMs, message: 'Guided walkthrough started. Every edit is recorded as a normal command.' };
}
function completeAssistance(assistant: Assistance): void {
  assistant.running = false; assistant.status = 'complete';
  assistant.message = 'Recovered through normal actions and the full verification window. Assisted completion.';
}
/** Drive at virtual-time boundaries. This function NEVER advances the engine, resets
 * the session, edits metrics/history, or changes an assessment. Limits fail closed.
 */
export function updateAssistance(session: Session, assistant: Assistance): void {
  if (!assistant.running) return;
  const guidance = nextGuidance(session.state, session.scenarioId);
  // Completion is an observation, not an action: publish it without a recipe delay.
  if (guidance.kind === 'complete') { completeAssistance(assistant); return; }
  if (session.state.nowMs < assistant.nextCheckAtMs) return;
  assistant.nextCheckAtMs = session.state.nowMs + 1000;
  if (guidance.kind === 'blocked' || session.state.nowMs - assistant.startedAtMs >= 180000 || assistant.actionCount >= 30) {
    assistant.running = false; assistant.status = 'blocked'; assistant.message = guidance.kind === 'blocked' ? guidance.action : 'Recovery has not verified within the walkthrough limits. No result was forced. Inspect the remaining objectives or resume manually.'; return;
  }
  if (guidance.command) {
    try {
      assistant.message = applyGuidedStep(session);
      assistant.actionCount++; assistant.status = 'running'; assistant.nextCheckAtMs = session.state.nowMs + 2000;
      // Verification can satisfy the final objective in this very command.
      if (nextGuidance(session.state, session.scenarioId).kind === 'complete') completeAssistance(assistant);
    } catch (error) {
      assistant.running = false; assistant.status = 'blocked'; assistant.message = error instanceof Error ? error.message : 'Guided action rejected.';
    }
  } else {
    assistant.status = 'waiting'; assistant.message = guidance.inspect;
  }
}
