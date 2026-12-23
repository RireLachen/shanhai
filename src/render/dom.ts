/** 轻量 DOM 工具 */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  cls?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (text !== undefined) el.textContent = text;
  return el;
}

export function clear(el: Element): void {
  while (el.firstChild) el.removeChild(el.firstChild);
}

export function qs<T extends Element = HTMLElement>(root: ParentNode, sel: string): T | null {
  return root.querySelector<T>(sel);
}

export function qsa<T extends Element = HTMLElement>(root: ParentNode, sel: string): T[] {
  return Array.from(root.querySelectorAll<T>(sel));
}

export function on<K extends keyof HTMLElementEventMap>(
  el: EventTarget | null,
  type: K,
  fn: (ev: HTMLElementEventMap[K]) => void,
): void {
  if (el) el.addEventListener(type, fn as EventListener);
}

export function stars(n: number, max = 5): string {
  return '★'.repeat(Math.max(0, n)) + '☆'.repeat(Math.max(0, max - n));
}

export function fmtTime(ticks: number): string {
  const total = Math.floor(ticks / 30);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}
