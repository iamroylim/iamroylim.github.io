import { getCollection, type CollectionEntry } from 'astro:content';
import type { CoverTheme } from '../components/CoverArt.astro';
import { SERIES_MAP, type SeriesConfig } from '../config/site';

export type BlogPost = CollectionEntry<'blog'>;

export async function getPublishedPosts(): Promise<BlogPost[]> {
  const posts = await getCollection('blog', ({ data }) => !data.draft);
  return posts.sort((a, b) => b.data.pubDate.valueOf() - a.data.pubDate.valueOf());
}

const SHANGHAI_PARTS = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

function shanghaiDateParts(date: Date): { year: string; month: string; day: string } {
  const parts = SHANGHAI_PARTS.formatToParts(date);
  const year = parts.find((p) => p.type === 'year')?.value ?? '1970';
  const month = parts.find((p) => p.type === 'month')?.value ?? '01';
  const day = parts.find((p) => p.type === 'day')?.value ?? '01';
  return { year, month, day };
}

export function formatIsoDate(date: Date): string {
  const { year, month, day } = shanghaiDateParts(date);
  return `${year}-${month}-${day}`;
}

export function formatZhDate(date: Date): string {
  const { year, month, day } = shanghaiDateParts(date);
  return `${year}年${Number(month)}月${Number(day)}日`;
}

export function formatOrder(order: number): string {
  return String(order).padStart(2, '0');
}

export function estimateReadingMinutes(markdownBody: string | undefined): number {
  if (!markdownBody) return 1;
  const text = markdownBody
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`[^`]*`/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[#>*_~\-|]/g, ' ');

  const cjkChars = (text.match(/[\u4e00-\u9fff\u3400-\u4dbf]/g) ?? []).length;
  const latinWords = (
    text.replace(/[\u4e00-\u9fff\u3400-\u4dbf]/g, ' ').match(/[A-Za-z0-9_]+/g) ?? []
  ).length;

  const minutes = cjkChars / 350 + latinWords / 220;
  return Math.max(1, Math.round(minutes));
}

export function getCategories(posts: BlogPost[]): string[] {
  const seen = new Set<string>();
  const categories: string[] = [];
  for (const post of posts) {
    if (!seen.has(post.data.category)) {
      seen.add(post.data.category);
      categories.push(post.data.category);
    }
  }
  return categories;
}

export function getSeriesPosts(seriesId: string, posts: BlogPost[]): BlogPost[] {
  return posts
    .filter((post) => post.data.series === seriesId)
    .sort((a, b) => (a.data.seriesOrder ?? 999) - (b.data.seriesOrder ?? 999));
}

export function getSeriesUrl(seriesId: string): string {
  return `/series/${seriesId}/`;
}

export function getSeriesBadge(post: BlogPost): string | undefined {
  if (post.data.seriesOrder === undefined) return undefined;
  const order = formatOrder(post.data.seriesOrder);
  const cfg = post.data.series ? SERIES_MAP[post.data.series] : undefined;
  return `${cfg?.badgeLabel ?? '专栏'} ${order}`;
}

export interface SeriesContext {
  config: SeriesConfig;
  posts: BlogPost[];
  index: number;
  prev?: BlogPost;
  next?: BlogPost;
}

export function getSeriesContext(post: BlogPost, allPosts: BlogPost[]): SeriesContext | undefined {
  const seriesId = post.data.series;
  if (!seriesId || !SERIES_MAP[seriesId]) return undefined;
  const items = getSeriesPosts(seriesId, allPosts);
  const index = items.findIndex((item) => item.id === post.id);
  if (index === -1) return undefined;
  return {
    config: SERIES_MAP[seriesId],
    posts: items,
    index,
    prev: index > 0 ? items[index - 1] : undefined,
    next: index < items.length - 1 ? items[index + 1] : undefined,
  };
}

const FALLBACK_THEMES: CoverTheme[] = [
  'agent',
  'context',
  'growth',
  'seo',
  'system',
  'notes',
  'stream',
  'git-session',
  'multimodal',
  'gateway',
  'memory',
  'orchestration',
  'sse-wire',
  'stream-ui',
  'api-compat',
  'bpe-cache',
  'constrained-json',
  'hybrid-search',
  'mcp-cli',
  'protocol-layers',
  'cdp-axtree',
  'pty-sandbox',
  'webhook-im',
  'ai-gateway-ops',
];

export function resolveCoverTheme(post: BlogPost): CoverTheme {
  if (post.data.coverTheme) return post.data.coverTheme;
  let hash = 0;
  for (let i = 0; i < post.id.length; i += 1) {
    hash = (hash * 31 + post.id.charCodeAt(i)) >>> 0;
  }
  return FALLBACK_THEMES[hash % FALLBACK_THEMES.length];
}
