/*
Changes that need to know the biography's layout: where a category or project box goes, and what else changes with a
source. Each takes the editor's state and returns a transaction, or null when there's nothing it can do.
*/
import { isBiographyHeading, isSourcesHeading } from "../../core/biographyHeadings";
import { TextSelection } from "prosemirror-state";
import { messageAt } from "./autoBioText";
import { readFragment, useApostrophes, writeWikitext } from "./converter";
import { formatParams } from "./corrections";
import { schema } from "./schema";
import { collectSources, suggestName } from "./sources";
import { readRef, writeRef } from "./wikitextScan";

const { nodes, marks } = schema;

/** The document's outermost blocks, as {node, pos, end}. */
function topBlocks(doc) {
  const blocks = [];
  doc.forEach((node, pos) => blocks.push({ node, pos, end: pos + node.nodeSize }));
  return blocks;
}

const isEmptyLine = (node) => node.type === nodes.paragraph && !node.childCount;
const isHeading = (test) => (block) => block.node.type === nodes.heading && test(block.node.textContent);
const findBiography = (blocks) => blocks.find(isHeading(isBiographyHeading));
const findSources = (blocks) => blocks.find(isHeading(isSourcesHeading));

/** Where the text begins: after the categories, boxes and notes at the top. */
function startOfText(blocks) {
  const first = blocks.find(({ node }) => node.type !== nodes.wiki_block || node.attrs.kind === "references");
  return first ? first.pos : blocks[blocks.length - 1].end;
}

/** The end, before the empty line there always is to write on. */
function endOfText(blocks) {
  let last = blocks.length;
  while (last > 0 && isEmptyLine(blocks[last - 1].node)) last--;
  return last ? blocks[last - 1].end : 0;
}

export function addCategory(state, raw) {
  const blocks = topBlocks(state.doc);
  const biography = findBiography(blocks);
  const last = blocks.filter(({ node, pos }) => node.attrs.kind === "category" && (!biography || pos < biography.pos)).pop();
  return state.tr.insert(last ? last.end : 0, nodes.wiki_block.create({ kind: "category", raw }));
}

/** A project box goes above the Biography heading, below the categories. */
export function addProjectBox(state, raw) {
  const blocks = topBlocks(state.doc);
  const at = findBiography(blocks)?.pos ?? startOfText(blocks);
  return state.tr.insert(at, nodes.wiki_block.create({ kind: "template", raw }));
}

/** A sticker goes after the block with the cursor, or under the Biography heading when that's somewhere stickers can't go. */
export function addSticker(state, raw) {
  const blocks = topBlocks(state.doc);
  const biography = findBiography(blocks);
  const sources = findSources(blocks);
  const cursor = state.selection.to;
  const current = blocks.find(({ pos, end }) => cursor >= pos && cursor <= end) || blocks[blocks.length - 1];
  const isAllowed = (!biography || current.pos >= biography.pos) && (!sources || current.pos < sources.pos);
  const place = isAllowed || !biography ? current : biography;
  const sticker = nodes.wiki_block.create({ kind: "template", raw });
  if (isEmptyLine(place.node)) return state.tr.replaceWith(place.pos, place.end, sticker);
  return state.tr.insert(place.end, sticker);
}

export function addSourceList(state) {
  const blocks = topBlocks(state.doc);
  const heading = findSources(blocks);
  const list = nodes.wiki_block.create({ kind: "references", raw: "<references />" });
  if (heading) return state.tr.insert(heading.end, list);
  const title = nodes.heading.create(null, schema.text("Sources"));
  const old = blocks.find(({ node }) => node.attrs.kind === "references");
  return old ? state.tr.insert(old.pos, title) : state.tr.insert(endOfText(blocks), [title, list]);
}

/** Where the Sources section ends, before any category or box after it. The heading and list are added if need be. */
function endOfSources(tr) {
  const hasList = topBlocks(tr.doc).some(({ node }) => node.attrs.kind === "references");
  if (!findSources(topBlocks(tr.doc)) || !hasList) addSourceList({ doc: tr.doc, tr });
  const blocks = topBlocks(tr.doc);
  const start = blocks.indexOf(findSources(blocks));
  let last = start;
  for (let at = start + 1; at < blocks.length && blocks[at].node.type !== nodes.heading; at++) {
    // A category or box after the sources isn't part of the list
    if (!isEmptyLine(blocks[at].node) && !["category", "template"].includes(blocks[at].node.attrs.kind)) last = at;
  }
  return blocks[last].end;
}

