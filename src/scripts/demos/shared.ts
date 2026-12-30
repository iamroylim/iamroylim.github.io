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

/**
 * Unified manual-step + auto-play controller shared across interactive demos.
 */
export class StepPlayer {
  private timers = new TimerBag();
  private idx = 0;
  private playing = false;
  private steps: Array<() => void> = [];

  constructor(
    private buildSteps: () => Array<() => void>,
    private onReset: () => void,
    private onState: (idx: number, total: number, playing: boolean) => void,
    private intervalMs = 460
  ) {
    this.steps = this.buildSteps();
  }

  get current(): number {
    return this.idx;
  }

  get total(): number {
    return this.steps.length;
  }

  get isPlaying(): boolean {
    return this.playing;
  }

  reset(): void {
    this.timers.clear();
    this.idx = 0;
    this.playing = false;
    this.onReset();
    this.steps = this.buildSteps();
    this.onState(0, this.steps.length, false);
  }

  next(): void {
    this.timers.clear();
    this.playing = false;
    if (this.idx >= this.steps.length) {
      this.onReset();
      this.idx = 0;
      this.steps = this.buildSteps();
    } else if (this.idx === 0) {
      this.onReset();
      this.steps = this.buildSteps();
    }
    if (this.idx < this.steps.length) {
      this.steps[this.idx]();
      this.idx += 1;
    }
    this.onState(this.idx, this.steps.length, false);
  }

  play(): void {
    this.timers.clear();
    if (this.idx >= this.steps.length) {
      this.onReset();
      this.idx = 0;
      this.steps = this.buildSteps();
    } else if (this.idx === 0) {
      this.onReset();
      this.steps = this.buildSteps();
    }
    this.playing = true;
    this.onState(this.idx, this.steps.length, true);

    const tick = (delay: number) => {
      this.timers.after(delay, () => {
        if (!this.playing) return;
        if (this.idx < this.steps.length) {
          this.steps[this.idx]();
          this.idx += 1;
          const done = this.idx >= this.steps.length;
          if (done) this.playing = false;
          this.onState(this.idx, this.steps.length, this.playing);
          if (!done) tick(this.intervalMs);
        }
      });
    };
    tick(0);
  }

  stop(): void {
    this.timers.clear();
    this.playing = false;
    this.onState(this.idx, this.steps.length, false);
  }
}
