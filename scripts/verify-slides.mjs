#!/usr/bin/env node
// Verifies every TraceSlide in src/data/slide-decks/chapters/*.ts
// against `git show <TINY_AGENT_COMMIT>:<file>` in ../tiny-agent.
import { execFileSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { TINY_AGENT_COMMIT } from '../src/data/slide-decks/types.ts';
import { industrialAgentOverview } from '../src/data/slide-decks/chapters/overview.ts';
import { ch01ToCh03Decks } from '../src/data/slide-decks/chapters/ch01-ch03.ts';
import { ch04ToCh06Decks } from '../src/data/slide-decks/chapters/ch04-ch06.ts';
import { ch07ToCh09Decks } from '../src/data/slide-decks/chapters/ch07-ch09.ts';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const tinyAgentDir = resolve(root, '../tiny-agent');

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

const decks = [
  industrialAgentOverview,
  ...Object.values(ch01ToCh03Decks),
  ...Object.values(ch04ToCh06Decks),
  ...Object.values(ch07ToCh09Decks),
];
let totalSlides = 0;
let totalLines = 0;
const errors = [];

for (const deck of decks) {
  for (let si = 0; si < deck.slides.length; si++) {
    const slide = deck.slides[si];
    totalSlides++;
    const srcLines = getFileLines(slide.file);
    const [start, end] = slide.lineRange;
    if (start < 1 || end > srcLines.length || start > end) {
      errors.push(`${deck.id}[${si}] ${slide.file}: lineRange [${start},${end}] out of bounds (file has ${srcLines.length} lines)`);
    }
    let prevNum = null;
    for (const line of slide.lines) {
      if (line.num === null) {
        prevNum = null;
        continue;
      }
      totalLines++;
      if (line.num < 1 || line.num > srcLines.length) {
        errors.push(`${deck.id}[${si}] ${slide.file}:L${line.num} out of bounds (${srcLines.length})`);
        continue;
      }
      if (line.num < start || line.num > end) {
        errors.push(`${deck.id}[${si}] ${slide.file}:L${line.num} outside lineRange [${start},${end}]`);
      }
      if (prevNum !== null && line.num !== prevNum + 1) {
        errors.push(`${deck.id}[${si}] ${slide.file}: silent jump L${prevNum} -> L${line.num} (add { num: null, dim: true } omission note)`);
      }
      const actual = srcLines[line.num - 1];
      const shown = line.text;
      if (actual !== shown) {
        errors.push(
          `${deck.id}[${si}] ${slide.file}:L${line.num} mismatch:\n  shown : ${JSON.stringify(shown)}\n  actual: ${JSON.stringify(actual)}`,
        );
      }
      prevNum = line.num;
    }
  }
}

if (errors.length) {
  console.error(`FAIL: ${errors.length} source mismatches across ${totalSlides} slides (${totalLines} lines checked):`);
  for (const err of errors) console.error(' - ' + err);
  process.exit(1);
}
console.log(`OK: ${totalSlides} slides, ${totalLines} real source lines verified verbatim against tiny-agent@${TINY_AGENT_COMMIT.slice(0, 7)}.`);
