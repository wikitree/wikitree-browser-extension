/*
Text Expander in the editor: a space after one of the user's abbreviations puts in what it stands for. That's wikitext, so
it's shown as what it makes: a heading, a source, a link and so on. With a cursor placeholder in something that has its own
box here (a source, template or link), that box opens.
*/
import { Slice } from "prosemirror-model";
import { NodeSelection, Plugin, TextSelection } from "prosemirror-state";
import { findExpansion } from "../text_expander/expansions";
import { readFragment, readInlineFragment } from "./converter";
import { insertBlocks, isOneLine } from "./editorSetup";
import { schema } from "./schema";
import { marksAt, runAfter } from "./typedApostrophes";

const { nodes, marks } = schema;
// Stands where the cursor goes while the wikitext is read. It's a character that no one types.
const CURSOR = "\uE000";
const withoutCursor = (text) => text.replace(CURSOR, "");

/** Puts wikitext in the place of from-to, as part of the line if it can be. */
function putIn(state, from, to, text) {
  const tr = state.tr.delete(from, to);
  const inline = isOneLine(text) ? readInlineFragment(text) : null;
  if (inline) {
    tr.insert(from, inline);
    const end = from + inline.size;
    const hasLink = inline.content.some((node) => marks.link.isInSet(node.marks));
    // It looks as the abbreviation did, even if bold or italics have just been closed after it
    const around = state.doc.resolve(to).nodeBefore.marks.filter((mark) => mark.type !== marks.link || !hasLink);
    around.forEach((mark) => tr.addMark(from, end, mark));
    return tr.setSelection(TextSelection.create(tr.doc, end)).setStoredMarks(marksAt(state));
  }
  const blocks = readFragment(text);
  if (blocks.firstChild?.type === nodes.paragraph) {
    return tr.replaceSelection(new Slice(blocks, 1, blocks.lastChild.type === nodes.paragraph ? 1 : 0));
  }
  runAfter(tr, (now, dispatch) => insertBlocks({ state: now, dispatch }, blocks.content));
  // The cursor goes at the end of a heading or list, not in what's after it
  const { $from } = tr.selection;
  const before = $from.depth && !$from.parentOffset ? tr.doc.resolve($from.before()).nodeBefore : null;
  if (before?.isTextblock && before.eq(blocks.lastChild)) tr.setSelection(TextSelection.create(tr.doc, $from.before() - 1));
  return tr;
}

/** Moves the cursor to where CURSOR is and takes that out. Returns what to open there ("item", "link" or ""), or null if it's nowhere. */
function goToCursor(tr) {
  let found = null;
  tr.doc.descendants((node, pos) => {
    if (found) return false;
    const link = marks.link.isInSet(node.marks);
    if (link?.attrs.target.includes(CURSOR)) found = { node, pos, link };
    else if (node.isText && node.text.includes(CURSOR)) found = { node, pos };
    else if (node.isAtom && node.attrs.raw?.includes(CURSOR)) found = { node, pos };
    return !found;
  });
  if (!found) return null;
  const { node, pos, link } = found;
  if (!node.isText) {
    if (link) return null;
    tr.setNodeMarkup(pos, null, { ...node.attrs, raw: withoutCursor(node.attrs.raw) });
    tr.setSelection(NodeSelection.create(tr.doc, pos));
    return "item";
  }
  let end = pos + node.nodeSize;
  if (link) {
    const target = withoutCursor(link.attrs.target);
    tr.removeMark(pos, end, marks.link);
    if (target.trim()) tr.addMark(pos, end, marks.link.create({ target, external: link.attrs.external }));
  }
  const at = node.text.indexOf(CURSOR);
  if (at !== -1) {
    tr.delete(pos + at, pos + at + 1);
    end--;
  }
  if (link) tr.setSelection(TextSelection.create(tr.doc, pos, end));
  else tr.setSelection(TextSelection.create(tr.doc, pos + at)).setStoredMarks(node.marks);
  return link ? "link" : "";
}

/** The transaction for an expansion, and what to open after it. */
export function expand(state, from, to, { text, cursorOffset, hasPlaceholder }) {
  if (hasPlaceholder) {
    const tr = putIn(state, from, to, text.slice(0, cursorOffset) + CURSOR + text.slice(cursorOffset));
    const opens = goToCursor(tr);
    if (opens !== null && !tr.doc.textContent.includes(CURSOR)) return { tr, opens };
  }
  const tr = putIn(state, from, to, text);
  // (the space that was typed)
  if (isOneLine(text) && tr.selection.$from.parentOffset && !hasPlaceholder) {
    const next = tr.storedMarks;
    tr.insertText(" ").setStoredMarks(next);
  }
  return { tr, opens: "" };
}

export const expanderPlugin = (ui) =>
  new Plugin({
    props: {
      handleTextInput(view, from, to, typed) {
        const { $from, empty } = view.state.selection;
        if (typed !== " " || from !== to || !empty || $from.pos !== from || !$from.parent.inlineContent) return false;
        const [word] = $from.parent.textBetween(0, $from.parentOffset, " ", " ").match(/\S*$/);
        const expansion = findExpansion(word);
        if (!expansion) return false;
        const { tr, opens } = expand(view.state, from - word.length, from, expansion);
        view.dispatch(tr.scrollIntoView());
        const { selection } = view.state;
        if (opens === "item") ui.editItem(view, selection.from, selection.node);
        else if (opens === "link") ui.editLink(view);
        return true;
      },
    },
  });
