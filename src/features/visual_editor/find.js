/*
Find and Replace in the visual editor: what matches, and what a replacement does. It searches the words as they're
shown, in the text and inside the sources, so a replacement can't break a link or a template. The matching rules are
those of the Find and Replace feature. The bar is in findBar.js.
*/
import { closeHistory } from "prosemirror-history";
import { EditorState, Plugin, PluginKey } from "prosemirror-state";
import { Decoration, DecorationSet } from "prosemirror-view";
import { MAX_MATCHES, findMatches, replacementFor } from "../find_and_replace/find_and_replace_engine";
import { readInlineFragment, readWikitext, writeWikitext } from "./converter";
import { schema } from "./schema";
import { readRef, writeRef } from "./wikitextScan";

const { nodes } = schema;
// Stands for something in the text that isn't words, such as a source's number
const ITEM = "\uFFFC";
const HAS_MARKUP = /''|\[\[|\{\{|\[https?:|<\/?[a-z]/i;
const NOT_WORDS = new Set(["br", "line", "references", "entity"]);

/** The matches in the textblocks of a document: [{from, to, found, text, isFixed}] */
function matchText(node, start, search, limit) {
  const text = node.textBetween(0, node.content.size, "", (leaf) => (leaf.type === nodes.soft_break ? " " : ITEM));
  if (!text) return [];
  return findMatches(text, search, limit).map((found) => ({
    from: start + found.start,
    to: start + found.end,
    found,
    text,
    isFixed: found.match[0].includes(ITEM),
  }));
}

/** Reads each source once, however often the search changes. */
export function sourceReader() {
  const read = new Map();
  return (raw) => {
    if (!read.has(raw)) {
      const { content } = readRef(raw);
      read.set(raw, content.trim() ? { content, ...readWikitext(content) } : null);
    }
    return read.get(raw);
  };
}

/**
 * @returns {{matches: object[], elsewhere: number}} matches in order: {from, to, found, text, isFixed}, where isFixed
 *   ones have something other than words in them, so they can't be replaced. One in a source is at the source's number
 *   and has `inside`, the match in the source's own text. elsewhere counts those in stickers, categories and wikitext.
 */
export function findInDocument(doc, search, readSource = sourceReader()) {
  const matches = [];
  let elsewhere = 0;
  if (!search?.regex) return { matches, elsewhere };
  const room = () => Math.max(0, MAX_MATCHES - matches.length);
  doc.descendants((node, pos) => {
    if (node.isTextblock) matches.push(...matchText(node, pos + 1, search, room()));
    const { kind, raw } = node.attrs;
    if (kind === "ref") {
      readSource(raw)?.doc.descendants((block, start) => {
        if (!block.isTextblock) return;
        for (const inside of matchText(block, start + 1, search, room())) {
          matches.push({ from: pos, to: pos + node.nodeSize, isFixed: inside.isFixed, inside });
        }
      });
    } else if (raw && !NOT_WORDS.has(kind)) elsewhere += findMatches(raw, search).length;
  });
  matches.sort((a, b) => a.from - b.from || (a.inside?.from ?? 0) - (b.inside?.from ?? 0));
  return { matches, elsewhere };
}

/** Whether a match is at or after a place: {pos, inside}, where inside is the place in a source's own text. */
export const isFrom = (match, { pos, inside = 0 }) => match.from > pos || (match.from === pos && (match.inside?.from ?? 0) >= inside);

function replaceText(tr, { from, to, found, text }, template, search) {
  const words = replacementFor(template, search, found, text);
  if (/[\n\uFFFC]/.test(words)) return null;
  if (!words) {
    if (to > from) tr.delete(from, to);
    return 0;
  }
  const before = tr.doc.content.size;
  const marks = (to > from && tr.doc.resolve(from).nodeAfter?.marks) || tr.doc.resolve(from).marks();
  tr.replaceWith(from, to, (HAS_MARKUP.test(words) && readInlineFragment(words)) || schema.text(words, marks));
  return tr.doc.content.size - before + (to - from);
}

/** A source with some of the matches in it replaced: {raw, count, end}, or null if that would harm it. */
function replaceInSource(raw, matches, template, search, readSource) {
  const source = readSource(raw);
  if (!source || writeWikitext(source.doc, source.origins) !== source.content) return null;
  const { tr } = EditorState.create({ doc: source.doc });
  let count = 0;
  let end = 0;
  for (const match of [...matches].reverse()) {
    const size = replaceText(tr, match, template, search);
    if (size === null) continue;
    count++;
    end = match.from + size;
  }
  const content = writeWikitext(tr.doc, source.origins);
  return !count || /<\/?ref[\s>]/i.test(content) ? null : { raw: writeRef(raw, { content }), count, end };
}

/**
 * Replaces the matches given, as one step for Undo.
 * @returns {{tr, count, next}} tr is null when none could be replaced; next is the place after the first replacement
 */
export function replaceInDocument(state, matches, template, search, readSource = sourceReader()) {
  const tr = closeHistory(state.tr);
  let count = 0;
  let next = null;
  const bySource = new Map();
  for (const match of matches) {
    if (match.inside && !match.isFixed) bySource.set(match.from, [...(bySource.get(match.from) || []), match.inside]);
  }
  // From the end, so that the places before stay right
  for (const match of [...matches].reverse()) {
    if (match.isFixed) continue;
    const { from, inside } = match;
    if (inside) {
      const insides = bySource.get(from);
      if (!insides) continue;
      bySource.delete(from);
      const node = tr.doc.nodeAt(from);
      const changed = replaceInSource(node.attrs.raw, insides, template, search, readSource);
      if (!changed) continue;
      tr.setNodeMarkup(from, null, { ...node.attrs, raw: changed.raw });
      count += changed.count;
      next = { pos: from, inside: changed.end };
    } else {
      const size = replaceText(tr, match, template, search);
      if (size === null) continue;
      count++;
      next = { pos: from + size };
    }
  }
  return { tr: count ? tr : null, count, next };
}

/* ---------- Showing them ---------- */

export const findKey = new PluginKey("wbeFind");

function markMatches(doc, { matches, current }) {
  const marked = new Map();
  const decorations = [];
  matches.forEach((match, index) => {
    const isCurrent = index === current;
    const name = `wbe-ve-found${isCurrent ? " wbe-ve-found-current" : ""}`;
    if (match.inside) {
      if (isCurrent || !marked.has(match.from)) marked.set(match.from, { name, to: match.to });
    } else if (match.to > match.from) decorations.push(Decoration.inline(match.from, match.to, { class: name }));
  });
  // A source draws itself, so it adds the class (nodeViews.js)
  marked.forEach(({ name, to }, from) => decorations.push(Decoration.node(from, to, {}, { found: name })));
  return DecorationSet.create(doc, decorations);
}

export const findPlugin = () =>
  new Plugin({
    key: findKey,
    state: {
      init: () => DecorationSet.empty,
      apply(tr, marked) {
        const found = tr.getMeta(findKey);
        return found ? markMatches(tr.doc, found) : marked.map(tr.mapping, tr.doc);
      },
    },
    props: { decorations: (state) => findKey.getState(state) },
  });
