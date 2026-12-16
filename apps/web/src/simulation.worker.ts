import { newAssistance, startAssistance, stopAssistance, updateAssistance, applyGuidedStep } from '../../../packages/session/src/assistance.js';
import { advance, MAX_RUN_MS, QUANTUM_MS } from '../../../packages/simulator/src/index.js';
import { createSession, dispatch, loadRun, replayTo, saveRun } from '../../../packages/session/src/index.js';
import type { SavedRun } from '../../../packages/session/src/index.js';
import { assess } from '../../../packages/scenarios/src/index.js';
import type { Request, Response } from './protocol.js';
const scope = self as unknown as { postMessage: (message: Response) => void; onmessage: ((event: MessageEvent<Request>) => void) | null };
let session = createSession();
let playing = true;
let speed = 1;
let remainder = 0;
let tape: SavedRun | null = null;
let tapeIndex = 0;
let assistance = newAssistance();
function publish(): void {
  scope.postMessage({ kind: 'state', view: { state: session.state, scenarioId: session.scenarioId, playing, speed, replay: tape !== null, replayEndMs: tape?.cursorMs ?? session.state.nowMs, assessment: assess(session.state, session.scenarioId), commandCount: session.journal.length, assistance, assisted: session.assisted } });
}
function advanceQuantum(): void {
  if (session.state.nowMs >= MAX_RUN_MS) { playing = false; if (assistance.running) stopAssistance(assistance, 'Run limit reached; recovery was not forced.'); return; }
  if (tape && session.state.nowMs >= tape.cursorMs) { playing = false; return; }
  advance(session.state, QUANTUM_MS);
  if (!tape) updateAssistance(session, assistance);
  if (tape) {
    while (tapeIndex < tape.journal.length && tape.journal[tapeIndex].atMs <= session.state.nowMs) {
      dispatch(session, tape.journal[tapeIndex].command);
      tapeIndex++;
    }
    if (session.state.nowMs >= tape.cursorMs) playing = false;
  }
}
function seek(atMs: number): void {
  const recording = tape ?? saveRun(session);
  const replacement = replayTo(recording, atMs);
  tape = recording;
  session = replacement;
  assistance = newAssistance();
  tapeIndex = session.journal.length;
  playing = false;
  remainder = 0;
}
scope.onmessage = event => {
  try {
    const message = event.data;
    switch (message.kind) {
      case 'init': session = createSession(message.scenarioId); playing = true; tape = null; remainder = 0; assistance = newAssistance(); break;
      case 'command':
        // dispatch validates before mutation. A rejected edit must not destroy the replay tape.
        dispatch(session, message.command); tape = null;
        if (assistance.running) stopAssistance(assistance, 'Manual edit detected. Automatic changes stopped; you have control.');
        break;
      case 'assist-start':
        assistance = startAssistance(session); tape = null; playing = true; remainder = 0; updateAssistance(session, assistance); break;
      case 'assist-stop': stopAssistance(assistance); playing = false; break;
      case 'assist-step': {
        const message = applyGuidedStep(session); tape = null;
        stopAssistance(assistance, `Applied one guided action. ${message}`); break;
      }
      case 'play': if (message.playing && tape && session.state.nowMs >= tape.cursorMs) tape = null; playing = message.playing; remainder = 0; break;
      case 'speed': if (![.5, 1, 2, 4].includes(message.value)) throw new Error('Unsupported speed.'); speed = message.value; break;
      case 'step': playing = false; for (let n = 0; n < 1000 / QUANTUM_MS; n++) advanceQuantum(); break;
      case 'export': scope.postMessage({ kind: 'run', requestId: message.requestId, run: saveRun(session, message.layout) }); break;
      case 'import': {
        // Build a replacement session first: invalid imports cannot corrupt an active run.
        const loaded = loadRun(message.run);
        session = loaded.session; assistance = newAssistance(); tape = null; tapeIndex = 0; playing = false;
        scope.postMessage({ kind: 'layout', layout: loaded.run.layout });
        break;
      }
      case 'replay': if (!tape) tape = saveRun(session); seek(0); playing = true; break;
      case 'seek': seek(message.atMs); break;
    }
    publish();
  } catch (error) { scope.postMessage({ kind: 'error', message: error instanceof Error ? error.message : 'Simulation request failed.' }); }
};
setInterval(() => {
  if (!playing) return;
  try {
    remainder += 50 * speed;
    while (remainder >= QUANTUM_MS && playing) { advanceQuantum(); remainder -= QUANTUM_MS; }
    publish();
  } catch (error) { playing = false; scope.postMessage({ kind: 'error', message: error instanceof Error ? error.message : 'Simulation stopped.' }); publish(); }
}, 50);
