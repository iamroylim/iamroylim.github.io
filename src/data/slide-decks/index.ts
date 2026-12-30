import type { SlideDeck } from './types';
import {
  industrialAgentChapterMeta,
  industrialAgentChapters,
  industrialAgentOverview,
  type ChapterGuideMeta,
} from './industrial-agent';

const SERIES_DECKS: Record<string, SlideDeck> = {
  'industrial-agent': industrialAgentOverview,
};

const POST_DECKS: Record<string, SlideDeck> = {
  ...industrialAgentChapters,
};

const CHAPTER_META: Record<string, ChapterGuideMeta> = {
  ...industrialAgentChapterMeta,
};

export const getSeriesDeck = (seriesId: string): SlideDeck | undefined => SERIES_DECKS[seriesId];
export const getPostDeck = (postId: string): SlideDeck | undefined => POST_DECKS[postId];
export const hasPostDeck = (postId: string): boolean => postId in POST_DECKS;
export const getChapterMeta = (postId: string): ChapterGuideMeta | undefined => CHAPTER_META[postId];
