/*
Changes that need to know the biography's layout: where a category or project box goes, and what else changes with a
source. Each takes the editor's state and returns a transaction, or null when there's nothing it can do.
*/
import { isBiographyHeading, isSourcesHeading } from "../../core/biographyHeadings";
import { TextSelection } from "prosemirror-state";
import { useApostrophes } from "./converter";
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

/** A source without a number in the text: a bullet at the end of the Sources section. content is inline. */
export function addListedSource(state, content) {
  const hasList = topBlocks(state.doc).some(({ node }) => node.attrs.kind === "references");
  let tr = state.tr;
  if (!findSources(topBlocks(tr.doc)) || !hasList) tr = addSourceList(state);
  const blocks = topBlocks(tr.doc);
  const start = blocks.indexOf(findSources(blocks));
  let last = start;
  for (let at = start + 1; at < blocks.length && blocks[at].node.type !== nodes.heading; at++) {
    // A category or box after the sources isn't part of the list
    if (!isEmptyLine(blocks[at].node) && !["category", "template"].includes(blocks[at].node.attrs.kind)) last = at;
  }
  return tr.insert(blocks[last].end, nodes.list_item.create({ marker: "*" }, content));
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
