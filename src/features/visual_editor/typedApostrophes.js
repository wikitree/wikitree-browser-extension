/*
Whatever is typed as wikitext and still has to be closed, and the note about it. This file has the apostrophes; for <ref> and
other tags, see typedTags.js.

Bold and italics typed as WikiTree's apostrophes: '' is italics, ''' bold and ''''' both. They stay in the text as they were
typed (a wiki_inline of the kind "unclosed"), and everything after them on the line is shown in that style. When the same
apostrophes are typed again somewhere on the line, both go and only the words between them have it. Any that are never closed
are written closed at the end of the line (see closeAtLineEnd in converter.js), which is where WikiTree ends them too.

The second apostrophe already means italics, before anyone knows whether there's a third. So the apostrophes typed one after
another (a "run") are counted, and each new one takes back what the last one did.
*/
import { toggleMark } from "prosemirror-commands";
import { EditorState, Plugin, PluginKey, TextSelection } from "prosemirror-state";
import { Decoration, DecorationSet } from "prosemirror-view";
import { closingOf, openedBy, readOpen, stylesIn, stylesOfQuotes } from "./converter";
import { el } from "./nodeViews";
import { schema } from "./schema";

const { nodes, marks } = schema;
const key = new PluginKey("typedApostrophes");

export const marksAt = (state) => state.storedMarks || state.selection.$from.marks();
const has = (set, name) => Boolean(marks[name].isInSet(set));
const openersOf = (node) => (node.attrs.kind === "unclosed" ? openedBy(node.attrs.raw) : []);

/** The line with the cursor, as {node, pos}: a paragraph can have several, with line breaks between them. */
export function lineAround($pos) {
  let line = [];
  let isPast = false;
  $pos.parent.forEach((node, offset) => {
    if (isPast) return;
    const pos = $pos.start() + offset;
    if (node.type !== nodes.soft_break) line.push({ node, pos });
    else if (pos < $pos.pos) line = [];
    else isPast = true;
  });
  return line;
}

/** What's still open at a position, outermost first, as {name, tag, mark or isHolder, node, pos}. */
export function openAt(doc, at) {
  const line = lineAround(doc.resolve(at));
  const { before, end } = readOpen(line.map(({ node }) => node));
  const next = line.findIndex(({ node, pos }) => pos + node.nodeSize > at);
  return (next === -1 ? end : before[next]).map((one) => ({ ...one, ...line[one.index] }));
}

/** Where something that's open ends if nobody closes it. */
function endOf(doc, { pos }) {
  const line = lineAround(doc.resolve(pos + 1));
  const from = line.findIndex((other) => other.pos === pos);
  const { on } = readOpen(line.map(({ node }) => node));
  let last = from;
  while (on[last + 1]?.some(({ index }) => index === from)) last++;
  return line[last].pos + line[last].node.nodeSize;
}

/** What switched a style on before this position. */
const openBefore = (doc, at, name) => stylesIn(openAt(doc, at)).find((one) => one.name === name);

/** The apostrophes or tag after this position that can be the other end, because they switched the same style on. */
function openAfter(doc, at, name) {
  for (const { node, pos } of lineAround(doc.resolve(at))) {
    if (pos < at) continue;
    const opened = openersOf(node);
    if (node.attrs.kind === "ref" || opened[0]?.isHolder) return null;
    if (opened.some((one) => one.name === name)) return { node, pos };
  }
  return null;
}

/** Takes a style off some apostrophes that are still open: ''''' becomes ''' once the italics are closed. */
function dropStyle(tr, { node, pos }, name) {
  const left = openersOf(node).find((other) => other.name !== name);
  if (left) tr.setNodeMarkup(pos, null, { ...node.attrs, raw: left.name === "em" ? "''" : "'''" });
  else tr.delete(pos, pos + node.nodeSize);
}

/** Closes a style that's open before this position. */
export function closeStyle(tr, open, at) {
  tr.addMark(open.pos + open.node.nodeSize, at, open.mark);
  dropStyle(tr, open, open.name);
}

