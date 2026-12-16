import type { LabEvent, Severity, SimulationState } from './types.js';
export function emit(state: SimulationState, type: string, message: string, severity: Severity = 'info', entityId?: string, causeId?: number): number {
  const event: LabEvent = { id: state.nextEventId++, atMs: state.nowMs, type, message, severity };
  if (entityId !== undefined) event.entityId = entityId;
  if (causeId !== undefined) event.causeId = causeId;
  state.events.push(event);
  if (state.events.length > 300) state.events.shift();
  return event.id;
}
export function relatedEvent(state: SimulationState, entityId: string, types: string[]): number | undefined {
  return [...state.events].reverse().find(event => event.entityId === entityId && types.includes(event.type))?.id;
}
