import { assignedPartitions } from '../../../packages/simulator/src/index.js';
import type { SimulationState } from '../../../packages/simulator/src/index.js';
import type { Layout } from '../../../packages/session/src/index.js';
import { escape, number } from './dom.js';
export interface Selection { topicId: string; brokerId: string; partitionId: string; producerId: string; groupId: string; layout: Layout }
type Point = { x: number; y: number };
let lastKey = '';
const svg = () => document.getElementById('topology') as unknown as SVGSVGElement;
function curve(from: Point, to: Point, kind: string, disabled = false): string {
  const dx = Math.max(45, Math.abs(to.x - from.x) * .46);
  return `<path class="flow ${kind}${disabled ? ' disabled' : ''}" d="M${from.x},${from.y} C${from.x + dx},${from.y} ${to.x - dx},${to.y} ${to.x},${to.y}"><title>${kind === 'produce' ? 'Sampled produce traffic: producer to leader' : kind === 'fetch' ? 'Consumer fetch request: consumer to broker' : 'Fetched data: broker to consumer'}</title></path>`;
}
export function renderTopology(state: SimulationState, selection: Selection, playing: boolean): void {
  const root = svg();
  const partitions = state.partitions.filter(p => p.topicId === selection.topicId);
  const producers = state.producers.filter(p => p.topicId === selection.topicId);
  const groups = state.groups.filter(g => g.topicId === selection.topicId);
  const key = JSON.stringify({ brokers: state.brokers.map(b => [b.id, b.up]), partitions: partitions.map(p => [p.id, p.leader, p.replicas.map(r => r.brokerId), p.isr]), producers: producers.map(p => [p.id, p.knownPartitions, p.rate === 0]), groups: groups.map(g => [g.id, g.members, g.knownPartitions, state.nowMs < g.rebalanceUntilMs]), selection, });
  root.classList.toggle('paused', !playing);
  if (key !== lastKey) {
    lastKey = key;
    const rowHeight = Math.max(310, 150 + partitions.length * 21);
    const height = Math.max(435, Math.ceil(state.brokers.length / 3) * rowHeight + 100, producers.length * 170 + 190, groups.length * 180 + 220);
    root.setAttribute('viewBox', `0 0 1100 ${height}`);
    const positions: Record<string, Point> = {};
    state.brokers.forEach((b, index) => { positions[`broker:${b.id}`] = selection.layout[`broker:${b.id}`] ?? { x: 231 + (index % 3) * 193, y: 100 + Math.floor(index / 3) * rowHeight }; });
    producers.forEach((p, index) => { positions[`producer:${p.id}`] = selection.layout[`producer:${p.id}`] ?? { x: 20, y: 173 + index * 170 }; });
    groups.forEach((g, index) => { positions[`group:${g.id}`] = selection.layout[`group:${g.id}`] ?? { x: 884, y: 128 + index * 180 }; });
    let paths = '';
    for (const producer of producers) {
      const pos = positions[`producer:${producer.id}`];
      const leaders = [...new Set(partitions.filter(p => producer.knownPartitions.includes(p.id)).map(p => p.leader).filter((id): id is string => id !== null))];
      for (const id of leaders) {
        const b = positions[`broker:${id}`];
        paths += curve({ x: pos.x + 159, y: pos.y + 55 }, { x: b.x + 83, y: b.y - 3 }, 'produce', !state.brokers.find(b => b.id === id)!.up || producer.rate === 0);
      }
    }
    const followed = partitions.find(p => p.id === selection.partitionId) ?? partitions[0];
    if (followed?.leader) {
      const lead = positions[`broker:${followed.leader}`];
      const leadHeight = 95 + state.partitions.filter(p => p.topicId === selection.topicId && p.replicas.some(r => r.brokerId === followed.leader)).length * 21;
      for (const replica of followed.replicas.filter(r => r.brokerId !== followed.leader)) {
        const other = positions[`broker:${replica.brokerId}`];
        const otherHeight = 95 + partitions.filter(p => p.replicas.some(r => r.brokerId === replica.brokerId)).length * 21;
        paths += `<path class="flow replica${state.brokers.find(b => b.id === replica.brokerId)!.up ? '' : ' disabled'}" d="M${lead.x + 82},${lead.y + leadHeight} Q${(lead.x + other.x) / 2 + 82},${Math.max(lead.y + leadHeight, other.y + otherHeight) + 62} ${other.x + 82},${other.y + otherHeight}"/>`;
      }
    }
    for (const group of groups) {
      const to = positions[`group:${group.id}`];
      for (const id of [...new Set(partitions.map(p => p.leader).filter((id): id is string => id !== null))]) {
        const from = positions[`broker:${id}`];
        const bh = 95 + partitions.filter(p => p.replicas.some(r => r.brokerId === id)).length * 21;
        const disabled = !state.brokers.find(b => b.id === id)!.up || group.members === 0 || state.nowMs < group.rebalanceUntilMs;
        paths += curve({ x: from.x + 84, y: from.y + bh }, { x: to.x, y: to.y + 115 }, 'consumer', disabled);
        paths += curve({ x: from.x + 84, y: from.y + bh + 6 }, { x: to.x, y: to.y + 124 }, 'fetch', disabled);
      }
    }
    const brokerNodes = state.brokers.map(b => {
      const pos = positions[`broker:${b.id}`];
      const rows = partitions.filter(p => p.replicas.some(r => r.brokerId === b.id));
      const bh = 95 + rows.length * 21;
      return `<g class="topology-node${selection.brokerId === b.id ? ' selected' : ''}${b.up ? '' : ' down'}" transform="translate(${pos.x} ${pos.y})" data-kind="broker" data-node="broker:${b.id}" data-broker="${b.id}" role="group" aria-label="Broker ${b.id.slice(1)} ${b.up ? 'online' : 'offline'}">
        <title>Broker ${b.id.slice(1)} stores replicas and handles requests. CPU is an estimate. Click its header to inspect.</title><rect class="outline" width="166" height="${bh}" rx="10"/>
        <g tabindex="0" role="button" aria-label="Select Broker ${b.id.slice(1)}" data-drag="broker:${b.id}"><rect width="166" height="45" fill="transparent"/><circle cx="14" cy="20" r="3" fill="${b.up ? '#67e8bd' : '#ff8e9d'}"/><text class="title" x="24" y="24">Broker ${b.id.slice(1)}</text><text class="label" x="13" y="43">${b.up ? 'ONLINE' : 'DOWN'}</text></g>
        ${rows.map((p, i) => `<g class="partition${selection.partitionId === p.id ? ' selected' : ''}" transform="translate(11 ${55 + i * 21})" data-partition="${escape(p.id)}" data-role="${p.leader === b.id ? 'leader' : p.isr.includes(b.id) ? 'follower' : 'catching-up'}" data-owner="${b.id}" tabindex="0" role="button" aria-label="Partition ${p.index} on ${b.id.toUpperCase()}, ${p.leader === b.id ? 'leader' : p.isr.includes(b.id) ? 'in-sync follower' : 'catching up'}"><title>One copy of P${p.index}. Reading does not remove records; the same partition appears on each replica broker.</title><rect width="144" height="18" rx="3"/><text x="7" y="12" font-family="monospace">P${p.index}</text><text class="role" x="138" y="12" text-anchor="end" style="fill:${p.leader === b.id ? '#67e8bd' : p.isr.includes(b.id) ? '#77b9ff' : '#ffca83'}">${p.leader === b.id ? 'LEADER' : p.isr.includes(b.id) ? 'FOLLOWER' : 'CATCHING UP'}</text></g>`).join('')}
        ${rows.length === 0 ? '<text class="detail" x="14" y="61">No replicas for this topic</text>' : ''}
        <text class="label" x="13" y="${bh - 22}">CPU</text><text class="detail" data-cpu-text="${b.id}" x="153" y="${bh - 22}" text-anchor="end">0%</text><rect x="13" y="${bh - 13}" width="140" height="3" rx="1.5" fill="#33445a"/><rect data-cpu-bar="${b.id}" x="13" y="${bh - 13}" width="0" height="3" rx="1.5" fill="#67e8bd"/>
      </g>`;
    }).join('');
    const producerNodes = producers.map(p => {
      const pos = positions[`producer:${p.id}`];
      return `<g class="topology-node" data-kind="producer" data-node="producer:${escape(p.id)}" transform="translate(${pos.x} ${pos.y})"><rect width="159" height="129" rx="11" fill="#142d28" stroke="#355e50"/><g data-drag="producer:${escape(p.id)}" tabindex="0" role="button" aria-label="Select producer ${escape(p.id)}"><rect width="159" height="44" fill="transparent"/><text x="15" y="28" fill="#67e8bd" font-size="10" letter-spacing="1.2">&gt;_ PRODUCER</text></g><text class="title" x="15" y="59">${escape(p.id.length > 20 ? `${p.id.slice(0, 17)}...` : p.id)}</text><text class="detail" data-producer-rate="${escape(p.id)}" x="15" y="84">${number(p.rate)} records / sec</text><text x="15" y="111" fill="#67e8bd" font-size="10" font-family="monospace">acks=all</text><text class="detail" x="5" y="154">1 KiB / record (assumed)</text></g>`;
    }).join('');
    const consumerNodes = groups.map(g => {
      const pos = positions[`group:${g.id}`];
      const visibleMembers = Math.min(g.members, 6);
      const bh = Math.max(162, 97 + visibleMembers * 19);
      return `<g class="topology-node" data-kind="group" data-node="group:${escape(g.id)}" transform="translate(${pos.x} ${pos.y})"><rect width="192" height="${bh}" rx="11" fill="#231f32" stroke="#53486d"/><g data-drag="group:${escape(g.id)}" tabindex="0" role="button" aria-label="Select consumer group ${escape(g.id)}"><rect width="192" height="43" fill="transparent"/><text x="15" y="25" fill="#b9a2ff" font-size="10" letter-spacing="1.2">CONSUMER GROUP</text></g><text class="title" x="15" y="49">${escape(g.id.length > 22 ? `${g.id.slice(0, 19)}...` : g.id)}</text>${Array.from({ length: visibleMembers }, (_, i) => {
        const assigned = assignedPartitions(state, g.id, i).map(p => `P${p.index}`).join(' ');
        return `<rect x="13" y="${63 + i * 19}" width="166" height="16" rx="3" fill="#302942"/><text x="20" y="${74 + i * 19}" font-size="9" fill="#c6b7e8" font-family="monospace">C${i + 1}  ${assigned || 'idle'}${g.members > 6 && i === 5 ? ' ...' : ''}</text>`;
      }).join('')}<text class="detail" x="15" y="${bh - 18}">${g.members === 0 ? 'No active members' : 'Fetch -> process -> commit'}</text></g>`;
    }).join('');
    root.innerHTML = `<text class="canvas-label" x="230" y="35">KAFKA CLUSTER</text><g class="controller-quorum"><title>Metadata controllers: assumed healthy, not monitored in this simulation</title><rect x="430" y="16" width="383" height="30" rx="6" fill="#172c35" stroke="#2e485a"/><circle cx="447" cy="31" r="3" fill="#67e8bd"/><circle cx="459" cy="31" r="3" fill="#67e8bd"/><circle cx="471" cy="31" r="3" fill="#67e8bd"/><text class="controller-text" x="487" y="35">KRaft controllers / assumed healthy</text></g>${paths}${brokerNodes}${producerNodes}${consumerNodes}`;
  }
  for (const b of state.brokers) {
    root.querySelector(`[data-cpu-text="${b.id}"]`)!.textContent = `${number(b.cpu)}%`;
    const bar = root.querySelector(`[data-cpu-bar="${b.id}"]`)!;
    bar.setAttribute('width', String(b.cpu * 1.4));
    bar.setAttribute('fill', b.cpu >= 85 ? '#ffca83' : '#67e8bd');
  }
  for (const p of producers) {
    const rate = root.querySelector(`[data-producer-rate="${CSS.escape(p.id)}"]`);
    if (rate) rate.textContent = `${number(p.rate)} records / sec`;
  }
}
export function installCanvasInteractions(selection: Selection, onSelect: (kind: string, id: string, owner?: string) => void, refresh: () => void): void {
  const root = svg();
  let drag: { id: string; start: Point; origin: Point; moved: boolean } | null = null;
  let movedLast = false;
  const point = (event: PointerEvent): Point => {
    const p = root.createSVGPoint(); p.x = event.clientX; p.y = event.clientY;
    return p.matrixTransform(root.getScreenCTM()!.inverse());
  };
  root.addEventListener('pointerdown', event => {
    const handle = (event.target as Element).closest<SVGGElement>('[data-drag]');
    if (!handle || event.button !== 0) return;
    const node = handle.closest<SVGGElement>('[data-node]')!;
    const transform = node.transform.baseVal.getItem(0).matrix;
    drag = { id: handle.dataset.drag!, start: point(event), origin: { x: transform.e, y: transform.f }, moved: false };
    movedLast = false;
    root.setPointerCapture(event.pointerId);
  });
  root.addEventListener('pointermove', event => {
    if (!drag) return;
    const next = point(event);
    if (Math.abs(next.x - drag.start.x) + Math.abs(next.y - drag.start.y) < 3) return;
    drag.moved = true;
    selection.layout[drag.id] = { x: Math.max(0, Math.min(900, drag.origin.x + next.x - drag.start.x)), y: Math.max(60, Math.min(root.viewBox.baseVal.height - 130, drag.origin.y + next.y - drag.start.y)) };
    refresh();
  });
  root.addEventListener('pointerup', event => {
    movedLast = drag !== null;
    if (drag && !drag.moved) { const [kind, ...id] = drag.id.split(':'); onSelect(kind, id.join(':')); }
    drag = null;
    if (root.hasPointerCapture(event.pointerId)) root.releasePointerCapture(event.pointerId);
  });
  root.addEventListener('pointercancel', () => { drag = null; });
  function activate(target: Element): void {
    const partition = target.closest<SVGGElement>('[data-partition]');
    if (partition) { onSelect('partition', partition.dataset.partition!, partition.dataset.owner); return; }
    const broker = target.closest<SVGGElement>('[data-broker]');
    if (broker) { onSelect('broker', broker.dataset.broker!); return; }
    const handle = target.closest<SVGGElement>('[data-drag]');
    if (handle) { const [kind, ...id] = handle.dataset.drag!.split(':'); onSelect(kind, id.join(':')); }
  }
  root.addEventListener('click', event => { if (!movedLast) activate(event.target as Element); movedLast = false; });
  root.addEventListener('keydown', event => {
    if (['Enter', ' '].includes(event.key)) { event.preventDefault(); activate(event.target as Element); }
    // Keyboard alternative to dragging: Alt + arrow keys on a node header.
    if (event.altKey && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) {
      const handle = (event.target as Element).closest<SVGGElement>('[data-drag]');
      if (!handle) return;
      event.preventDefault();
      const matrix = handle.closest<SVGGElement>('[data-node]')!.transform.baseVal.getItem(0).matrix;
      selection.layout[handle.dataset.drag!] = { x: Math.max(0, Math.min(900, matrix.e + (event.key === 'ArrowLeft' ? -10 : event.key === 'ArrowRight' ? 10 : 0))), y: Math.max(60, Math.min(root.viewBox.baseVal.height - 130, matrix.f + (event.key === 'ArrowUp' ? -10 : event.key === 'ArrowDown' ? 10 : 0))) };
      const id = handle.dataset.drag!;
      refresh();
      root.querySelector<SVGElement>(`[data-drag="${CSS.escape(id)}"]`)?.focus();
    }
  });
}