/** Ends bold or italics that were there already: what's left of them, from this position, isn't any more. */
function endAt(tr, name, at) {
  let end = at;
  for (const { node, pos } of lineAround(tr.doc.resolve(at))) {
    if (pos + node.nodeSize <= at) continue;
    if (!has(node.marks, name)) break;
    end = pos + node.nodeSize;
  }
  if (end > at) tr.removeMark(at, end, marks[name]);
}

/** Whether a style (em, strong, or a tag such as u) is on where the selection starts, because of something that isn't closed yet. */
export const isOpenAt = (state, name) => Boolean(state.selection.$from.parent.inlineContent && openBefore(state.doc, state.selection.from, name));

/** For the B, I and U buttons: ends a style that something typed started. With words selected, only those lose it. */
export function endOpen(state, dispatch, name) {
  if (!isOpenAt(state, name)) return false;
  if (!dispatch) return true;
  const { from, empty } = state.selection;
  const { tr } = state;
  const open = openBefore(tr.doc, from, name);
  closeStyle(tr, open, empty ? from : endOf(tr.doc, open));
  if (empty) tr.setStoredMarks(open.mark.removeFromSet(marksAt(state)));
  else tr.removeMark(tr.selection.from, tr.selection.to, open.mark);
  dispatch(tr.scrollIntoView());
  return true;
}

/** The B and I buttons. */
export const toggleStyle = (type) => (state, dispatch) => endOpen(state, dispatch, type.name) || toggleMark(type)(state, dispatch);

/** Takes the styles that aren't closed yet off the selection. What's around it stays as it is. */
export function clearOpen(tr) {
  const isInText = tr.selection.$from.parent.inlineContent;
  for (let open; isInText && (open = stylesIn(openAt(tr.doc, tr.selection.from)).pop()); ) closeStyle(tr, open, endOf(tr.doc, open));
  const found = [];
  tr.doc.nodesBetween(tr.selection.from, tr.selection.to, (node, pos) => {
    if (openersOf(node)[0]?.mark) found.unshift(pos);
  });
  found.forEach((pos) => tr.delete(pos, pos + 1));
  return tr;
}

/** Runs a command on the document as it is after a transaction, and adds what it does to that transaction. */
export function runAfter(tr, run) {
  return run(EditorState.create({ doc: tr.doc, selection: tr.selection }), (next) => {
    next.steps.forEach((step) => tr.step(step));
    tr.setSelection(next.selection.getBookmark().resolve(tr.doc));
  });
}

/**
 * Enter, with what it does as the command: bold, italics and the like end with the line, as they have to in wikitext, and
 * go on in the next one. Not after a heading, and not in a <ref> that isn't closed yet, which ends with the line.
 */
export const splitInStyle = (split) => (state, dispatch) => {
  const { $from } = state.selection;
  const isText = state.selection instanceof TextSelection && $from.parent.inlineContent && $from.parent.type !== nodes.heading;
  const open = isText ? openAt(state.doc, $from.pos) : [];
  if (!dispatch || !isText || open.some(({ isHolder }) => isHolder)) return split(state, dispatch);
  const { tr } = state;
  let on = marksAt(state).filter(({ type }) => [marks.em, marks.strong, marks.html].includes(type));
  open.forEach(({ mark }) => (on = mark.addToSet(on)));
  for (let one; (one = openAt(tr.doc, tr.selection.from).pop()); ) closeStyle(tr, one, endOf(tr.doc, one));
  if (!runAfter(tr, split)) return false;
  dispatch((on.length ? tr.setStoredMarks(on) : tr).scrollIntoView());
  return true;
};

/** Shows the text after the apostrophes or tag as it's going to be. */
function drawOpen(doc) {
  const found = [];
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return !node.isAtom;
    const { on } = readOpen(node.children);
    node.forEach((child, offset, index) => {
      const open = on[index];
      if (!open.length || child.attrs.kind === "unclosed") return;
      const from = pos + 1 + offset;
      const add = (attrs) => found.push(Decoration.inline(from, from + child.nodeSize, attrs));
      if (open.some(({ isHolder }) => isHolder)) add({ class: "wbe-ve-typed-inside" });
      stylesIn(open).forEach(({ name, mark }) => {
        if (mark.type !== marks.html) add({ class: `wbe-ve-typed-${name}` });
        else add({ nodeName: marks.html.spec.toDOM(mark)[0], class: "wbe-ve-html" });
      });
    });
    return false;
  });
  return DecorationSet.create(doc, found);
}

