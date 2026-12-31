/* The editing itself: plugins, keys, typing shortcuts and pasting. The popup around it is in visual_editor.js. */
import { baseKeymap, chainCommands, toggleMark } from "prosemirror-commands";
import { dropCursor } from "prosemirror-dropcursor";
import { gapCursor } from "prosemirror-gapcursor";
import { history, redo, undo } from "prosemirror-history";
import { InputRule, inputRules, undoInputRule } from "prosemirror-inputrules";
import { keymap } from "prosemirror-keymap";
import { Fragment, Slice } from "prosemirror-model";
import { EditorState, NodeSelection, Plugin, PluginKey, Selection, TextSelection } from "prosemirror-state";
import { addRowAfter, goToNextCell, isInTable, tableEditing } from "prosemirror-tables";
import { Decoration, DecorationSet, EditorView } from "prosemirror-view";
import { isAutoBioMessage, messageAt } from "./autoBioText";
import { readFragment, readInlineFragment, writeInline, writeWikitext } from "./converter";
import { findPlugin } from "./find";
import { backspaceInQuote, deleteInQuote, enterInQuote, quotesPlugin, quoteTag } from "./quotes";
import { schema } from "./schema";
import { collectSources } from "./sources";
import { nodeViews } from "./nodeViews";

const { nodes, marks } = schema;

/* ---------- Commands ---------- */

/** The textblocks in the selection, as {node, pos}. */
function selectedTextblocks(state) {
  const found = [];
  for (const { $from, $to } of state.selection.ranges) {
    state.doc.nodesBetween($from.pos, $to.pos, (node, pos) => {
      if (node.isTextblock) found.push({ node, pos });
    });
  }
  return found;
}

/** Turns the selected blocks into paragraphs, headings or list items. attrs can be made from the block. */
export function setBlocks(type, attrsFor = () => ({})) {
  return (state, dispatch) => {
    const blocks = selectedTextblocks(state);
    if (!blocks.length) return false;
    if (dispatch) {
      const { tr } = state;
      blocks.forEach(({ node, pos }) => tr.setNodeMarkup(pos, type, { id: node.attrs.id, ...attrsFor(node) }));
      dispatch(tr.scrollIntoView());
    }
    return true;
  };
}

export const headingLevel = (state) => {
  const { parent } = state.selection.$from;
  return parent.type === nodes.heading ? parent.attrs.level : 0;
};

/** Makes the selected blocks list items with this mark (* # :), or paragraphs when they all are already. */
export function toggleList(mark) {
  return (state, dispatch) => {
    const blocks = selectedTextblocks(state);
    if (!blocks.length) return false;
    if (blocks.every(({ node }) => node.type === nodes.list_item && node.attrs.marker.endsWith(mark))) {
      return setBlocks(nodes.paragraph)(state, dispatch);
    }
    const marker = (node) => (node.type === nodes.list_item ? node.attrs.marker.slice(0, -1) + mark : mark);
    return setBlocks(nodes.list_item, (node) => ({ marker: marker(node), space: node.attrs.space || " " }))(state, dispatch);
  };
}

/** Moves list items a level in or out. A paragraph moves in by becoming an indented line. */
export function changeIndent(by) {
  return (state, dispatch) => {
    const blocks = selectedTextblocks(state).filter(({ node }) => by > 0 || node.type === nodes.list_item);
    if (!blocks.length || blocks.some(({ node }) => node.type === nodes.heading)) return false;
    if (dispatch) {
      const { tr } = state;
      for (const { node, pos } of blocks) {
        const { id, space } = node.attrs;
        const old = node.type === nodes.list_item ? node.attrs.marker : "";
        const marker = by > 0 ? old + (old.slice(-1).replace(";", ":") || ":") : old.slice(0, -1);
        if (marker) tr.setNodeMarkup(pos, nodes.list_item, { id, marker, space: space || " " });
        else tr.setNodeMarkup(pos, nodes.paragraph, { id });
      }
      dispatch(tr.scrollIntoView());
    }
    return true;
  };
}

function enterInList(state, dispatch) {
  const { $from, $to, empty } = state.selection;
  if ($from.parent.type !== nodes.list_item || !$from.sameParent($to)) return false;
  if (empty && !$from.parent.childCount) return changeIndent(-1)(state, dispatch);
  if (dispatch) {
    const tr = state.tr.deleteSelection();
    const { marker, space } = $from.parent.attrs;
    tr.split(tr.selection.from, 1, [{ type: nodes.list_item, attrs: { marker, space: space || " " } }]);
    dispatch(tr.scrollIntoView());
  }
  return true;
}

