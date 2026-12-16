import { ARTICLES, CONTROL_HELP, SOURCES, getArticle, searchArticles, currentValue, explainState, explainMetric, explainEvent, LESSONS, lessonAchieved, batchingExample, durabilityExample } from '../../../packages/knowledge/src/index.js';
import type { Article, Effect } from '../../../packages/knowledge/src/index.js';
import type { ViewState } from './protocol.js';
import type { Selection } from './topology.js';
import { el, escape, text, time } from './dom.js';

interface Api { pause: () => void; notify: (message: string, error?: boolean) => void; about: () => void }
export interface LearningUi { update: (view: ViewState, selection: Selection) => void; revealControl: (id: string) => void }
interface Preferences { mode: 'beginner' | 'engineering'; advanced: boolean; welcomeDismissed: boolean; lesson: number }
const PREFERENCE_KEY = 'kafka-flight-lab-learning-v1';
const LEGEND: Record<string, string> = {
  all: 'Sampled flows, not individual records. Select a category to isolate its paths and roles.',
  produce: 'Green paths: producers send batches to partition leaders. Green LEADER rows identify those roles. The animation is sampled, not a record counter.',
  replica: 'Blue paths: followers copy the SELECTED partition from its leader. Other partitions also replicate but are not all drawn. Followers are being used even without producer arrows.',
  consumer: 'Purple: fetched data travels to consumers; the thinner return path represents fetch requests. Consumption moves offsets, not records out of the log.',
  controller: 'The KRaft metadata quorum is separate from the data path. Controller health is assumed, not measured, in this simulator.',
  lagging: 'Amber CATCHING UP rows and offline brokers need attention. An online broker is not necessarily an in-sync replica. This filter is not consumer lag.',
};
function readPreferences(): Preferences {
  const fallback: Preferences = { mode: 'beginner', advanced: false, welcomeDismissed: false, lesson: 0 };
  try {
    const v: unknown = JSON.parse(localStorage.getItem(PREFERENCE_KEY) ?? 'null');
    if (!v || typeof v !== 'object') return fallback;
    const p = v as Record<string, unknown>;
    return { mode: p.mode === 'engineering' ? 'engineering' : 'beginner', advanced: p.advanced === true, welcomeDismissed: p.welcomeDismissed === true, lesson: typeof p.lesson === 'number' && Number.isInteger(p.lesson) && p.lesson >= 0 && p.lesson <= LESSONS.length ? p.lesson : 0 };
  } catch { return fallback; }
}
export function installLearning(api: Api): LearningUi {
  let view: ViewState | null = null;
  let selection: Selection | null = null;
  const prefs = readPreferences();
  let legend = 'all';
  let tourOpen = false;
  let tourKey = '';
  let answer: number | null = null;
  let knowledgeId = 'broker';
  let currentPage = 'simulator';
  let effects: Effect[] = [];
  let effectKey = '';
  let overviewOpen = prefs.mode === 'beginner';
  let returnFocus: HTMLElement | SVGElement | null = null;
  const persist = (): void => { try { localStorage.setItem(PREFERENCE_KEY, JSON.stringify(prefs)); } catch { /* Optional preferences: never block the lab. */ } };
  const snapshot = (): string => view ? `Selected topic: ${selection?.topicId ?? '-'} / SIM ${time(view.state.nowMs)}. Live values below are a paused snapshot.` : 'Waiting for the simulator.';

  function setPage(page: string): void {
    currentPage = page;
    const knowledge = page === 'knowledge';
    if (knowledge) api.pause();
    el('simulator-page').hidden = knowledge;
    el('knowledge-page').hidden = !knowledge;
    el('welcome-strip').hidden = knowledge || prefs.welcomeDismissed;
    document.querySelector<HTMLElement>('.transport')!.hidden = knowledge;
    for (const id of ['simulator', 'knowledge']) {
      const button = el(`nav-${id}`);
      button.classList.toggle('active', page === id);
      if (page === id) button.setAttribute('aria-current', 'page'); else button.removeAttribute('aria-current');
    }
    if (knowledge) renderKnowledge();
  }
  function navigate(page: 'simulator' | 'knowledge', article?: string): void {
    if (article && getArticle(article)) knowledgeId = article;
    const hash = page === 'knowledge' ? `#knowledge/${knowledgeId}` : '#simulator';
    if (location.hash !== hash) location.hash = hash;
    setPage(page);
  }
  function route(): void {
    const match = /^#knowledge(?:\/([a-z-]+))?$/.exec(location.hash);
    if (match) { if (getArticle(match[1] ?? '')) knowledgeId = match[1]; setPage('knowledge'); }
    else setPage('simulator');
  }
  function applyMode(): void {
    document.body.dataset.learningMode = prefs.mode;
    document.body.classList.toggle('show-advanced', prefs.advanced || prefs.mode === 'engineering');
    el<HTMLSelectElement>('experience-mode').value = prefs.mode;
    el('advanced-toggle').hidden = prefs.mode === 'engineering';
    el('advanced-toggle').setAttribute('aria-expanded', String(prefs.advanced));
    text('advanced-toggle', prefs.advanced ? 'Hide advanced controls' : 'Show advanced controls');
    el('understand-panel').hidden = !overviewOpen;
    el('understand-toggle').setAttribute('aria-expanded', String(overviewOpen));
    persist();
  }
  function revealControl(id: string): void {
    if (currentPage !== 'simulator') navigate('simulator');
    const target = document.getElementById(id);
    if (!target) { api.notify('That control is not available in this view.'); return; }
    if (target.closest('[data-advanced]') && prefs.mode === 'beginner') { prefs.advanced = true; applyMode(); }
    if (target.closest('#migration') && el('migration').hidden) { api.notify('Copy bandwidth becomes available after you start a follower move.'); return; }
    target.scrollIntoView({ block: 'center', behavior: 'instant' });
    target.focus({ preventScroll: true });
    target.classList.add('learning-focus');
    window.setTimeout(() => target.classList.remove('learning-focus'), 2400);
  }
  function closeHelp(restoreFocus = true): void { if (!restoreFocus) returnFocus = null; el<HTMLDialogElement>('help-dialog').close(); }
  function showHelp(title: string, body: string): void {
    api.pause();
    const dialog = el<HTMLDialogElement>('help-dialog');
    if (!dialog.open) returnFocus = document.activeElement as HTMLElement;
    text('help-title', title);
    el('help-body').innerHTML = body;
    if (!dialog.open) dialog.showModal();
    el('help-close').focus();
  }
  function currentMarkup(article: Article): string {
    const value = view && selection ? currentValue(article.id, view.state, selection) : 'Waiting for state';
    return `<div class="reference-values"><div><span>Current selection</span><strong>${escape(value)}</strong></div>${article.kafkaDefault ? `<div><span>Kafka 4.1 default</span><strong>${escape(article.kafkaDefault)}</strong></div>` : ''}${article.labDefault ? `<div><span>Lab starter value (not current)</span><strong>${escape(article.labDefault)}</strong></div>` : ''}</div>`;
  }
  function articleMarkup(article: Article, full: boolean): string {
    const sourceLinks = article.sources.map(key => {
      const source = SOURCES[key as keyof typeof SOURCES];
      return source ? (key === 'implementation' ? '<button class="text-button" data-model>Simulator model &amp; limitations</button>' : `<a href="${escape(source.url)}" target="_blank" rel="noopener noreferrer">${escape(source.title)} <span class="sr-only">(opens a new tab)</span></a>`) : '';
    }).join('');
    const metric = article.category === 'Metrics' && view ? explainMetric(article.id, view.state) : null;
    const metricMarkup = metric ? `<section class="metric-evidence"><h3>What this sample tells us</h3><p>${escape(metric.evidence)}</p><p><strong>Investigate:</strong> ${escape(metric.investigate)}</p></section>` : '';
    const related = article.related.map(id => `<button class="reference-chip" ${full ? 'data-article' : 'data-help'}="${id}">${escape(getArticle(id)?.title ?? id)}</button>`).join('');
    return `<div class="reference-kind"><span class="pill">${escape(article.kind)}</span><span>${escape(article.category)}</span></div>${full ? `<h2>${escape(article.title)}</h2>` : ''}<p class="reference-summary">${escape(article.summary)}</p><p class="reference-snapshot">${escape(snapshot())}</p>${currentMarkup(article)}${metricMarkup}<div class="reference-sections"><section><h3>Why it matters</h3><p>${escape(article.why)}</p></section><section><h3>Trade-offs &amp; common mistakes</h3><p>${escape(article.tradeoff)}</p></section><section class="try-example"><h3>Try it in the lab</h3><p>${escape(article.example)}</p>${article.control ? `<button class="btn small" data-locate="${article.control}">Find this control</button>` : ''}</section><section><h3>Scope &amp; application</h3><p>${escape(article.scope)}. ${escape(article.applies)}</p></section><section><h3>Model boundary</h3><p>${escape(article.limits)}</p></section></div>${demoMarkup(article.id)}<h3 class="related-heading">Related guides</h3><div class="related-guides">${related}</div><div class="reference-sources"><strong>Sources &amp; profile</strong><p>Kafka 4.1 profile. Teaching content reviewed against documentation on 16 December 2026; not a claim of live-cluster conformance.</p>${sourceLinks}</div>${!full ? `<button class="btn full" data-article="${article.id}">Open in Knowledge Centre</button>` : ''}`;
  }
  function demoMarkup(id: string): string {
    if (['linger', 'batch'].includes(id)) return `<section class="micro-demo" data-demo="batch"><div class="eyebrow mint">ISOLATED EXAMPLE / NO CHANGE TO YOUR RUN</div><h3>Try the batching trade-off</h3><p>100 evenly spaced, 1 KiB records for one partition. No network, compression or backpressure. This is an illustration, not a cluster forecast.</p><label>Batching wait <output data-demo-output="linger">20 ms</output><input type="range" min="0" max="100" step="10" value="20" data-demo-input="linger" aria-label="Example batching delay"></label><label>Batch capacity<select data-demo-input="batch" aria-label="Example batch capacity"><option value="4">4 KiB</option><option value="16" selected>16 KiB</option><option value="64">64 KiB</option></select></label><div data-demo-result></div></section>`;
    if (['min-isr', 'acks', 'isr'].includes(id)) return `<section class="micro-demo" data-demo="isr"><div class="eyebrow mint">ISOLATED EXAMPLE / NO CHANGE TO YOUR RUN</div><h3>Can the write succeed?</h3><p>RF=3, acks=all. Assume a reachable leader and all counted replicas are caught up. Elections and in-flight requests are omitted.</p><label>Current ISR count<input type="range" min="0" max="3" value="3" data-demo-input="isr" aria-label="Example ISR count"></label><label>Minimum ISR<select data-demo-input="min"><option value="1">1</option><option value="2" selected>2</option><option value="3">3</option></select></label><div data-demo-result></div></section>`;
    return '';
  }
  function updateExamples(root: Element): void {
    root.querySelectorAll<HTMLElement>('[data-demo]').forEach(node => {
      const result = node.querySelector<HTMLElement>('[data-demo-result]')!;
      if (node.dataset.demo === 'batch') {
        const linger = Number(node.querySelector<HTMLInputElement>('[data-demo-input="linger"]')!.value);
        const batch = Number(node.querySelector<HTMLSelectElement>('[data-demo-input="batch"]')!.value);
        const demo = batchingExample(linger, batch);
        node.querySelector<HTMLOutputElement>('[data-demo-output]')!.textContent = `${linger} ms`;
        result.innerHTML = `<div class="demo-stats"><strong>${demo.requests}<span>illustrative requests</span></strong><strong>${demo.meanWaitMs.toFixed(1)} ms<span>mean batching wait</span></strong><strong>100<span>records, unchanged</span></strong></div><div class="batch-visual" aria-hidden="true">${demo.batches.slice(0, 16).map(size => `<span>${size}</span>`).join('')}${demo.batches.length > 16 ? '<small>...</small>' : ''}</div><p>Each box is one batch, labelled with its record count. This does not measure the running cluster.</p>`;
      } else {
        const isr = Number(node.querySelector<HTMLInputElement>('[data-demo-input="isr"]')!.value);
        const min = Number(node.querySelector<HTMLSelectElement>('[data-demo-input="min"]')!.value);
        const demo = durabilityExample(isr, min);
        result.innerHTML = `<div class="durability-result ${demo.writable ? 'can-write' : 'blocked'}"><strong>${demo.writable ? 'Write eligible' : 'Write blocked'}</strong><p>ISR ${isr} / minimum ${min}. ${demo.writable ? `All ${demo.acknowledgements} current ISR replicas must acknowledge, not just ${min}.` : 'Restore enough eligible replicas before expecting successful writes.'}</p></div>`;
      }
    });
  }
  function openArticle(id: string): void {
    const article = getArticle(id);
    if (!article) return;
    showHelp(article.title, articleMarkup(article, false));
    updateExamples(el('help-body'));
  }
  function renderKnowledge(): void {
    const results = searchArticles(el<HTMLInputElement>('knowledge-search').value, el<HTMLSelectElement>('knowledge-category').value);
    text('knowledge-count', `${results.length} ${results.length === 1 ? 'guide' : 'guides'}`);
    if (results.length && !results.some(a => a.id === knowledgeId)) knowledgeId = results[0].id;
    el('knowledge-list').innerHTML = results.map(a => `<button class="knowledge-result${a.id === knowledgeId ? ' active' : ''}" data-article="${a.id}" ${a.id === knowledgeId ? 'aria-current="true"' : ''}><span>${escape(a.category)} / ${escape(a.kind)}</span><strong>${escape(a.title)}</strong><small>${escape(a.summary)}</small></button>`).join('') || '<p class="empty-reference">No guides match. Try a concept such as offsets, or clear the search.</p>';
    const article = getArticle(knowledgeId);
    el('knowledge-article').innerHTML = results.length && article ? articleMarkup(article, true) : '<h2>No matching guide</h2><p>Search titles, descriptions and related terminology. Not every real Kafka setting is supported in this lab.</p>';
    updateExamples(el('knowledge-article'));
  }
  function renderContext(): void {
    if (!view || !selection) return;
    const context = explainState(view.state, selection);
    text('context-setup', context.setup);
    text('context-flow', context.flow);
    text('context-selection', context.selection);
    const finding = context.findings[0];
    text('context-attention-title', finding.title);
    text('context-attention-evidence', finding.evidence);
    el('context-attention-title').parentElement!.dataset.severity = finding.severity;
    text('context-time', `/ sample ${time(context.sampledAtMs)}`);
  }
  function renderEffects(): void {
    if (!view) return;
    effects = view.state.events.map(explainEvent).filter((e): e is Effect => e !== null);
    const key = JSON.stringify(effects.at(-1));
    if (key === effectKey) return;
    effectKey = key;
    const effect = effects.at(-1);
    el('action-explanation').hidden = !effect;
    if (!effect) return;
    text('effect-title', `${effect.title} / ${time(effect.atMs)}`);
    text('effect-changed', effect.changed);
    text('effect-unchanged', effect.unchanged);
    text('effect-observe', effect.observe);
  }
  function renderTour(): void {
    el('tour-panel').hidden = !tourOpen;
    if (!tourOpen) return;
    const lesson = LESSONS[prefs.lesson];
    const key = `${prefs.lesson}:${answer}`;
    if (key !== tourKey) {
      tourKey = key;
      if (!lesson) {
        el('tour-panel').innerHTML = '<div class="eyebrow mint">INTRODUCTION COMPLETE</div><h2 id="tour-title">You have explored the core learning loop.</h2><p>This was a guided practice run, not a certification. Your changes remain in the experiment. Restore commits and any stopped brokers, then Save or Reset as appropriate.</p><div class="tour-actions"><button class="btn" data-tour="restart">Restart introduction</button><button class="btn primary" data-tour="close">Return to the sandbox</button></div>';
      } else {
        el('tour-panel').innerHTML = `<div class="tour-heading"><div><div class="eyebrow mint">LEARN BY DOING / ${prefs.lesson + 1} OF ${LESSONS.length}</div><h2 id="tour-title">${escape(lesson.title)}</h2></div><button class="btn small ghost" data-tour="close">Exit tour</button></div><p>${escape(lesson.introduction)}</p><div class="tour-body"><div><strong>Predict first</strong><p>${escape(lesson.question)}</p><div class="prediction-options">${lesson.choices.map((choice, i) => `<button class="btn${answer === i ? ' selected-answer' : ''}" data-answer="${i}" aria-pressed="${answer === i}">${escape(choice)}</button>`).join('')}</div><p class="prediction-feedback" role="status">${answer === null ? 'Choose an answer, then try the task in the real simulator below.' : `${answer === lesson.answer ? 'Correct.' : 'Not quite.'} ${escape(lesson.explanation)}`}</p></div><div class="tour-task"><strong>Now try it</strong><p>${escape(lesson.task)}</p><p id="tour-goal" role="status"></p><button class="btn small" data-locate="${lesson.control}">Find the control</button><button class="text-button" data-help="${lesson.article}">Explain the concept</button></div></div><div class="tour-actions"><button class="btn small ghost" data-tour="back" ${prefs.lesson === 0 ? 'disabled' : ''}>Previous</button><span>Uses your current run; changes are not automatically undone.</span><button id="tour-next" class="btn primary" data-tour="next" disabled>${prefs.lesson === LESSONS.length - 1 ? 'Finish introduction' : 'Next lesson'}</button></div>`;
      }
    }
    if (lesson && view && selection) {
      const done = lessonAchieved(lesson.id, view.state, selection, legend);
      text('tour-goal', done ? 'Observed: task condition met.' : 'Waiting for the task condition in this run.');
      el<HTMLButtonElement>('tour-next').disabled = !done || answer === null;
    }
  }
  function openTour(): void {
    navigate('simulator');
    prefs.welcomeDismissed = true;
    el('welcome-strip').hidden = true;
    persist();
    tourOpen = true; tourKey = ''; renderTour();
    el('tour-panel').scrollIntoView({ block: 'start', behavior: 'instant' });
  }

  // Attach help affordances without changing existing input IDs or command handlers.
  for (const [control, id] of Object.entries(CONTROL_HELP)) {
    const label = document.querySelector<HTMLLabelElement>(`label[for="${control}"]`)!;
    const button = document.createElement('button');
    button.type = 'button'; button.className = 'help-icon'; button.dataset.help = id;
    button.textContent = '?'; button.setAttribute('aria-label', `Explain ${getArticle(id)!.title}`);
    button.title = getArticle(id)!.summary;
    // A button inside <label> can accidentally activate its input; use a sibling.
    label.parentElement!.classList.add('has-help'); label.insertAdjacentElement('afterend', button);
    const note = label.parentElement!.querySelector('small');
    if (note) { if (!note.id) note.id = `note-${control}`; el(control).setAttribute('aria-describedby', note.id); }
  }
  for (const id of ['throughput', 'lag', 'cpu', 'latency']) {
    const label = el(`metric-${id}`).parentElement!.querySelector('.metric-label')!;
    label.insertAdjacentHTML('beforeend', `<button type="button" class="help-icon" data-help="${id}" aria-label="Explain ${escape(getArticle(id)!.title)}">?</button>`);
  }
  for (const id of ['offset-reset', 'auto-commit']) {
    const parent = el(id).closest<HTMLElement>('.control')!;
    parent.dataset.advanced = '';
    if (parent.nextElementSibling?.classList.contains('config-note')) (parent.nextElementSibling as HTMLElement).dataset.advanced = '';
  }
  el('commit').parentElement!.dataset.advanced = '';
  document.querySelector<HTMLElement>('.replay-panel')!.dataset.advanced = '';
  // Plain-English descriptions supplement, rather than replace, the Kafka names.
  document.querySelector('label[for="linger"] code')!.insertAdjacentHTML('afterend', '<span class="beginner-label">Batching wait</span>');
  document.querySelector('label[for="batch"] code')!.insertAdjacentHTML('afterend', '<span class="beginner-label">Batch capacity</span>');
  document.querySelector('label[for="min-isr"] code')!.insertAdjacentHTML('afterend', '<span class="beginner-label">Minimum safe copies</span>');

  el('nav-simulator').onclick = () => navigate('simulator');
  el('nav-knowledge').onclick = () => navigate('knowledge');
  el('knowledge-search').oninput = renderKnowledge;
  el('knowledge-category').onchange = renderKnowledge;
  el('experience-mode').onchange = () => { prefs.mode = el<HTMLSelectElement>('experience-mode').value === 'engineering' ? 'engineering' : 'beginner'; overviewOpen = prefs.mode === 'beginner'; applyMode(); };
  el('advanced-toggle').onclick = () => { prefs.advanced = !prefs.advanced; applyMode(); };
  el('understand-toggle').onclick = () => { overviewOpen = !overviewOpen; applyMode(); };
  el('welcome-dismiss').onclick = () => { prefs.welcomeDismissed = true; el('welcome-strip').hidden = true; persist(); };
  el('tour-open').onclick = openTour;
  el('welcome-tour').onclick = openTour;
  el('help-close').onclick = () => closeHelp();
  el<HTMLDialogElement>('help-dialog').addEventListener('close', () => { if (returnFocus?.isConnected && !returnFocus.closest('[hidden]')) returnFocus.focus(); });
  el('context-details').onclick = () => {
    if (!view || !selection) return;
    const context = explainState(view.state, selection);
    showHelp('What is happening in this run?', `<p class="reference-snapshot">${escape(snapshot())}</p><p>${escape(context.setup)}</p><div class="finding-list">${context.findings.map(f => `<section class="finding ${f.severity}"><h3>${escape(f.title)}</h3><p><strong>Evidence:</strong> ${escape(f.evidence)}</p><p><strong>Investigate next:</strong> ${escape(f.next)}</p><button class="text-button" data-help="${f.article}">Explain the concept</button>${f.control ? `<button class="btn small" data-locate="${f.control}">Find the control</button>` : ''}</section>`).join('')}</div><p>These deterministic teaching checks report state and possible investigations, not a universal root-cause diagnosis.</p>`);
  };
  el('effect-history').onclick = () => showHelp('Your changes and their consequences', `<p>Recent recorded actions, including Autosolve actions, are shown below. This uses the bounded event window; replay revisits earlier actions. Expected effects are not claims of measured improvement. Replay regenerates this view from the event history.</p>${[...effects].reverse().map(e => `<section class="finding"><span class="eyebrow">${time(e.atMs)} / EVENT #${e.eventId}</span><h3>${escape(e.title)}</h3><p>${escape(e.changed)}</p><p><strong>Unchanged:</strong> ${escape(e.unchanged)}</p><p><strong>Observe:</strong> ${escape(e.observe)}</p><button class="text-button" data-help="${e.article}">Explain the concept</button></section>`).join('')}`);
  document.querySelector('.interactive-legend')!.addEventListener('click', event => {
    const button = (event.target as Element).closest<HTMLButtonElement>('[data-legend]');
    if (!button) return;
    legend = button.dataset.legend!;
    document.getElementById('topology')!.dataset.focus = legend;
    document.querySelectorAll<HTMLElement>('[data-legend]').forEach(node => node.setAttribute('aria-pressed', String(node.dataset.legend === legend)));
    text('legend-explanation', LEGEND[legend]); renderTour();
  });
  document.addEventListener('click', event => {
    const target = event.target as Element;
    const help = target.closest<HTMLElement>('[data-help]');
    if (help) { event.preventDefault(); openArticle(help.dataset.help!); return; }
    const locate = target.closest<HTMLElement>('[data-locate]');
    if (locate) { closeHelp(false); revealControl(locate.dataset.locate!); return; }
    const article = target.closest<HTMLElement>('[data-article]');
    if (article) {
      closeHelp(false); el<HTMLInputElement>('knowledge-search').value = ''; el<HTMLSelectElement>('knowledge-category').value = 'All';
      navigate('knowledge', article.dataset.article); el('knowledge-article').focus(); return;
    }
    if (target.closest('[data-model]')) { closeHelp(false); api.about(); return; }
    const prediction = target.closest<HTMLElement>('[data-answer]');
    if (prediction) { answer = Number(prediction.dataset.answer); renderTour(); el('tour-panel').querySelector<HTMLButtonElement>(`[data-answer="${answer}"]`)?.focus({ preventScroll: true }); return; }
    const tour = target.closest<HTMLElement>('[data-tour]');
    if (tour) {
      if (tour.dataset.tour === 'close') tourOpen = false;
      else if (tour.dataset.tour === 'restart') { prefs.lesson = 0; answer = null; }
      else if (tour.dataset.tour === 'back') { prefs.lesson = Math.max(0, prefs.lesson - 1); answer = null; }
      else if (tour.dataset.tour === 'next') { prefs.lesson = Math.min(LESSONS.length, prefs.lesson + 1); answer = null; }
      tourKey = ''; persist(); renderTour();
      if (tourOpen) { el('tour-title').tabIndex = -1; el('tour-title').focus({ preventScroll: true }); } else el('tour-open').focus({ preventScroll: true });
    }
  });
  document.addEventListener('input', event => { const root = (event.target as Element).closest('[data-demo]'); if (root) updateExamples(root.parentElement!); });
  window.addEventListener('hashchange', route);
  applyMode(); route();
  text('knowledge-count', `${ARTICLES.length} guides`);
  document.querySelector('.nav-count')!.textContent = `${ARTICLES.length} guides`;
  return {
    revealControl,
    update(next, selected) {
      const first = view === null;
      view = next; selection = selected;
      renderContext(); renderEffects(); renderTour();
      if (first && currentPage === 'knowledge') { api.pause(); renderKnowledge(); }
    },
  };
}
