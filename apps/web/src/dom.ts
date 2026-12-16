export function el<T extends HTMLElement = HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Missing UI element: ${id}`);
  return node as T;
}
export const escape = (text: string | number): string => String(text).replace(/[&<>"']/g, value => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[value]!);
export const number = (value: number): string => Math.round(value).toLocaleString('en-GB');
export const time = (milliseconds: number): string => `${String(Math.floor(milliseconds / 60000)).padStart(2, '0')}:${String(Math.floor(milliseconds / 1000) % 60).padStart(2, '0')}`;
export function text(id: string, value: string): void { const node = el(id); if (node.textContent !== value) node.textContent = value; }
export function setOptions(id: string, values: { value: string; label: string }[], selected: string): void {
  const select = el<HTMLSelectElement>(id);
  const signature = JSON.stringify(values);
  if (select.dataset.options !== signature) {
    select.innerHTML = values.map(item => `<option value="${escape(item.value)}">${escape(item.label)}</option>`).join('');
    select.dataset.options = signature;
  }
  if (document.activeElement !== select) select.value = selected;
}
export function icon(name: string): string {
  const paths: Record<string, string> = {
    branch: '<path d="M6 3v14a3 3 0 0 0 3 3h3M6 8h7a5 5 0 0 0 5-5"/><circle cx="6" cy="3" r="2"/><circle cx="6" cy="12" r="2"/><circle cx="15" cy="20" r="2"/><circle cx="18" cy="3" r="2"/>',
    server: '<rect x="3" y="3" width="18" height="7" rx="2"/><rect x="3" y="14" width="18" height="7" rx="2"/><path d="M7 6.5h.01M7 17.5h.01M16 7h2M16 18h2"/>',
    cpu: '<rect x="6" y="6" width="12" height="12" rx="2"/><path d="M9 1v5m6-5v5M9 18v5m6-5v5M1 9h5m-5 6h5M18 9h5m-5 6h5"/><rect x="10" y="10" width="4" height="4"/>',
    move: '<path d="M4 7h16m-5-5 5 5-5 5M20 17H4m5-5-5 5 5 5"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 6v6l4 2"/>',
    play: '<path d="m8 4 12 8-12 8Z"/>', pause: '<path d="M8 5v14M16 5v14"/>',
    plus: '<path d="M12 4v16M4 12h16"/>', save: '<path d="M5 3h12l4 4v14H3V3h2Z"/><path d="M7 3v6h10V3M7 21v-8h10v8"/>',
    chevron: '<path d="m8 4 8 8-8 8"/>', reset: '<path d="M3 11a9 9 0 1 1 3 8M3 3v8h8"/>',
  };
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name] ?? paths.branch}</svg>`;
}
