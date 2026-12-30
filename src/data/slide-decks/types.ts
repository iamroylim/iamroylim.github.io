export const TINY_AGENT_COMMIT = 'cfd04bc0cc1f4be0e529c23249027e76d45e0421';
export const TINY_AGENT_REPO = 'https://github.com/iamroylim/tiny-agent';

export type LayerKind = 'memory' | 'persisted' | 'signal' | 'http';
export type DiffTone = 'update' | 'clear' | 'danger';

export interface StateEntry {
  key: string;
  value: string;
  /** Previous value shown as `from → value` when this step mutates the field. */
  from?: string;
  changed?: boolean;
  /** Semantic color for target value: update (green), clear (amber), danger (rose). */
  tone?: DiffTone;
  /** Optional inline note (e.g. "不变" or "本步新增"). */
  note?: string;
}

export interface StateGroup {
  layer: string;
  kind: LayerKind;
  /** Short badge override; defaults to standard durability label for `kind`. */
  badge?: string;
  entries: StateEntry[];
}

export interface CodeLine {
  /** Exact 1-based line number in tiny-agent at TINY_AGENT_COMMIT; null for an omission comment line. */
  num: number | null;
  /** Verbatim source line from TINY_AGENT_COMMIT (when num !== null). */
  text: string;
  highlight?: boolean;
  dim?: boolean;
  /** Optional short action badge beside a highlighted line (e.g. "仅内存" / "写库" / "领任务"). */
  tag?: string;
  /** Optional plain-Chinese micro-note rendered after the verbatim code without modifying it. */
  gloss?: string;
}

export interface TraceSlide {
  /** Short tab label shown in the top macro step strip (2–6 chars). */
  tab: string;
  /** One-line title naming the exact function or state transition. */
  title: string;
  /** Source file relative to tiny-agent repo root, e.g. "src/core/runtime.ts". */
  file: string;
  /** Line range for display and GitHub link, e.g. [114, 124]. */
  lineRange: [number, number];
  /** Real verbatim lines from tiny-agent (with optional omission comments, never renamed symbols). */
  lines: CodeLine[];
  /** Explicit disclosure if non-core branches were omitted for focus. */
  omitNote?: string;
  /** State snapshot/diff split by memory vs persisted storage. */
  states: StateGroup[];
  /** Plain-spoken explanation of what this step does (zero analogies). */
  explain: string;
  /** Counterfactual: what concrete bug happens if the highlighted line(s) are deleted. */
  ifRemoved?: string;
  /** Where control flows next (file:line or phase). */
  nextCall?: string;
}

export interface SlideDeck {
  id: string;
  label: string;
  title: string;
  subtitle?: string;
  /** Context note shown above the step strip (e.g. offline decider & step offset). */
  modeNote?: string;
  slides: TraceSlide[];
}

export function githubBlobUrl(file: string, range: [number, number]): string {
  const [start, end] = range;
  const anchor = start === end ? `L${start}` : `L${start}-L${end}`;
  return `${TINY_AGENT_REPO}/blob/${TINY_AGENT_COMMIT}/${file}#${anchor}`;
}
