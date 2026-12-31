#!/usr/bin/env node
// Dual-track verifier for all SlideDecks & SeriesGuides:
// 1. `sourceKind === 'repo'` (default, fail-closed): strict raw-line verbatim check
//    against `git show <TINY_AGENT_COMMIT>:<file>` in ../tiny-agent.
// 2. `sourceKind === 'protocol' | 'example'`: structural & content integrity check
//    (unique deck IDs, valid blog slugs, non-empty slides/lines/states, balanced backticks).
// Pass `--strict-coverage` to require every published blog post and series overview to have a deck.
import { execFileSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { TINY_AGENT_COMMIT } from '../src/data/slide-decks/types.ts';
import { industrialAgentOverview, industrialAgentChapterMeta } from '../src/data/slide-decks/chapters/overview.ts';
import { prefaceDecks } from '../src/data/slide-decks/chapters/preface.ts';
import { ch01ToCh03Decks } from '../src/data/slide-decks/chapters/ch01-ch03.ts';
import { ch04ToCh06Decks } from '../src/data/slide-decks/chapters/ch04-ch06.ts';
import { ch07ToCh09Decks } from '../src/data/slide-decks/chapters/ch07-ch09.ts';
import { industrialAgentGuide } from '../src/data/slide-decks/guides/industrial-agent.ts';
import { agentEcosystemGuide, agentEcosystemOverview } from '../src/data/slide-decks/agent-ecosystem/overview.ts';
import { ecoVol1To2ChapterMeta, ecoVol1To2Decks } from '../src/data/slide-decks/agent-ecosystem/vol1-vol2.ts';
import { ecoVol3To4ChapterMeta, ecoVol3To4Decks } from '../src/data/slide-decks/agent-ecosystem/vol3-vol4.ts';
import { agentEvalGuide, agentEvalOverview } from '../src/data/slide-decks/agent-eval/overview.ts';
import { evalCh01To04ChapterMeta, evalCh01To04Decks } from '../src/data/slide-decks/agent-eval/ch01-ch04.ts';
import { evalCh05To07ChapterMeta, evalCh05To07Decks } from '../src/data/slide-decks/agent-eval/ch05-ch07.ts';
import { standaloneDecks } from '../src/data/slide-decks/standalone/decks.ts';

const strictCoverage = process.argv.includes('--strict-coverage');
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const tinyAgentDir = resolve(root, '../tiny-agent');
const blogDir = resolve(root, 'src/content/blog');

const validSlugs = new Set(
  readdirSync(blogDir)
    .filter((f) => /\.(md|mdx)$/.test(f))
    .map((f) => f.replace(/\.(md|mdx)$/, '')),
);

const fileCache = new Map();
function getFileLines(relPath) {
  if (!fileCache.has(relPath)) {
    const raw = execFileSync('git', ['show', `${TINY_AGENT_COMMIT}:${relPath}`], {
      cwd: tinyAgentDir,
      encoding: 'utf8',
    });
    fileCache.set(relPath, raw.split(/\r?\n/));
  }
  return fileCache.get(relPath);
}

const postDeckEntries = [
  ...Object.entries(prefaceDecks),
  ...Object.entries(ch01ToCh03Decks),
  ...Object.entries(ch04ToCh06Decks),
  ...Object.entries(ch07ToCh09Decks),
  ...Object.entries(ecoVol1To2Decks),
  ...Object.entries(ecoVol3To4Decks),
  ...Object.entries(evalCh01To04Decks),
  ...Object.entries(evalCh05To07Decks),
  ...Object.entries(standaloneDecks),
];

const seriesDecks = [
  ['industrial-agent', industrialAgentOverview],
  ...(agentEcosystemOverview ? [['agent-ecosystem', agentEcosystemOverview]] : []),
  ...(agentEvalOverview ? [['agent-eval', agentEvalOverview]] : []),
];

const guides = [
  ['industrial-agent', industrialAgentGuide],
  ...(agentEcosystemGuide ? [['agent-ecosystem', agentEcosystemGuide]] : []),
  ...(agentEvalGuide ? [['agent-eval', agentEvalGuide]] : []),
];

const chapterMetas = [
  ...Object.entries(industrialAgentChapterMeta),
  ...Object.entries(ecoVol1To2ChapterMeta),
  ...Object.entries(ecoVol3To4ChapterMeta),
  ...Object.entries(evalCh01To04ChapterMeta),
  ...Object.entries(evalCh05To07ChapterMeta),
];

let repoSlides = 0;
let repoLines = 0;
let otherDecks = 0;
let otherSlides = 0;
const errors = [];
const seenDeckIds = new Set();

function checkBalancedBackticks(label, text) {
  if (!text) return;
  const count = (text.match(/`/g) ?? []).length;
  if (count % 2 !== 0) errors.push(`${label}: unbalanced backticks in ${JSON.stringify(text.slice(0, 80))}`);
}

function validateDeck(deck, ownerSlug) {
  if (!deck || typeof deck !== 'object') {
    errors.push(`${ownerSlug}: invalid deck object`);
    return;
  }
  if (!deck.id?.trim()) errors.push(`${ownerSlug}: missing deck.id`);
  else if (seenDeckIds.has(deck.id)) errors.push(`duplicate deck.id "${deck.id}"`);
  else seenDeckIds.add(deck.id);

  if (!Array.isArray(deck.slides) || deck.slides.length < 2) {
    errors.push(`${deck.id}: expected at least 2 slides`);
    return;
  }

  checkBalancedBackticks(`${deck.id}.title`, deck.title);
  checkBalancedBackticks(`${deck.id}.subtitle`, deck.subtitle);
  checkBalancedBackticks(`${deck.id}.modeNote`, deck.modeNote);

  const kind = deck.sourceKind ?? 'repo';
  if (kind !== 'repo' && kind !== 'protocol' && kind !== 'example') {
    errors.push(`${deck.id}: invalid sourceKind "${kind}"`);
    return;
  }

  if (kind !== 'repo') otherDecks++;

  for (let si = 0; si < deck.slides.length; si++) {
    const slide = deck.slides[si];
    const loc = `${deck.id}[${si}]`;
    if (!slide.tab?.trim()) errors.push(`${loc}: empty tab`);
    if (!slide.title?.trim()) errors.push(`${loc}: empty title`);
    if (!slide.file?.trim()) errors.push(`${loc}: empty file`);
    if (!slide.explain?.trim()) errors.push(`${loc}: empty explain`);
    checkBalancedBackticks(`${loc}.title`, slide.title);
    checkBalancedBackticks(`${loc}.explain`, slide.explain);
    checkBalancedBackticks(`${loc}.ifRemoved`, slide.ifRemoved);
    checkBalancedBackticks(`${loc}.nextCall`, slide.nextCall);

    if (!Array.isArray(slide.lines) || slide.lines.length === 0) {
      errors.push(`${loc}: empty lines`);
    }
    if (!Array.isArray(slide.states) || slide.states.length === 0) {
      errors.push(`${loc}: empty states`);
    } else {
      for (const group of slide.states) {
        if (!group.layer?.trim() || !Array.isArray(group.entries) || group.entries.length === 0) {
          errors.push(`${loc}: state group "${group.layer}" missing entries`);
        }
      }
    }

    if (kind === 'repo') {
      repoSlides++;
      if (!slide.lineRange) {
        errors.push(`${loc}: repo deck slide missing lineRange (if non-tiny-agent, set sourceKind: 'protocol' | 'example')`);
        continue;
      }
      const srcLines = getFileLines(slide.file);
      const [start, end] = slide.lineRange;
      if (start < 1 || end > srcLines.length || start > end) {
        errors.push(`${loc} ${slide.file}: lineRange [${start},${end}] out of bounds (file has ${srcLines.length} lines)`);
      }
      let prevNum = null;
      for (const line of slide.lines) {
        if (line.num === null) {
          prevNum = null;
          continue;
        }
        repoLines++;
        if (line.num < 1 || line.num > srcLines.length) {
          errors.push(`${loc} ${slide.file}:L${line.num} out of bounds (${srcLines.length})`);
          continue;
        }
        if (line.num < start || line.num > end) {
          errors.push(`${loc} ${slide.file}:L${line.num} outside lineRange [${start},${end}]`);
        }
        if (prevNum !== null && line.num !== prevNum + 1) {
          errors.push(`${loc} ${slide.file}: silent jump L${prevNum} -> L${line.num} (add { num: null, dim: true } omission note)`);
        }
        const actual = srcLines[line.num - 1];
        const shown = line.text;
        if (actual !== shown) {
          errors.push(
            `${loc} ${slide.file}:L${line.num} mismatch:\n  shown : ${JSON.stringify(shown)}\n  actual: ${JSON.stringify(actual)}`,
          );
        }
        prevNum = line.num;
      }
    } else {
      otherSlides++;
      if (slide.lineRange) {
        const [start, end] = slide.lineRange;
        if (start < 1 || end < start) errors.push(`${loc}: invalid lineRange [${start},${end}]`);
      }
      if (slide.sourceUrl && !/^https?:\/\//.test(slide.sourceUrl)) {
        errors.push(`${loc}: invalid sourceUrl "${slide.sourceUrl}"`);
      }
    }
  }
}

for (const [seriesId, deck] of seriesDecks) {
  validateDeck(deck, `series:${seriesId}`);
}

const coveredPostSlugs = new Set();
for (const [slug, deck] of postDeckEntries) {
  if (!validSlugs.has(slug)) errors.push(`post deck key "${slug}" does not match any file in src/content/blog/`);
  if (coveredPostSlugs.has(slug)) errors.push(`duplicate post deck registration for slug "${slug}"`);
  coveredPostSlugs.add(slug);
  validateDeck(deck, `post:${slug}`);
}

for (const [slug, meta] of chapterMetas) {
  if (!validSlugs.has(slug)) errors.push(`chapterMeta key "${slug}" does not match any file in src/content/blog/`);
  if (!meta.question?.trim()) errors.push(`chapterMeta[${slug}]: empty question`);
}

for (const [seriesId, guide] of guides) {
  if (!guide.primer?.items?.length) errors.push(`guide[${seriesId}]: missing primer items`);
  for (const item of guide.primer?.items ?? []) {
    checkBalancedBackticks(`guide[${seriesId}].primer.title`, item.title);
    checkBalancedBackticks(`guide[${seriesId}].primer.desc`, item.desc);
  }
  if (guide.lab) {
    checkBalancedBackticks(`guide[${seriesId}].lab.desc`, guide.lab.desc);
    for (const check of guide.lab.checks ?? []) {
      checkBalancedBackticks(`guide[${seriesId}].lab.check`, check);
    }
  }
  for (const node of guide.macroStrip?.nodes ?? []) {
    const m = node.href.match(/^\/posts\/([^/]+)\/$/);
    if (!m) {
      errors.push(`guide[${seriesId}].macroStrip node "${node.title}" has invalid href "${node.href}" (expected /posts/<slug>/)`);
    } else if (!validSlugs.has(m[1])) {
      errors.push(`guide[${seriesId}].macroStrip node "${node.title}" points to missing slug "${m[1]}"`);
    }
  }
}

if (strictCoverage) {
  for (const slug of validSlugs) {
    if (!coveredPostSlugs.has(slug)) errors.push(`strict-coverage: missing SlideDeck for post "${slug}"`);
  }
  for (const requiredSeries of ['industrial-agent', 'agent-ecosystem', 'agent-eval']) {
    if (!seriesDecks.some(([id]) => id === requiredSeries)) {
      errors.push(`strict-coverage: missing overview SlideDeck for series "${requiredSeries}"`);
    }
    if (!guides.some(([id]) => id === requiredSeries)) {
      errors.push(`strict-coverage: missing SeriesGuide for series "${requiredSeries}"`);
    }
  }
}

if (errors.length) {
  console.error(`FAIL: ${errors.length} verification errors:`);
  for (const err of errors) console.error(' - ' + err);
  process.exit(1);
}
console.log(
  `OK: ${repoSlides} repo slides (${repoLines} verbatim lines vs tiny-agent@${TINY_AGENT_COMMIT.slice(0, 7)}) + ${otherDecks} non-repo decks (${otherSlides} slides) verified.`,
);
