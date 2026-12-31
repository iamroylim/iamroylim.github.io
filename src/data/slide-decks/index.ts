import type { ChapterGuideMeta, SeriesGuide, SlideDeck } from './types';
import {
  industrialAgentChapterMeta,
  industrialAgentChapters,
  industrialAgentOverview,
} from './industrial-agent';
import { industrialAgentGuide } from './guides/industrial-agent';
import { agentEcosystemGuide, agentEcosystemOverview } from './agent-ecosystem/overview';
import { ecoVol1To2ChapterMeta, ecoVol1To2Decks } from './agent-ecosystem/vol1-vol2';
import { ecoVol3To4ChapterMeta, ecoVol3To4Decks } from './agent-ecosystem/vol3-vol4';
import { agentEvalGuide, agentEvalOverview } from './agent-eval/overview';
import { evalCh01To04ChapterMeta, evalCh01To04Decks } from './agent-eval/ch01-ch04';
import { evalCh05To07ChapterMeta, evalCh05To07Decks } from './agent-eval/ch05-ch07';
import { standaloneDecks } from './standalone/decks';

const SERIES_GUIDES: Record<string, SeriesGuide> = {
  'industrial-agent': industrialAgentGuide,
  ...(agentEcosystemGuide ? { 'agent-ecosystem': agentEcosystemGuide } : {}),
  ...(agentEvalGuide ? { 'agent-eval': agentEvalGuide } : {}),
};

const SERIES_DECKS: Record<string, SlideDeck> = {
  'industrial-agent': industrialAgentOverview,
  ...(agentEcosystemOverview ? { 'agent-ecosystem': agentEcosystemOverview } : {}),
  ...(agentEvalOverview ? { 'agent-eval': agentEvalOverview } : {}),
};

const POST_DECKS: Record<string, SlideDeck> = {
  ...industrialAgentChapters,
  ...ecoVol1To2Decks,
  ...ecoVol3To4Decks,
  ...evalCh01To04Decks,
  ...evalCh05To07Decks,
  ...standaloneDecks,
};

const CHAPTER_META: Record<string, ChapterGuideMeta> = {
  ...industrialAgentChapterMeta,
  ...ecoVol1To2ChapterMeta,
  ...ecoVol3To4ChapterMeta,
  ...evalCh01To04ChapterMeta,
  ...evalCh05To07ChapterMeta,
};

export const getSeriesGuide = (seriesId: string): SeriesGuide | undefined => SERIES_GUIDES[seriesId];
export const getSeriesDeck = (seriesId: string): SlideDeck | undefined => SERIES_DECKS[seriesId];
export const getPostDeck = (postId: string): SlideDeck | undefined => POST_DECKS[postId];
export const hasPostDeck = (postId: string): boolean => postId in POST_DECKS;
export const getChapterMeta = (postId: string): ChapterGuideMeta | undefined => CHAPTER_META[postId];
