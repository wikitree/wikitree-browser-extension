/*
Two versions of a text as rows, for showing them next to each other: every line is beside the one it became, even when
lines have been put in between.
*/
import * as JsDiff from "diff";

const ALIKE = 0.4; // how much of two lines has to be the same for them to be versions of one line
const MOST = 250000; // pairs of lines to compare; beyond that, lines are paired in order

const linesOf = (text) => text.replace(/\n$/, "").split("\n");

function countWords(line) {
  const counts = new Map();
  for (const word of line.match(/[\p{L}\p{N}]+/gu) || []) counts.set(word, (counts.get(word) || 0) + 1);
  return counts;
}

/** How alike two lines are, from 0 to 1. */
function likeness(a, b) {
  let shared = 0;
  let total = 0;
  for (const [word, count] of a) {
    shared += Math.min(count, b.get(word) || 0);
    total += count;
  }
  for (const count of b.values()) total += count;
  return total ? (2 * shared) / total : 0;
}

/** Pairs up the lines of a changed part, in order, so that the pairs are as alike as can be. */
function pairLines(before, after) {
  if (before.length * after.length > MOST) {
    return Array.from({ length: Math.max(before.length, after.length) }, (_, i) => [before[i] ?? null, after[i] ?? null]);
  }
  const left = before.map(countWords);
  const right = after.map(countWords);
  const score = (i, j) => {
    if (before[i] === after[j]) return before[i].trim() ? 1 : 0.1;
    const alike = likeness(left[i], right[j]);
    return alike >= ALIKE ? alike : 0;
  };
  // best[i][j]: the most that can be had from the lines from i and j on
  const best = Array.from({ length: before.length + 1 }, () => new Array(after.length + 1).fill(0));
  for (let i = before.length - 1; i >= 0; i--) {
    for (let j = after.length - 1; j >= 0; j--) {
      const paired = score(i, j);
      best[i][j] = Math.max(best[i + 1][j], best[i][j + 1], paired ? paired + best[i + 1][j + 1] : 0);
    }
  }
  const rows = [];
  let i = 0;
  let j = 0;
  while (i < before.length || j < after.length) {
    if (i === before.length) rows.push([null, after[j++]]);
    else if (j === after.length) rows.push([before[i++], null]);
    else {
      const paired = score(i, j);
      if (paired && best[i][j] === paired + best[i + 1][j + 1]) rows.push([before[i++], after[j++]]);
      else if (best[i][j] === best[i + 1][j]) rows.push([before[i++], null]);
      else rows.push([null, after[j++]]);
    }
  }
  return rows;
}

/** [before, after] for each line, with null where one side has no such line. */
export function pairTexts(before, after) {
  const rows = [];
  let left = [];
  let right = [];
  const flush = () => {
    if (left.length || right.length) rows.push(...pairLines(left, right));
    left = [];
    right = [];
  };
  JsDiff.diffLines(before, after).forEach((part) => {
    const lines = linesOf(part.value);
    if (part.removed) left.push(...lines);
    else if (part.added) right.push(...lines);
    else if ((left.length || right.length) && lines.every((line) => !line.trim())) {
      // An empty line between two changes says nothing about which lines belong together
      left.push(...lines);
      right.push(...lines);
    } else {
      flush();
      lines.forEach((line) => rows.push([line, line]));
    }
  });
  flush();
  return rows;
}
