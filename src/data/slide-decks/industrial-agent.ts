import type { SlideDeck } from './types';
import { industrialAgentChapterMeta, industrialAgentOverview, type ChapterGuideMeta } from './chapters/overview';
import { prefaceDecks } from './chapters/preface';
import { ch01ToCh03Decks } from './chapters/ch01-ch03';
import { ch04ToCh06Decks } from './chapters/ch04-ch06';
import { ch07ToCh09Decks } from './chapters/ch07-ch09';

export type { ChapterGuideMeta };
export { industrialAgentChapterMeta, industrialAgentOverview };

export const industrialAgentChapters: Record<string, SlideDeck> = {
  ...prefaceDecks,
  ...ch01ToCh03Decks,
  ...ch04ToCh06Decks,
  ...ch07ToCh09Decks,
};
