export const TINY_AGENT_COMMIT = 'cfd04bc0cc1f4be0e529c23249027e76d45e0421';
export const TINY_AGENT_REPO = 'https://github.com/iamroylim/tiny-agent';

export type LayerKind = 'memory' | 'persisted' | 'signal' | 'http';
export type DiffTone = 'update' | 'clear' | 'danger';
export type DeckSourceKind = 'repo' | 'protocol' | 'example';
export type TagTone = 'mem' | 'warn' | 'disk' | 'info';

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
  /** Exact 1-based line number in tiny-agent at TINY_AGENT_COMMIT; null for omission/example lines. */
  num: number | null;
  /** Verbatim source line from TINY_AGENT_COMMIT (when sourceKind === 'repo' && num !== null), or protocol/example line. */
  text: string;
  highlight?: boolean;
  dim?: boolean;
  /** Optional short action badge beside a highlighted line (e.g. "仅内存" / "写库" / "拦截"). */
  tag?: string;
  /** Optional explicit badge color tone; falls back to keyword matcher when omitted. */
  tagTone?: TagTone;
  /** Optional plain-Chinese micro-note rendered after the code without modifying it. */
  gloss?: string;
}

export interface TraceSlide {
  /** Short tab label shown in the top macro step strip (2–6 chars). */
  tab: string;
  /** One-line title naming the exact function, protocol frame, or state transition. */
  title: string;
  /** Source file relative to tiny-agent repo root, or protocol/snippet label (e.g. "HTTP / SSE Wire"). */
  file: string;
  /** Line range for display and GitHub link (required when sourceKind === 'repo', optional otherwise). */
  lineRange?: [number, number];
  /** Real verbatim lines (repo) or protocol/minimal runnable snippet lines (protocol/example). */
  lines: CodeLine[];
  /** Explicit disclosure if non-core branches were omitted for focus. */
  omitNote?: string;
  /** State snapshot/diff split by memory, persisted storage, signal, or HTTP layer. */
  states: StateGroup[];
  /** Plain-spoken explanation of what this step does (zero analogies). */
  explain: string;
  /** Counterfactual: what concrete bug happens if the highlighted line(s) are deleted or changed. */
  ifRemoved?: string;
  /** Where control flows next (file:line or phase). */
  nextCall?: string;
  /** Optional external reference link (e.g. official spec or companion repo) for protocol/example slides. */
  sourceUrl?: string;
  /** Optional link text override (defaults to "参考规范 ↗" for non-repo external links). */
  sourceLabel?: string;
}

export interface SlideDeck {
  id: string;
  label: string;
  title: string;
  subtitle?: string;
  /** Context note shown above the step strip (e.g. offline decider, fixture assumptions). */
  modeNote?: string;
  /** Defaults to 'repo' (strictly verified against tiny-agent@TINY_AGENT_COMMIT). Non-repo decks MUST set 'protocol' or 'example'. */
  sourceKind?: DeckSourceKind;
  /** Optional badge rendered beside the eyebrow label (e.g. "协议报文与示例" / "教学示例"). */
  sourceBadge?: string;
  slides: TraceSlide[];
}

export interface SeriesPrimerItem {
  /** Supports inline `code` and **bold** via shared inline markup renderer. */
  title: string;
  desc: string;
}

export interface SeriesMacroNode {
  step: string;
  title: string;
  tag: string;
  desc: string;
  href: string;
}

export interface SeriesLabGuide {
  anchorLabel: string;
  kicker: string;
  title: string;
  desc: string;
  code: string;
  checkKicker: string;
  checks: string[];
}

export interface SeriesGuide {
  primer: {
    ariaLabel: string;
    kicker: string;
    items: SeriesPrimerItem[];
  };
  macroStrip: {
    ariaLabel: string;
    kicker: string;
    note?: string;
    nodes: SeriesMacroNode[];
  };
  deckAriaLabel?: string;
  diagramFoldSummary?: string;
  chapterChipsLabel?: string;
  chapterDeckBadge?: string;
  lab?: SeriesLabGuide;
}

export interface ChapterGuideMeta {
  question: string;
  /** Compatible with industrial-agent chapters listing source files. */
  files?: string[];
  /** Optional generalized concept/protocol chips (rendered via meta.chips ?? meta.files). */
  chips?: string[];
  chipsLabel?: string;
  cardTitle?: string;
  /** Ultra-concise 1-line label for the floating right-side series switcher rail. */
  railTitle?: string;
}

export function githubBlobUrl(file: string, range: [number, number]): string {
  const [start, end] = range;
  const anchor = start === end ? `L${start}` : `L${start}-L${end}`;
  return `${TINY_AGENT_REPO}/blob/${TINY_AGENT_COMMIT}/${file}#${anchor}`;
}