/**
 * Closes '' or ''' that were in the biography already and never closed, which are shown as they are.
 * @returns {boolean} false if these apostrophes don't make the line come out right
 */
function closeOlder(tr, at, count) {
  const found = lineAround(tr.doc.resolve(at))
    .filter(({ node }) => node.attrs.kind === "quote")
    .map(({ node, pos }) => ({ pos, end: pos + node.nodeSize, length: node.attrs.raw.length }));
  if (!found.length) return false;
  const all = [...found, { pos: at, end: at, length: count }].sort((a, b) => a.pos - b.pos);
  const open = {};
  const spans = [];
  for (const { pos, end, length } of all) {
    for (const name of stylesOfQuotes(length)) {
      if (name in open) {
        spans.push({ name, from: open[name], to: pos });
        delete open[name];
      } else open[name] = end;
    }
  }
  if (Object.keys(open).length) return false;
  spans.forEach(({ name, from, to }) => tr.addMark(from, to, marks[name].create()));
  found.reverse().forEach(({ pos, end }) => tr.delete(pos, end));
  return true;
}

/** Makes the run this many apostrophes long. One is only an apostrophe, and ends it. */
function setRun(view, count) {
  const { state } = view;
  const { run: old } = key.getState(state);
  const { tr } = state;
  old?.undo.forEach((step) => tr.step(step));
  // Now there's one apostrophe, at run.pos
  const run = old || { pos: state.selection.from - 1, base: marksAt(state) };
  const { pos, base } = run;
  if (count === 1) {
    tr.setSelection(TextSelection.create(tr.doc, pos + 1)).setStoredMarks(base);
    view.dispatch(tr.setMeta(key, { run: null }));
    return;
  }
  const before = tr.steps.length;
  const isOn = (name) => has(base, name) || Boolean(openBefore(tr.doc, pos, name));
  // Four are an apostrophe and bold. So are three after a word in italics, where it's the end of ''the dogs'''
  const isAfterWord = /\S/.test(tr.doc.textBetween(Math.max(tr.doc.resolve(pos).start(), pos - 1), pos, "", " "));
  const isPossessive = count === 3 && isOn("em") && !isOn("strong") && isAfterWord;
  const length = count === 4 ? 3 : count;
  const styles = isPossessive ? ["em"] : stylesOfQuotes(length);
  const isAnyOn = styles.some(isOn);
  let at = pos + 1;
  if (count !== 4 && !isPossessive) tr.delete(pos, at--);
  const change = (make) => {
    const from = tr.steps.length;
    const result = make();
    at = tr.mapping.slice(from).map(at);
    return result;
  };
  let set = base;
  if (isAnyOn || !change(() => closeOlder(tr, at, length))) {
    const opening = styles.filter((name) => {
      const open = openBefore(tr.doc, at, name);
      const later = !open && !has(base, name) && openAfter(tr.doc, at, name);
      if (open) change(() => closeStyle(tr, open, at));
      else if (has(base, name)) endAt(tr, name, at);
      else if (!later) return true;
      else {
        tr.addMark(at, later.pos, marks[name].create());
        dropStyle(tr, later, name);
      }
      set = later ? marks[name].create().addToSet(set) : marks[name].removeFromSet(set);
      return false;
    });
    if (opening.length) {
      const raw = "'".repeat(opening.length === 2 ? 5 : opening[0] === "em" ? 2 : 3);
      tr.insert(at, nodes.wiki_inline.create({ kind: "unclosed", raw }, null, set));
      at++;
    }
  }
  const undo = tr.steps
    .slice(before)
    .map((step, index) => step.invert(tr.docs[before + index]))
    .reverse();
  tr.setSelection(TextSelection.create(tr.doc, at));
  tr.setStoredMarks(set).setMeta(key, { run: { ...run, count, undo } });
  view.dispatch(tr.scrollIntoView());
}

