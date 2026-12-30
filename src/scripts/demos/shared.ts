export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export class TimerBag {
  private ids: number[] = [];

  after(ms: number, fn: () => void): void {
    const id = window.setTimeout(() => {
      this.ids = this.ids.filter((x) => x !== id);
      fn();
    }, ms);
    this.ids.push(id);
  }

  clear(): void {
    for (const id of this.ids) {
      window.clearTimeout(id);
    }
    this.ids = [];
  }
}
