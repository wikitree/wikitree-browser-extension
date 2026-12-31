/*
Tags typed as wikitext: <ref>, <!--, <nowiki>, <u> and the others that the editor shows as formatting. As with apostrophes
(see typedApostrophes.js), the opening tag stays in the text as a wiki_inline of the kind "unclosed", and what's after it on
the line is shown as inside it. With its closing tag it becomes a source, a hidden note or formatting. Either can be typed first,
and one that was in the biography already, without its other half, can be closed too.
*/
import { InputRule } from "prosemirror-inputrules";
import { TextSelection } from "prosemirror-state";
import { closeHolder, closingOf, openedBy, stylesIn } from "./converter";
import { FORMATTING_TAGS, schema } from "./schema";
import { closeStyle, lineAround, marksAt, openAt } from "./typedApostrophes";
import { onlyConstruct } from "./wikitextScan";

const { nodes } = schema;
const NAMES = ["ref", "nowiki", ...FORMATTING_TAGS].join("|");
const OPENING = new RegExp(`(?:<!--|<(?:${NAMES})(?:\\s[^<>]*)?>)$`, "i");
const CLOSING = new RegExp(`(?:-->|</(?:${NAMES})\\s*>)$`, "i");

const closedBy = (raw) => (raw === "-->" ? "!--" : raw.match(/\w+/)[0].toLowerCase());
const isTag = (node, pattern) => node.attrs.kind === "tag" && pattern.test(node.attrs.raw);

/** The opening tag that a closing one typed here belongs to, as {node, pos, mark or isHolder}. */
function findOpening(doc, at, tag) {
  const open = openAt(doc, at);
  const [wanted] = openedBy(tag === "!--" ? "<!--" : `<${tag}>`);
  const isIt = ({ name, tag: other }) => (wanted.isHolder ? other === tag : name === wanted.name);
  const typed = (wanted.isHolder ? open : stylesIn(open)).filter(isIt).pop();
  if (typed) return typed;
  // One that was in the biography already
  const before = lineAround(doc.resolve(at)).filter(({ pos }) => pos < at).reverse();
  for (const { node, pos } of before) {
    if (wanted.isHolder && node.attrs.kind === "ref") return null;
    if (isTag(node, CLOSING) && closedBy(node.attrs.raw) === tag) return null;
    if (isTag(node, OPENING) && openedBy(node.attrs.raw)[0].tag === tag) return { ...openedBy(node.attrs.raw)[0], node, pos };
  }
  return null;
}

/** The closing tag after this position, as {from, to}, when it was typed first or was there already without an opening one. */
function findClosing(doc, at, { tag, isHolder }) {
  const pattern = new RegExp(closingOf(tag).replace(">", "\\s*>"), "i");
  for (const { node, pos } of lineAround(doc.resolve(at))) {
    if (pos + node.nodeSize <= at) continue;
    if (isHolder && node.attrs.kind === "ref") return null;
    if (isTag(node, pattern)) return { from: pos, to: pos + node.nodeSize };
    const skipped = Math.max(0, at - pos);
    const found = node.isText && node.text.slice(skipped).match(pattern);
    if (found) return { from: pos + skipped + found.index, to: pos + skipped + found.index + found[0].length };
  }
  return null;
}

/**
 * Makes a source or hidden note of what's between its two tags.
 * @returns {boolean} false if they can't be one, because of what's between them
 */
function hold(tr, raw, outside, { from, inside, end, to }) {
  const node = closeHolder(raw, outside, tr.doc.slice(inside, end).content.content);
  if (node && !onlyConstruct(node.attrs.raw)) return false;
  if (node) tr.replaceWith(from, to, node);
  else tr.delete(from, to);
  const after = from + (node ? node.nodeSize : 0);
  tr.setSelection(TextSelection.create(tr.doc, after)).setStoredMarks(outside);
  return true;
}

function open(state, match, start, end) {
  const [raw] = match;
  if (raw.endsWith("/>")) return null;
  const [opened] = openedBy(raw);
  const outside = marksAt(state);
  const tr = state.tr.delete(start, end);
  // Tags don't count in a hidden note or <nowiki>
  if (openAt(tr.doc, start).some(({ name }) => name === "!--" || name === "nowiki")) return null;
  const closing = findClosing(tr.doc, start, opened);
  if (closing && opened.isHolder && tr.doc.textBetween(start, closing.from, "", " ").trim()) {
    return hold(tr, raw, outside, { from: start, inside: start, end: closing.from, to: closing.to }) ? tr : null;
  }
  if (closing && opened.mark) {
    tr.addMark(start, closing.from, opened.mark).delete(closing.from, closing.to);
    return tr.setSelection(TextSelection.create(tr.doc, start)).setStoredMarks(opened.mark.addToSet(outside));
  }
  tr.insert(start, nodes.wiki_inline.create({ kind: "unclosed", raw }, null, outside));
  tr.setSelection(TextSelection.create(tr.doc, start + 1));
  return tr.setStoredMarks(opened.isHolder ? [] : outside);
}

function close(state, match, start, end) {
  const outside = marksAt(state);
  const tr = state.tr.delete(start, end);
  const opening = findOpening(tr.doc, start, closedBy(match[0]));
  if (!opening) return null;
  if (opening.isHolder) {
    const { node, pos } = opening;
    return hold(tr, node.attrs.raw, node.marks, { from: pos, inside: pos + node.nodeSize, end: start, to: start }) ? tr : null;
  }
  closeStyle(tr, opening, start);
  return tr.setStoredMarks(opening.mark.removeFromSet(outside));
}

// (Backspace after an opening tag takes it away; after a closing one, it goes back to what was typed)
export const tagRules = [new InputRule(OPENING, open, { undoable: false }), new InputRule(CLOSING, close)];