/** A source without a number in the text: a bullet at the end of the Sources section. content is inline. */
export function addListedSource(state, content) {
  const { tr } = state;
  const end = endOfSources(tr);
  return tr.insert(end, nodes.list_item.create({ marker: "*" }, content));
}

const SEE_ALSO = /^see also:?$/i;

/**
 * The sources without a number, such as those under "See also:": the list items in the Sources section, each with the
 * items under it. {from, to, content}, where content is wikitext.
 */
export function listedSources(doc) {
  const blocks = topBlocks(doc);
  const heading = findSources(blocks);
  const found = [];
  if (!heading) return found;
  let last = null;
  for (const { node, pos, end } of blocks.slice(blocks.indexOf(heading) + 1)) {
    if (node.type === nodes.heading && node.attrs.level <= heading.node.attrs.level) break;
    const { marker } = node.attrs;
    if (node.type !== nodes.list_item) last = null;
    else {
      const content = writeWikitext(nodes.doc.create(null, nodes.paragraph.create(null, node.content))).trim();
      if (last && marker.length > last.marker.length && marker.startsWith(last.marker)) {
        last.to = end;
        last.content += `<br>${content}`;
      } else found.push((last = { from: pos, to: end, marker, content }));
    }
  }
  return found.filter(({ content }) => content && !/<\/?ref[\s>]/i.test(content) && !/^'*Add \[\[sources\]\] here/i.test(content));
}

/** Makes one of those a numbered source at `at`. "See also:" goes too when nothing's left under it. */
export function moveToText(state, { from, to, content }, at) {
  if (at > from && at < to) return null;
  const tr = state.tr.insert(at, nodes.wiki_inline.create({ kind: "ref", raw: writeRef("<ref></ref>", { name: "", content }) }));
  const start = tr.mapping.map(from);
  tr.delete(start, tr.mapping.map(to));
  const { nodeBefore: label, nodeAfter: next } = tr.doc.resolve(start);
  const isLast = !next || next.type === nodes.heading || isEmptyLine(next) || next.attrs.kind === "category";
  if (label && isLast && SEE_ALSO.test(label.textContent.trim())) tr.delete(start - label.nodeSize, start);
  return tr;
}

/**
 * When what was deleted had the text of a source that's used elsewhere too, the text goes to the next place that uses it.
 * before and now are the sources (see collectSources) before and after the change; state is the one after it.
 */
export function keepSources(state, before, now) {
  const { tr } = state;
  for (const { name, group, content } of before.list) {
    if (!name || !content.trim()) continue;
    const left = now.list.find((source) => source.name === name && source.group === group);
    const next = left && !left.content.trim() && left.uses.find((use) => !use.hidden);
    if (next) setRaw(tr, next.pos, writeRef(next.raw, { content }));
  }
  return tr.docChanged ? tr : null;
}

/* ---------- Sources whose last number is deleted ---------- */

const NUMBER = "\u0001";
const textWithNumbers = (doc, from, to) => doc.textBetween(from, to, "\n", (leaf) => (leaf.attrs.kind === "ref" ? NUMBER : "x"));

/** Whether all that was deleted is one or more numbers, and not the words with them. */
function isOnlyNumbers(before, after) {
  const from = before.content.findDiffStart(after.content);
  if (from === null) return false;
  let { a, b } = before.content.findDiffEnd(after.content);
  const overlap = from - Math.min(a, b);
  if (overlap > 0) [a, b] = [a + overlap, b + overlap];
  const gone = textWithNumbers(before, from, a);
  return gone.includes(NUMBER) && !gone.replaceAll(NUMBER, "").trim() && !textWithNumbers(after, from, b).includes(NUMBER);
}

/** A source's text as list items. A line under another becomes part of it, unless there's a table, which needs its lines. */
function asListItem(content) {
  let line = content.trim().replace(/^[*#:;\s]+/, "");
  if (!line.includes("{|")) line = line.replace(/\s*\n[*#:;]+\s*/g, "<br>").replace(/\s*\n\s*/g, " ");
  return readFragment(`* ${line}`);
}

/** Puts a source under "See also:", which is added if there's no list yet. */
function addUnderSeeAlso(tr, content) {
  const item = asListItem(content);
  const others = listedSources(tr.doc);
  const words = (text) => text.replace(/<br>/g, " ").replace(/\s+/g, " ").trim();
  if (others.some((other) => words(other.content) === words(content))) return;
  const blocks = topBlocks(tr.doc);
  const start = blocks.indexOf(findSources(blocks));
  let at = start < 0 ? -1 : blocks.findIndex(({ node }, index) => index > start && SEE_ALSO.test(node.textContent.trim()));
  if (at >= 0) {
    while (blocks[at + 1]?.node.type === nodes.list_item) at++;
    tr.insert(blocks[at].end, item);
  } else if (others.length) tr.insert(others[others.length - 1].to, item);
  else {
    const end = endOfSources(tr);
    tr.insert(end, item).insert(end, nodes.paragraph.create(null, schema.text("See also:")));
  }
}

/**
 * When the last number of a source is deleted, the source goes under "See also:". It doesn't when the words with it are
 * deleted too, nor in the old biography that Auto Bio leaves. before is the state before the change.
 */
export function listUnusedSources(state, before, wereThere, now) {
  const kept = new Set(now.list.map((source) => source.content.trim()));
  const end = messageAt(before.doc) ?? Infinity;
  const isGone = ({ group, content, uses }) => !group && content.trim() && !kept.has(content.trim()) && uses[0].pos < end && !uses[0].hidden;
  const gone = wereThere.list.filter(isGone);
  if (!gone.length || !isOnlyNumbers(before.doc, state.doc)) return null;
  const { tr } = state;
  gone.forEach(({ content }) => addUnderSeeAlso(tr, content));
  return tr.docChanged ? tr : null;
}

function addBiographyHeading(state) {
  const at = startOfText(topBlocks(state.doc));
  return state.tr.insert(at, nodes.heading.create(null, schema.text("Biography")));
}

/* ---------- Sources ---------- */

const setRaw = (tr, pos, raw) => tr.setNodeMarkup(pos, null, { kind: "ref", raw });

/** Whether the editor can change this source: its text isn't inside a template or other wikitext. */
export const isEditable = (source) => source.uses.every((use) => !(use.hidden && use.defines));

/** Gives a source new text or a new name, everywhere it's used. */
export function changeSource(state, source, { content, name }) {
  // Uses inside a template can't be renamed from here, so the name stays
  if (source.uses.some((use) => use.hidden) && name !== source.name) return null;
  const { tr } = state;
  const open = source.uses.filter((use) => !use.hidden);
  const main = open.find((use) => use.defines) || open[0];
  for (const use of open) {
    if (use === main) setRaw(tr, use.pos, writeRef(use.raw, { name, content }));
    else if (name !== source.name || use.defines) setRaw(tr, use.pos, writeRef(use.raw, { name, content: "" }));
  }
  return tr;
}

/** A marker that uses a source again, naming the source first if it has no name. at is where the marker goes. */
export function reuseSource(state, source, at) {
  const { list } = collectSources(state.doc);
  const name = source.name || suggestName(source.content, list);
  const tr = source.name ? state.tr : changeSource(state, source, { content: source.content, name });
  if (!tr) return null;
  const { open } = readRef(source.uses[0].raw);
  const raw = writeRef(open.replace(/\s*\/?>$/, " />"), { name, content: "" });
  return tr.insert(at, nodes.wiki_inline.create({ kind: "ref", raw }));
}

/** Takes out one marker. If it has the source's text and the source is used elsewhere, the text moves there. */
export function removeSource(state, pos) {
  const source = collectSources(state.doc).at.get(pos);
  const node = state.doc.nodeAt(pos);
  if (!node) return null;
  const { tr } = state;
  const { content } = readRef(node.attrs.raw);
  if (source && content.trim() && !source.uses.some((use) => use.pos !== pos && use.defines)) {
    const next = source.uses.find((use) => use.pos !== pos && !use.hidden);
    if (next) setRaw(tr, next.pos, writeRef(next.raw, { content }));
  }
  return tr.delete(pos, pos + node.nodeSize);
}

function combineSources(state, content) {
  const { list } = collectSources(state.doc);
  const clean = (text) => text.trim().replace(/\s+/g, " ");
  const same = list.filter((source) => clean(source.content) === clean(content));
  if (same.length < 2 || same.some((source) => source.uses.some((use) => use.hidden))) return null;
  const named = same.filter((source) => source.name);
  if (named.length > 1 || new Set(same.map((source) => source.group)).size > 1) return null;
  const name = named[0]?.name || suggestName(content, list);
  const uses = same.flatMap((source) => source.uses).sort((a, b) => a.pos - b.pos);
  const main = uses.find((use) => use.defines);
  const { tr } = state;
  uses.forEach((use) => setRaw(tr, use.pos, writeRef(use.raw, use === main ? { name } : { name, content: "" })));
  return tr;
}

/* ---------- Links and fixes ---------- */

/** Points a link somewhere else, and changes its words when text is given. */
export function changeLink(state, from, to, { target, external, text }) {
  const { tr } = state;
  let old = null;
  state.doc.nodesBetween(from, to, (node) => {
    old = old || marks.link.isInSet(node.marks);
  });
  const piped = text !== undefined && text !== null ? false : Boolean(old?.attrs.piped);
  const mark = marks.link.create({ inside: "", ...old?.attrs, target, external: Boolean(external), piped });
  let end = to;
  if (text && text !== state.doc.textBetween(from, to)) {
    const others = (state.doc.resolve(from).nodeAfter?.marks || []).filter((other) => other.type !== marks.link);
    tr.replaceWith(from, to, schema.text(text, others));
    end = from + text.length;
  }
  return tr.removeMark(from, end, marks.link).addMark(from, end, mark);
}

/** Carries out the fix an issue comes with (see checks.js). */
export function fixIssue(state, { from, to, fix }) {
  switch (fix?.type) {
    case "target":
      return changeLink(state, from, to, fix);
    case "remove":
      return state.tr.delete(from, to);
    case "combine":
      return combineSources(state, fix.content);
    case "apostrophes":
      return useApostrophes(state.tr);
    case "biography":
      return addBiographyHeading(state);
    case "sources":
    case "references":
      return addSourceList(state);
    default:
      return null;
  }
}

/**
 * Whole blocks of text (Family Lists) after the block with the cursor, or in the Biography section when the cursor is
 * somewhere they can't go: at its start if atStart, or else at its end.
 */
export function addText(state, content, { atStart = false } = {}) {
  const blocks = topBlocks(state.doc);
  const biography = blocks.indexOf(findBiography(blocks));
  const sources = blocks.indexOf(findSources(blocks));
  const cursor = state.selection.to;
  let at = blocks.findIndex(({ pos, end }) => cursor >= pos && cursor < end);
  if (at < 0) at = blocks.length - 1;
  if (biography >= 0 && (at <= biography || (sources > biography && at >= sources))) {
    at = biography;
    const isNext = atStart
      ? ({ node }) => node.type === nodes.wiki_block && node.attrs.kind === "template"
      : ({ node }) => node.type !== nodes.heading && node.attrs.kind !== "references";
    while (at + 1 < blocks.length && isNext(blocks[at + 1])) at++;
    while (at > biography && isEmptyLine(blocks[at].node)) at--;
  }
  const place = blocks[at];
  const isReplacing = isEmptyLine(place.node);
  const start = isReplacing ? place.pos : place.end;
  const tr = state.tr.replaceWith(start, place.end, content);
  return tr.setSelection(TextSelection.near(tr.doc.resolve(start + content.size), -1)).scrollIntoView();
}

/** Every template tidied as "Format Template Params" does, or null if there's nothing to tidy. */
export function formatTemplates(state) {
  const { tr } = state;
  state.doc.descendants((node, pos) => {
    const { raw, kind } = node.attrs;
    if (!raw || !["template", "ref"].includes(kind)) return;
    const tidy = formatParams(raw);
    if (tidy !== raw) tr.setNodeMarkup(pos, null, { ...node.attrs, raw: tidy });
  });
  return tr.docChanged ? tr : null;
}