function typeApostrophe(view) {
  const { state } = view;
  const { run } = key.getState(state);
  const { $from } = state.selection;
  const isSecond = !run && $from.nodeBefore?.isText && $from.nodeBefore.text.endsWith("'");
  if (run?.count < 5 || isSecond) setRun(view, run ? run.count + 1 : 2);
  else view.dispatch(state.tr.insertText("'").scrollIntoView());
}

/** On some keyboards ' waits for the next key, to make é and so on, and the browser puts it in the text itself. */
function readComposed(view, before) {
  const { state } = view;
  const { empty, from, $from } = state.selection;
  if (!empty || !$from.parent.inlineContent) return;
  const start = before.run && before.at <= from ? before.at : $from.start();
  const [typed] = state.doc.textBetween(start, from, "\n", "\n").match(/'*$/);
  const isMore = before.run && typed.length && typed.length === from - before.at;
  if (!isMore && (typed.length < 2 || typed.length > 5)) return;
  const tr = state.tr.delete(from - typed.length + (isMore ? 0 : 1), from);
  if (isMore) tr.setStoredMarks(before.marks).setMeta(key, { run: before.run });
  view.dispatch(tr);
  for (let left = typed.length - (isMore ? 0 : 1); left > 0; left--) typeApostrophe(view);
}

const HOLDS = {
  ref: ["is the source", "the source"],
  nowiki: ["is shown just as it's typed", "that"],
  "!--": ["is a hidden note", "the note"],
};

/** The note about what's open at the cursor, or on its line: the innermost, which is the next to close. */
function describe(state) {
  const { $head } = state.selection;
  if (!$head.parent.inlineContent) return "";
  const here = openAt(state.doc, $head.pos);
  const open = here.length ? here : lineAround($head).flatMap(({ node }) => openersOf(node));
  if (!open.length) return "";
  const { tag } = open[open.length - 1];
  if (tag !== "'") {
    const [is, what] = HOLDS[tag] || ["is inside it", "it"];
    return `Everything after ${tag === "!--" ? "<!--" : `<${tag}>`} ${is}, to the end of the line. Type ${closingOf(tag)} where ${what} should stop.`;
  }
  const on = new Set(open.slice(open.map((one) => one.tag !== "'").lastIndexOf(true) + 1).map(({ name }) => name));
  const [number, how, what] = on.size === 2 ? ["five", "bold and in italics", "that"] : on.has("em") ? ["two", "in italics", "the italics"] : ["three", "bold", "the bold"];
  return `Everything after the ${number} apostrophes is ${how}, to the end of the line. Type ${number} more where ${what} should stop.`;
}

export const typedApostrophes = () => {
  let before = { run: null };
  return new Plugin({
    key,
    state: {
      init: (config, { doc }) => ({ run: null, styles: drawOpen(doc) }),
      apply(tr, value, old, state) {
        const styles = tr.docChanged ? drawOpen(state.doc) : value.styles;
        const set = tr.getMeta(key);
        if (set) return { ...set, styles };
        return tr.docChanged || tr.selectionSet || tr.storedMarksSet ? { run: null, styles } : value;
      },
    },
    props: {
      decorations: (state) => key.getState(state).styles,
      handleTextInput(view, from, to, text) {
        const { selection } = view.state;
        if (view.composing || !/^'+$/.test(text) || from !== to || !selection.empty || selection.from !== from) return false;
        for (let left = text.length; left > 0; left--) typeApostrophe(view);
        return true;
      },
      handleKeyDown(view, event) {
        const { run } = key.getState(view.state);
        if (!run || event.key !== "Backspace" || event.ctrlKey || event.metaKey || event.altKey) return false;
        setRun(view, run.count - 1);
        return true;
      },
      handleDOMEvents: {
        compositionstart(view) {
          before = { ...key.getState(view.state), at: view.state.selection.from, marks: marksAt(view.state) };
          return false;
        },
        compositionend(view) {
          setTimeout(() => view.isDestroyed || readComposed(view, before));
          return false;
        },
      },
    },
    view(editor) {
      const note = el("div", { class: "wbe-ve-typing", role: "status" });
      editor.dom.after(note);
      return {
        update({ state }) {
          const text = describe(state);
          if (note.textContent !== text) note.replaceChildren(text ? el("span", {}, text) : "");
        },
        destroy: () => note.remove(),
      };
    },
  });
};
