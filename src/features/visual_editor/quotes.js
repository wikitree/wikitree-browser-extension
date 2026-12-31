/*
Long quotations: <blockquote>. The two tags stay in the document as pieces of wikitext, so they go back as they were, and
what's between them is shown indented. New ones have the tags on lines of their own, around whole paragraphs.
*/
import { Plugin, TextSelection } from "prosemirror-state";
import { Decoration, DecorationSet } from "prosemirror-view";
import { schema } from "./schema";

const { nodes } = schema;

/** "open", "close" or "" for a piece of wikitext. */
export function quoteTag(node) {
  if (node?.attrs?.kind !== "tag") return "";
  if (/^<blockquote\b[^<>]*[^/<>]?>$/i.test(node.attrs.raw)) return "open";
  return /^<\/blockquote\s*>$/i.test(node.attrs.raw) ? "close" : "";
}

/** The quotations: where their tags are, and the first and last of the document's blocks that they're in. */
export function findQuotes(doc) {
  const quotes = [];
  const open = [];
  const visit = (node, pos, index) => {
    const tag = quoteTag(node);
    const place = { pos, index, isInline: node.isInline, size: node.nodeSize };
    if (tag === "open") open.push(place);
    else if (tag && open.length) quotes.push({ open: open.pop(), close: place });
  };
  doc.forEach((block, offset, index) => {
    if (block.isTextblock) block.forEach((node, at) => visit(node, offset + 1 + at, index));
    else visit(block, offset, index);
  });
  return quotes;
}

const describe = (doc) => {
  const quotes = findQuotes(doc);
  const decorations = [];
  doc.forEach((node, pos, index) => {
    const isInside = quotes.some(
      ({ open, close }) => index >= open.index + (open.isInline ? 0 : 1) && index <= close.index - (close.isInline ? 0 : 1)
    );
    if (isInside) decorations.push(Decoration.node(pos, pos + node.nodeSize, { class: "wbe-ve-quoted" }));
  });
  return DecorationSet.create(doc, decorations);
};

export const quotesPlugin = () => {
  const plugin = new Plugin({
    state: {
      init: (config, { doc }) => describe(doc),
      apply: (tr, value) => (tr.docChanged ? describe(tr.doc) : value),
    },
    props: { decorations: (state) => plugin.getState(state) },
  });
  return plugin;
};

/** The innermost quotation around the whole selection. */
export function quoteAt({ doc, selection }) {
  const around = findQuotes(doc).filter(({ open, close }) => open.pos < selection.from && close.pos >= selection.to);
  return around.sort((a, b) => b.open.pos - a.open.pos)[0] || null;
}

/** Takes a quotation's two tags away and leaves its words. pos is where either tag is. */
export function unquote(tr, pos) {
  const quote = findQuotes(tr.doc).find(({ open, close }) => open.pos === pos || close.pos === pos);
  if (!quote) return tr.delete(pos, pos + tr.doc.nodeAt(pos).nodeSize);
  return tr.delete(quote.close.pos, quote.close.pos + quote.close.size).delete(quote.open.pos, quote.open.pos + quote.open.size);
}

const QUOTABLE = [nodes.paragraph, nodes.list_item, nodes.table];

/** Makes the selected blocks a quotation, or the quotation the cursor is in ordinary text. */
export function toggleQuote(state, dispatch) {
  const quote = quoteAt(state);
  if (quote) {
    dispatch?.(unquote(state.tr, quote.open.pos).scrollIntoView());
    return true;
  }
  const { doc, selection } = state;
  const first = selection.$from.index(0);
  const last = Math.max(first, selection.$to.depth ? selection.$to.index(0) : selection.$to.index(0) - 1);
  let start = 0;
  let end = 0;
  let canQuote = true;
  doc.forEach((node, pos, index) => {
    if (index === first) start = pos;
    if (index === last) end = pos + node.nodeSize;
    if (index >= first && index <= last && !QUOTABLE.includes(node.type)) canQuote = false;
  });
  const touches = findQuotes(doc).some(({ open, close }) => open.index <= last && close.index >= first);
  if (!canQuote || touches || !end) return false;
  if (dispatch) {
    const tag = (raw) => nodes.wiki_block.create({ kind: "tag", raw });
    dispatch(state.tr.insert(end, tag("</blockquote>")).insert(start, tag("<blockquote>")).scrollIntoView());
  }
  return true;
}

/** The cursor's block, when it's one of the document's own, with the blocks beside it. */
function around(state) {
  const { $cursor } = state.selection;
  if (!$cursor || $cursor.depth !== 1) return null;
  const index = $cursor.index(0);
  return {
    $cursor,
    block: $cursor.parent,
    start: $cursor.before(),
    end: $cursor.after(),
    before: state.doc.maybeChild(index - 1),
    after: state.doc.maybeChild(index + 1),
  };
}

const goTo = (tr, pos, side) => tr.setSelection(TextSelection.near(tr.doc.resolve(pos), side)).scrollIntoView();

/** Enter on an empty last line leaves the quotation, as it does in a list. */
export function enterInQuote(state, dispatch) {
  const at = around(state);
  if (!at || at.block.type !== nodes.paragraph || at.block.childCount) return false;
  if (quoteTag(at.after) !== "close" || !at.before || quoteTag(at.before) === "open") return false;
  if (dispatch) {
    const { tr } = state;
    tr.delete(at.start, at.end);
    const outside = at.start + at.after.nodeSize;
    tr.insert(outside, nodes.paragraph.create());
    dispatch(goTo(tr, outside + 1, 1));
  }
  return true;
}

/** Backspace and Delete can't take away only one of the two tags. */
export function backspaceInQuote(state, dispatch) {
  const at = around(state);
  if (!at) return false;
  const inline = quoteTag(at.$cursor.nodeBefore);
  if (inline === "open") dispatch?.(unquote(state.tr, at.$cursor.pos - 1).scrollIntoView());
  else if (inline === "close") dispatch?.(goTo(state.tr, at.$cursor.pos - 1, -1));
  else if (at.$cursor.parentOffset) return false;
  else if (quoteTag(at.before) === "open") dispatch?.(unquote(state.tr, at.start - at.before.nodeSize).scrollIntoView());
  else if (quoteTag(at.before) === "close") {
    const { tr } = state;
    const isLast = !at.after;
    if (!at.block.childCount && !isLast) tr.delete(at.start, at.end);
    dispatch?.(goTo(tr, at.start - at.before.nodeSize, -1));
  } else return false;
  return true;
}

export function deleteInQuote(state, dispatch) {
  const at = around(state);
  if (!at) return false;
  if (quoteTag(at.$cursor.nodeAfter)) dispatch?.(goTo(state.tr, at.$cursor.pos + 1, 1));
  else if (at.$cursor.pos === at.end - 1 && quoteTag(at.after)) dispatch?.(goTo(state.tr, at.end + at.after.nodeSize, 1));
  else return false;
  return true;
}