function backspaceAtStart(state, dispatch) {
  const { $cursor } = state.selection;
  if (!$cursor || $cursor.parentOffset) return false;
  if ($cursor.parent.type === nodes.list_item) return changeIndent(-1)(state, dispatch);
  if ($cursor.parent.type === nodes.heading) return setBlocks(nodes.paragraph)(state, dispatch);
  return false;
}

function insertLineBreak(state, dispatch) {
  if (!state.selection.$from.parent.inlineContent) return false;
  dispatch?.(state.tr.replaceSelectionWith(nodes.wiki_inline.create({ kind: "br", raw: "<br>" })).scrollIntoView());
  return true;
}

function nextCell(state, dispatch, view) {
  if (goToNextCell(1)(state, dispatch)) return true;
  if (!isInTable(state)) return false;
  addRowAfter(state, dispatch);
  return view ? goToNextCell(1)(view.state, dispatch) : true;
}

const isMark = (type, tag) => (mark) => mark.type === type && (!tag || mark.attrs.tag === tag);

/** Underline, strikethrough, superscript or subscript, which wikitext writes as tags. */
export function toggleTag(tag) {
  return (state, dispatch) => {
    const { from, to, empty, $from } = state.selection;
    if (!$from.parent.inlineContent) return false;
    if (empty) {
      // Nothing selected: it's for what's typed next
      const current = (state.storedMarks || $from.marks()).find(isMark(marks.html, tag));
      const mark = marks.html.create({ tag, open: `<${tag}>`, close: `</${tag}>` });
      dispatch?.(current ? state.tr.removeStoredMark(current) : state.tr.addStoredMark(mark));
      return true;
    }
    const found = [];
    state.doc.nodesBetween(from, to, (node) => {
      node.marks.filter(isMark(marks.html, tag)).forEach((mark) => found.push(mark));
    });
    if (dispatch) {
      const { tr } = state;
      if (found.length) found.forEach((mark) => tr.removeMark(from, to, mark));
      else tr.addMark(from, to, marks.html.create({ tag, open: `<${tag}>`, close: `</${tag}>` }));
      dispatch(tr);
    }
    return true;
  };
}

export function clearFormatting(state, dispatch) {
  const { from, to, empty } = state.selection;
  if (empty) return false;
  dispatch?.([marks.strong, marks.em, marks.html].reduce((tr, mark) => tr.removeMark(from, to, mark), state.tr));
  return true;
}

export function isMarkActive(state, type) {
  const { from, to, empty, $from } = state.selection;
  return empty ? Boolean(type.isInSet(state.storedMarks || $from.marks())) : state.doc.rangeHasMark(from, to, type);
}

/** Whether the cursor or some of the selection is in <u>, <sup> or another tag shown as formatting. */
export function isTagActive(state, tag) {
  const { from, to, empty, $from } = state.selection;
  if (empty) return (state.storedMarks || $from.marks()).some(isMark(marks.html, tag));
  let found = false;
  state.doc.nodesBetween(from, to, (node) => {
    if (node.marks.some(isMark(marks.html, tag))) found = true;
  });
  return found;
}

/** The link around the cursor or the start of the selection, as {mark, from, to}, or null. */
export function linkAt(state) {
  const { $from } = state.selection;
  const { parent } = $from;
  if (!parent.inlineContent) return null;
  const spans = [];
  parent.forEach((node, offset) => {
    const mark = marks.link.isInSet(node.marks);
    const from = $from.start() + offset;
    const last = spans[spans.length - 1];
    if (last && mark && last.mark?.eq(mark)) last.to = from + node.nodeSize;
    else spans.push({ mark, from, to: from + node.nodeSize });
  });
  const inside = spans.filter(({ mark, from, to }) => mark && from <= $from.pos && $from.pos <= to);
  return inside.find(({ to }) => $from.pos < to) || inside[0] || null;
}

