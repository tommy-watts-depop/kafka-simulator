import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createState, applyCommand, advance } from '../../dist/modules/packages/simulator/src/index.js';
import { ARTICLES, CATEGORIES, CONTROL_HELP, SOURCES, getArticle, searchArticles, explainState, currentValue, explainEvent, LESSONS, lessonAchieved, batchingExample, durabilityExample } from '../../dist/modules/packages/knowledge/src/index.js';
const selected = () => ({ topicId: 'orders.events', partitionId: 'orders.events:0', brokerId: 'b1', producerId: 'checkout-service', groupId: 'analytics' });
const findings = state => explainState(state, selected()).findings;

test('knowledge IDs, categories, related entries and source references are valid', () => {
  assert.equal(new Set(ARTICLES.map(a => a.id)).size, ARTICLES.length);
  assert.ok(ARTICLES.length >= 26);
  for (const a of ARTICLES) {
    assert.ok(CATEGORIES.includes(a.category));
    for (const k of ['title', 'summary', 'why', 'tradeoff', 'example', 'scope', 'applies', 'limits']) assert.ok(a[k].length > 5, `${a.id}.${k}`);
    assert.ok(a.sources.length);
    for (const s of a.sources) assert.ok(SOURCES[s], `${a.id}: ${s}`);
    for (const id of a.related) assert.ok(getArticle(id), `${a.id}: ${id}`);
  }
});
test('every currently editable setting has knowledge and a real input ID', () => {
  const html = readFileSync('apps/web/index.html', 'utf8');
  const controls = ['rate','skew','linger','batch','min-isr','members','capacity','offset-reset','auto-commit','throttle'];
  for (const id of controls) {
    assert.ok(getArticle(CONTROL_HELP[id]));
    assert.ok(html.includes(`id="${id}"`));
  }
  for (const a of ARTICLES) if (a.control) assert.ok(html.includes(`id="${a.control}"`), a.control);
});
test('Kafka defaults, model presets and application policies are distinguished', () => {
  assert.match(getArticle('linger').kafkaDefault, /^5 ms/);
  assert.match(getArticle('linger').labDefault, /^20 ms/);
  assert.equal(getArticle('min-isr').labDefault, '2');
  assert.match(getArticle('min-isr').kafkaDefault, /^1 /);
  assert.equal(getArticle('commits').kind, 'Application policy');
  assert.match(getArticle('commits').limits, /NOT/);
  for (const a of ARTICLES.filter(a => a.kind === 'Simulator input')) assert.equal(a.kafkaDefault, undefined);
});
test('search is case insensitive, multiword, category filtered and safe for arbitrary text', () => {
  assert.equal(searchArticles(' LINGER.MS ').some(a => a.id === 'linger'), true);
  assert.equal(searchArticles('committed lag', 'Metrics').some(a => a.id === 'lag'), true);
  assert.equal(searchArticles('linger', 'Consumer').length, 0);
  assert.equal(searchArticles('<script>alert(1)</script>').length, 0);
  assert.equal(searchArticles('').length, ARTICLES.length);
});
test('empty brokers are checked across all topics, not just visible placement', () => {
  const state = createState();
  applyCommand(state, { type: 'AddBroker' });
  assert.ok(findings(state).some(f => f.id === 'empty-broker' && f.evidence.includes('all topics')));
  applyCommand(state, { type: 'CreateTopic', name: 'other', partitions: 4, replicationFactor: 3, minIsr: 2 });
  assert.equal(findings(state).some(f => f.id === 'empty-broker'), false);
});
test('initial metrics are identified as waiting for a sample', () => {
  const state = createState();
  assert.ok(findings(state).some(f => f.id === 'no-sample'));
  advance(state, 1000);
  assert.equal(findings(state).some(f => f.id === 'no-sample'), false);
});
test('context counts logical partitions and replica placements separately', () => {
  const ctx = explainState(createState(), selected());
  assert.match(ctx.setup, /6 partitions/);
  assert.match(ctx.setup, /18 current replica placements/);
  assert.match(ctx.flow, /all topics/);
});
test('hot key context includes remaining uniform traffic and avoids unproven CPU attribution', () => {
  const state = createState();
  applyCommand(state, { type: 'ConfigureProducer', producerId: 'checkout-service', changes: { hotKeyPercent: 80 } });
  const finding = findings(state).find(f => f.id === 'hot-key');
  assert.match(finding.evidence, /83\.3%/);
  assert.match(finding.evidence, /not measured CPU causation/);
});
test('write availability takes precedence over secondary tuning hints', () => {
  const state = createState();
  applyCommand(state, { type: 'StopBroker', brokerId: 'b1' });
  applyCommand(state, { type: 'StopBroker', brokerId: 'b2' });
  advance(state, 1000);
  assert.equal(findings(state)[0].id, 'writes-blocked');
});
test('explanations distinguish commit lag from application processing', () => {
  const state = createState();
  applyCommand(state, { type: 'ConfigureGroup', groupId: 'analytics', changes: { autoCommit: false } });
  advance(state, 3000);
  const gap = findings(state).find(f => f.id === 'commit-gap');
  assert.ok(gap);
  assert.match(gap.next, /CPU will not/);
  assert.match(currentValue('lag', state, selected()), /committed lag.*processing lag/);
});
test('explanations flag members beyond known ownership limits', () => {
  const state = createState();
  applyCommand(state, { type: 'ConfigureGroup', groupId: 'analytics', changes: { members: 8 } });
  assert.ok(findings(state).some(f => f.id === 'idle-members'));
});
test('reassignment explanation separates copying from required verification', () => {
  const state = createState();
  applyCommand(state, { type: 'AddBroker' });
  applyCommand(state, { type: 'MoveReplica', partitionId: 'orders.events:0', source: 'b3', target: 'b4', throttleMiB: 4 });
  assert.match(findings(state).find(f => f.id === 'moving').title, /copied/);
  advance(state, 25000);
  const finding = findings(state).find(f => f.id === 'moving');
  assert.match(finding.title, /cleanup/);
  assert.equal(finding.control, 'verify');
});
test('context and current values tolerate missing clients on a new topic', () => {
  const state = createState();
  applyCommand(state, { type: 'CreateTopic', name: 'empty', partitions: 1, replicationFactor: 1, minIsr: 1 });
  const s = { ...selected(), topicId: 'empty', partitionId: 'empty:0', producerId: '', groupId: '' };
  assert.match(explainState(state, s).setup, /empty/);
  assert.equal(currentValue('linger', state, s), 'No producer selected');
  assert.equal(currentValue('commits', state, s), 'No group selected');
});
test('latency with no successful sample is not presented as zero-delay delivery', () => {
  assert.match(currentValue('latency', createState(), selected()), /No successful/);
});
test('knowledge reading and demonstration helpers do not mutate simulator state', () => {
  const state = createState(); advance(state, 2000);
  const before = structuredClone(state);
  explainState(state, selected());
  for (const a of ARTICLES) currentValue(a.id, state, selected());
  for (const e of state.events) explainEvent(e);
  for (const l of LESSONS) lessonAchieved(l.id, state, selected(), 'all');
  batchingExample(80, 64); durabilityExample(3, 2);
  assert.deepEqual(state, before);
});
test('action explanation preserves recorded evidence and distinguishes expected effects', () => {
  const state = createState(); applyCommand(state, { type: 'AddBroker' });
  const event = state.events.at(-1), explanation = explainEvent(event);
  assert.equal(explanation.eventId, event.id);
  assert.equal(explanation.changed, event.message);
  assert.match(explanation.unchanged, /stayed/);
  assert.equal(explainEvent({ ...event, type: 'UnknownFutureEvent' }), null);
});
test('partition expansion explanation does not imply redistribution or automatic hot-key splitting', () => {
  const effect = explainEvent({ id: 1, atMs: 0, type: 'PartitionsIncreased', severity: 'info', message: 'expanded' });
  assert.match(effect.unchanged, /Old records, offsets/);
  assert.match(effect.observe, /P0 skew is not spread/);
});
test('all user-change event families have a human explanation', () => {
  for (const type of ['BrokerAdded','PartitionsIncreased','TopicCreated','ProducerCreated','ConsumerGroupCreated','ProducerConfigured','ConsumerConfigured','MinimumIsrChanged','BrokerStopped','BrokerStarted','ConsumerOffsetsCommitted','ConsumerGroupRestarted','ReassignmentStarted','CopyThrottleChanged','ReassignmentVerified']) {
    assert.ok(explainEvent({ id:1, atMs:0, type, severity:'info', message:'test' }), type);
  }
});
test('batching example conserves records for the entire supported input range', () => {
  for (let linger = 0; linger <= 100; linger += 10) for (const size of [4,16,64]) {
    const result = batchingExample(linger, size);
    assert.equal(result.batches.reduce((a,b)=>a+b,0), 100);
    assert.equal(result.requests, result.batches.length);
    assert.ok(result.batches.every(b => b <= size));
    assert.ok(result.meanWaitMs >= 0 && result.meanWaitMs <= linger);
  }
});
test('batching example exposes an actual requests/wait trade-off', () => {
  const immediate = batchingExample(0,64), batched = batchingExample(80,64);
  assert.equal(immediate.requests, 100);
  assert.equal(immediate.meanWaitMs, 0);
  assert.ok(batched.requests < immediate.requests);
  assert.ok(batched.meanWaitMs > immediate.meanWaitMs);
  assert.throws(() => batchingExample(-1,64));
  assert.throws(() => batchingExample(20,NaN));
});
test('acks=all example always requires all ISR members, not just minimum ISR', () => {
  assert.deepEqual(durabilityExample(3,2), { writable:true, acknowledgements:3 });
  for (let isr = 0; isr <= 3; isr++) for (let min = 1; min <= 3; min++) assert.equal(durabilityExample(isr,min).writable, isr >= min);
  assert.throws(() => durabilityExample(4,2));
});
test('guided lessons reference existing concepts and control targets', () => {
  const html = readFileSync('apps/web/index.html', 'utf8');
  assert.equal(LESSONS.length, 8);
  for (const lesson of LESSONS) {
    assert.ok(getArticle(lesson.article));
    assert.ok(html.includes(`id="${lesson.control}"`));
    assert.ok(lesson.choices[lesson.answer]);
  }
});
test('tour checks require observable state, not arbitrary next-button clicks', () => {
  const state = createState();
  assert.equal(lessonAchieved('broker',state,selected(),'all'),false);
  assert.equal(lessonAchieved('broker',state,{...selected(),brokerId:'b2'},'all'),true);
  assert.equal(lessonAchieved('replication',state,selected(),'all'),false);
  assert.equal(lessonAchieved('replication',state,selected(),'replica'),true);
  assert.equal(lessonAchieved('failure',state,selected(),'all'),false);
});
test('learning release preserves the existing engine and saved-run version', () => {
  assert.equal(createState().engineVersion, '0.2.0');
});

test('metric movement explanations use sampled evidence, not invented measurements', async () => {
  const { explainMetric } = await import('../../dist/modules/packages/knowledge/src/index.js');
  const state = createState();
  assert.match(explainMetric('throughput',state).evidence, /No complete/);
  advance(state,2000);
  assert.match(explainMetric('cpu',state).evidence, /B1:/);
  assert.match(explainMetric('cpu',state).investigate, /No OS CPU/);
  assert.match(explainMetric('lag',state).evidence, /since the previous sample/);
  assert.match(explainMetric('throughput',state).evidence, /720\/s offered/);
  assert.equal(explainMetric('not-a-metric',state),null);
});