/** Puts blocks in after the block with the cursor (or in its place, when it's empty). */
export function insertBlocks(view, blocks) {
  const { state } = view;
  const { $to } = state.selection;
  const depth = isInTable(state) && blocks.some((block) => block.type === nodes.table) ? 1 : Math.max(1, $to.depth);
  let { tr } = state;
  const parent = $to.depth ? $to.node(depth) : null;
  let at = $to.depth ? $to.after(depth) : $to.pos;
  if (parent?.type === nodes.paragraph && !parent.childCount) {
    at = $to.before(depth);
    tr = tr.replaceWith(at, at + parent.nodeSize, blocks);
  } else tr = tr.insert(at, blocks);
  const end = tr.doc.resolve(Math.min(tr.doc.content.size, at + Fragment.from(blocks).size));
  // Before a heading, a sticker or the end of a quotation, what's typed next is for a line of its own (see moveOffItem)
  const isOwnLine = end.nodeBefore?.type === nodes.wiki_block && end.nodeAfter && end.nodeAfter.type !== nodes.paragraph;
  const selection = isOwnLine ? NodeSelection.create(tr.doc, end.pos - end.nodeBefore.nodeSize) : TextSelection.near(end, 1);
  view.dispatch(tr.setSelection(selection).scrollIntoView());
}

/** Puts something in the text after the cursor or the selected words, which stay as they are. */
export function insertInline(view, node) {
  const { state } = view;
  const { $to } = state.selection;
  if (!$to.parent.inlineContent) {
    insertBlocks(view, [nodes.paragraph.create(null, node)]);
    return;
  }
  const tr = state.tr.insert($to.pos, node);
  view.dispatch(tr.setSelection(TextSelection.create(tr.doc, $to.pos + node.nodeSize)).scrollIntoView());
}

/* ---------- Typing wikitext out of habit ---------- */

function blockRule(pattern, make) {
  return new InputRule(pattern, (state, match, start, end) => {
    const $start = state.doc.resolve(start);
    const change = make(match, $start.parent);
    if (!change) return null;
    const { tr } = state;
    tr.delete(start, end);
    return tr.setNodeMarkup($start.before(), change.type, { id: $start.parent.attrs.id, ...change.attrs });
  });
}

const typingRules = [
  blockRule(/^(={2,6})\s$/, ([, signs]) => ({ type: nodes.heading, attrs: { level: signs.length } })),
  blockRule(/^([*#:;-])\s$/, ([, mark], parent) => {
    if (parent.type === nodes.heading) return null;
    const old = parent.type === nodes.list_item ? parent.attrs.marker : "";
    return { type: nodes.list_item, attrs: { marker: old + mark.replace("-", "*") } };
  }),
  // "== Biography ==" typed in full: the closing signs go
  new InputRule(/^(.*\S)\s*={2,6}$/, (state, match, start, end) => {
    if (state.doc.resolve(start).parent.type !== nodes.heading) return null;
    return state.tr.delete(start + match[1].length, end);
  }),
  // A link, template or source is read once it's closed
  new InputRule(
    /(?:\[\[[^[\]]+\]\]|\{\{[^{}]+\}\}|<ref(?:\s[^<>]*)?>.+<\/ref>|<ref\s[^<>]*\/>|\[https?:\/\/[^\s\]]+ [^\]]+\])$/i,
    (state, match, start, end) => {
      const content = readInlineFragment(match[0]);
      return content && state.tr.replaceWith(start, end, content);
    }
  ),
  new InputRule(/(^|[^'])(''|''')([^'\s](?:[^']*[^'\s])?)\2$/, (state, match, start, end) => {
    const [, before, quotes, text] = match;
    const mark = (quotes === "''" ? marks.em : marks.strong).create();
    const from = start + before.length;
    const { tr } = state;
    const inside = state.doc.slice(from + quotes.length, from + quotes.length + text.length);
    tr.replaceRange(from, end, inside);
    return tr.addMark(from, from + text.length, mark).removeStoredMark(mark);
  }),
  // Tags typed for bold or italics become bold or italics, which are written with apostrophes
  new InputRule(/<(i|em|b|strong)>([^<>]*[^<>\s][^<>]*)<\/\1>$/i, (state, match, start, end) => {
    const [, name, text] = match;
    const mark = (/^(?:i|em)$/i.test(name) ? marks.em : marks.strong).create();
    const from = start + name.length + 2;
    const inside = state.doc.slice(from, from + text.length);
    const tr = state.tr.replaceRange(start, end, inside);
    return tr.addMark(start, start + text.length, mark).removeStoredMark(mark);
  }),
  new InputRule(/^-{4}$/, (state, match, start) => {
    const $start = state.doc.resolve(start);
    if ($start.parent.type !== nodes.paragraph) return null;
    const line = nodes.wiki_block.create({ kind: "line", raw: "----" });
    const tr = state.tr.replaceWith($start.before(), $start.after(), [line, nodes.paragraph.create()]);
    return tr.setSelection(TextSelection.create(tr.doc, $start.before() + line.nodeSize + 1));
  }),
];

/* ---------- Copying and pasting ---------- */

const LOOKS_LIKE_WIKITEXT = /<ref[\s>]|\{\{[^{}]+\}\}|\[\[[^[\]]+\]\]|'''|^={2,6}[^=\n]+={2,6}\s*$|^\{\|/m;

/** Rows of text as a table. The first row can be headings. */
export function tableFromRows(rows, hasHeadings) {
  const width = Math.max(...rows.map((row) => row.length));
  const cell = (value, type) => {
    const content = value ? readInlineFragment(value) || Fragment.from(schema.text(value.replace(/\s*\n\s*/g, " "))) : null;
    return type.create(null, nodes.paragraph.create(null, content));
  };
  const made = rows.map((row, index) => {
    const type = hasHeadings && index === 0 ? nodes.table_header : nodes.table_cell;
    const cells = Array.from({ length: width }, (_, at) => cell(String(row[at] ?? "").trim(), type));
    return nodes.table_row.create(null, cells);
  });
  return nodes.table.create(null, made);
}

function rowsFromTabs(text) {
  const rows = text.replace(/\r\n?/g, "\n").replace(/\n+$/, "").split("\n").map((line) => line.split("\t"));
  return rows.length > 1 && rows[0].length > 1 && rows.every((row) => row.length === rows[0].length) ? rows : null;
}

/** A sticker or source that was clicked stays selected. Typing or pasting then goes after it, instead of replacing it. */
function moveOffItem(view) {
  const { selection, doc, tr } = view.state;
  if (!(selection instanceof NodeSelection)) return;
  const { node, to } = selection;
  if (node.isInline) view.dispatch(tr.setSelection(TextSelection.create(doc, to)));
  else {
    tr.insert(to, nodes.paragraph.create());
    view.dispatch(tr.setSelection(TextSelection.create(tr.doc, to + 1)));
  }
}

/** Whether a click or Enter opens an item, to change it. */
export const canOpen = (node) =>
  node.isAtom && !node.isText && node.type !== nodes.soft_break && !["br", "line", "references"].includes(node.attrs.kind) && !isAutoBioMessage(node) && !quoteTag(node);

function handleTextInput(view, from, to, text) {
  if (!(view.state.selection instanceof NodeSelection)) return false;
  moveOffItem(view);
  view.dispatch(view.state.tr.insertText(text).scrollIntoView());
  return true;
}

function handlePaste(view, event, ui) {
  moveOffItem(view);
  const html = event.clipboardData?.getData("text/html") || "";
  const copied = event.clipboardData?.getData("text/plain") || "";
  if (!copied) return false;
  const tidied = ui.tidyPaste?.(copied);
  const text = tidied || copied;
  const own = /data-pm-slice/.test(html);
  // Parts of a table, and formatted text from a web page or a document, are read from their HTML
  if (own ? /<t[dhr]\b/i.test(html) && !/^\{\|/m.test(text) : html && !tidied && !LOOKS_LIKE_WIKITEXT.test(text)) return false;
  const rows = !own && !isInTable(view.state) && rowsFromTabs(text);
  if (rows) {
    insertBlocks(view, [tableFromRows(rows, true)]);
    return true;
  }
  let slice;
  if (!text.includes("\n")) {
    const inline = /^\s*(?:[*#:;]|={2,6}[^=])/.test(text) ? null : readInlineFragment(text);
    if (inline) {
      const spaces = [text.match(/^\s*/)[0], text.trim() ? text.match(/\s*$/)[0] : ""].map((space) => (space ? schema.text(" ") : null));
      const first = spaces[0] && Fragment.from(spaces[0]);
      const last = spaces[1] && Fragment.from(spaces[1]);
      const content = (first ? first.append(inline) : inline).append(last || Fragment.empty);
      slice = new Slice(content, 0, 0);
    }
  }
  if (!slice) {
    // Text runs on from where it's pasted, but a heading or list item stays one
    const blocks = readFragment(text);
    const isOpenAt = (block) => (block?.type === nodes.paragraph ? 1 : 0);
    slice = new Slice(blocks, isOpenAt(blocks.firstChild), isOpenAt(blocks.lastChild));
  }
  view.dispatch(view.state.tr.replaceSelection(slice).scrollIntoView().setMeta("paste", true));
  return true;
}

/** Copied text is wikitext, so it can be pasted into WikiTree's own box too. */
function copyAsWikitext(slice) {
  const { content, openStart } = slice;
  const only = content.childCount === 1 ? content.firstChild : null;
  if (only?.isInline || (only?.isTextblock && openStart)) return writeInline(only.isInline ? content : only.content);
  const isWhole = content.content.every((node) => node.type.isInGroup?.("block") ?? /block/.test(node.type.spec.group || ""));
  if (!isWhole) return content.textBetween(0, content.size, "\n");
  return writeWikitext(nodes.doc.create(null, content));
}

/* ---------- Plugins ---------- */

export const sourcesKey = new PluginKey("wbeSources");
export const issuesKey = new PluginKey("wbeIssues");

function numberLists(parent, start, decorations) {
  let counts = [];
  let previous = "";
  parent.forEach((node, offset) => {
    if (node.type !== nodes.list_item) {
      counts = [];
      previous = "";
      if (node.type.spec.tableRole) numberLists(node, start + offset + 1, decorations);
      return;
    }
    const { marker } = node.attrs;
    const depth = marker.length;
    if (previous.slice(0, depth) !== marker) {
      let same = 0;
      while (same < depth && previous[same] === marker[same]) same++;
      counts = counts.slice(0, same);
    }
    counts = Array.from({ length: depth }, (_, at) => counts[at] || 0);
    counts[depth - 1]++;
    previous = marker;
    if (marker.endsWith("#")) {
      const at = start + offset;
      decorations.push(Decoration.node(at, at + node.nodeSize, { "data-number": `${counts[depth - 1]}.` }));
    }
  });
}

function describeSources(doc) {
  const sources = collectSources(doc);
  const decorations = [];
  sources.at.forEach((source, pos) => {
    const label = source.group ? `${source.group} ${source.number}` : String(source.number);
    decorations.push(Decoration.node(pos, pos + 1, {}, { source: `${label}\n${source.content}\n${source.name}` }));
  });
  // The old biography below Auto Bio's message has a list of its own
  const message = messageAt(doc) ?? Infinity;
  const all = sources.list.filter((source) => !source.group);
  const listFor = (isOld) => {
    const own = all.filter(({ uses }) => uses[0].pos > message === isOld);
    const list = own.map(({ content, name, uses }) => ({ content, name, pos: uses[0].hidden ? null : uses[0].pos }));
    return JSON.stringify({ list, start: own[0]?.number ?? 1 });
  };
  doc.forEach((node, pos) => {
    if (node.attrs.kind === "references") decorations.push(Decoration.node(pos, pos + node.nodeSize, {}, { list: listFor(pos > message) }));
    if (pos > message) decorations.push(Decoration.node(pos, pos + node.nodeSize, { "data-old": "" }));
  });
  numberLists(doc, 0, decorations);
  return { sources, decorations: DecorationSet.create(doc, decorations) };
}

const sourcesPlugin = () =>
  new Plugin({
    key: sourcesKey,
    state: {
      init: (config, { doc }) => describeSources(doc),
      apply: (tr, value) => (tr.docChanged ? describeSources(tr.doc) : value),
    },
    props: { decorations: (state) => sourcesKey.getState(state).decorations },
  });

function markIssues(doc, issues) {
  const marked = issues
    .filter(({ from, to }) => from !== null && to <= doc.content.size)
    .map(({ from, to, level, message }) => {
      const attrs = { class: `wbe-ve-issue wbe-ve-issue-${level}`, title: message };
      const isAtom = doc.resolve(from).nodeAfter?.isAtom && doc.resolve(from).nodeAfter.nodeSize === to - from;
      return isAtom && !doc.resolve(from).nodeAfter.isText ? Decoration.node(from, to, attrs) : Decoration.inline(from, to, attrs);
    });
  return DecorationSet.create(doc, marked);
}

const issuesPlugin = () =>
  new Plugin({
    key: issuesKey,
    state: {
      init: () => DecorationSet.empty,
      apply(tr, marked) {
        const issues = tr.getMeta(issuesKey);
        return issues ? markIssues(tr.doc, issues) : marked.map(tr.mapping, tr.doc);
      },
    },
    props: { decorations: (state) => issuesKey.getState(state) },
  });

/** There's always an empty line at the end to write on. An empty paragraph isn't written to the wikitext. */
const lastLinePlugin = () =>
  new Plugin({
    appendTransaction(transactions, before, state) {
      const { lastChild } = state.doc;
      return lastChild.type === nodes.paragraph ? null : state.tr.insert(state.doc.content.size, nodes.paragraph.create());
    },
  });

/**
 * Makes an editor in `place`.
 * @param {object} ui what the editor asks of the popup: editItem(view, pos, node), editLink(view), onChange(view, docChanged)
 */
export function createEditor(place, doc, ui, { label = "Biography" } = {}) {
  const command = (run) => (state, dispatch, view) => {
    run(view);
    return true;
  };
  /** Enter on an item that the arrow keys have selected opens it, as a click does. In the list of sources, it goes to the first. */
  const openItem = ({ selection }, dispatch, view) => {
    if (!(selection instanceof NodeSelection)) return false;
    if (selection.node.attrs.kind === "references") {
      const first = view?.nodeDOM(selection.from)?.querySelector(".wbe-ve-source > button");
      first?.focus();
      return Boolean(first);
    }
    if (!canOpen(selection.node)) return false;
    if (view) ui.editItem(view, selection.from, selection.node);
    return true;
  };
  const start = doc.lastChild.type === nodes.paragraph ? doc : doc.copy(doc.content.addToEnd(nodes.paragraph.create()));
  let firstText = null;
  start.descendants((node, pos) => {
    if (node.isTextblock) firstText = firstText ?? pos + 1;
    return firstText === null;
  });
  const state = EditorState.create({
    doc: start,
    selection: firstText === null ? Selection.atEnd(start) : TextSelection.create(start, firstText),
    plugins: [
      inputRules({ rules: typingRules }),
      keymap({
        "Mod-b": toggleMark(marks.strong),
        "Mod-i": toggleMark(marks.em),
        "Mod-u": toggleTag("u"),
        ...Object.fromEntries([2, 3, 4, 5, 6].map((level) => [`Mod-Alt-${level}`, setBlocks(nodes.heading, () => ({ level }))])),
        "Mod-Alt-0": setBlocks(nodes.paragraph),
        "Mod-k": command((view) => ui.editLink(view)),
        "Mod-z": undo,
        "Shift-Mod-z": redo,
        "Mod-y": redo,
        "Shift-Enter": insertLineBreak,
        Enter: chainCommands(openItem, enterInList, enterInQuote),
        Backspace: chainCommands(undoInputRule, backspaceAtStart, backspaceInQuote),
        Delete: deleteInQuote,
        Tab: chainCommands(nextCell, (current, dispatch) => current.selection.$from.parent.type === nodes.list_item && changeIndent(1)(current, dispatch)),
        "Shift-Tab": chainCommands(goToNextCell(-1), changeIndent(-1)),
      }),
      keymap(baseKeymap),
      history(),
      gapCursor(),
      dropCursor({ color: "#25422d", width: 2 }),
      tableEditing(),
      sourcesPlugin(),
      quotesPlugin(),
      issuesPlugin(),
      findPlugin(),
      lastLinePlugin(),
    ],
  });
  const view = new EditorView(place, {
    state,
    nodeViews: nodeViews(ui),
    attributes: { class: "wbe-ve-text", role: "textbox", "aria-multiline": "true", "aria-label": label, spellcheck: "true" },
    handlePaste: (editor, event) => handlePaste(editor, event, ui),
    handleTextInput,
    clipboardTextSerializer: copyAsWikitext,
    handleClickOn(view, pos, node, nodePos, event, direct) {
      if (!direct || !canOpen(node) || event.target.closest?.("button")) return false;
      ui.editItem(view, nodePos, node);
      return true;
    },
    dispatchTransaction(tr) {
      this.updateState(this.state.apply(tr));
      ui.onChange(this, tr.docChanged);
    },
  });
  view.dom.wbeFocus = () => view.focus();
  return view;
}

export { redo, undo };
