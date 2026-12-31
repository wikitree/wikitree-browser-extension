/* The visual editor's Find and Replace bar, under its toolbar. What it finds and replaces is in find.js. */
import { NodeSelection, TextSelection } from "prosemirror-state";
import { compileSearch } from "../find_and_replace/find_and_replace_engine";
import { findInDocument, findKey, isFrom, replaceInDocument, sourceReader } from "./find";
import { el } from "./nodeViews";
import { sourcesKey } from "./editorSetup";

const HINTS = {
  text: "",
  wildcards: "? is any one character, # is any one digit, and * is any characters. 18## finds 1800 to 1899.",
  regex: "A JavaScript regular expression. In the replacement, $1 puts back the first group.",
};
const isMac = /Mac|iP(?:hone|ad)/.test(navigator.platform);
export const findKeys = isMac ? "⌘⇧F" : "Ctrl+Shift+F";
export const isFindKey = (event) => event.key.toLowerCase() === "f" && event.shiftKey && !event.altKey && (isMac ? event.metaKey : event.ctrlKey);

/** @param {() => EditorView} getView */
export function createFindBar(getView) {
  let search = null;
  let matches = [];
  let elsewhere = 0;
  let current = -1;
  let anchor = { pos: 0 };
  let timer;
  let readSource = sourceReader();

  const input = (label) => el("input", { type: "text", class: "wbe-ve-find-text", placeholder: label, "aria-label": label, spellcheck: "false", autocomplete: "off" });
  const find = input("Find");
  const replacement = input("Replace with");
  const count = el("span", { class: "wbe-ve-find-count", role: "status" });
  const info = el("div", { class: "wbe-ve-find-info", role: "status", hidden: true });
  const mode = el(
    "select",
    { class: "wbe-ve-style wbe-ve-find-mode", "aria-label": "How to search", title: "How to search" },
    el("option", { value: "text" }, "Text as typed"),
    el("option", { value: "wildcards" }, "Wildcards"),
    el("option", { value: "regex" }, "Regex")
  );
  const tick = (label) => {
    const box = el("input", { type: "checkbox" });
    return { box, dom: el("label", { class: "wbe-ve-find-tick" }, box, ` ${label}`) };
  };
  const matchCase = tick("Match case");
  const wholeWord = tick("Whole words");
  const button = (label, title, run) => el("button", { type: "button", class: "wbe-ve-tool", title, "aria-label": title, onclick: run }, label);
  const previous = button("▲", "Previous match (Shift+Enter)", () => step(-1));
  const next = button("▼", "Next match (Enter)", () => step(1));
  const one = button("Replace", "Replace this match and go to the next (Enter in the box)", replaceOne);
  const all = button("Replace all", `Replace every match (${isMac ? "⌘" : "Ctrl+"}Enter)`, replaceAll);
  const group = (...items) => el("div", { class: "wbe-ve-group" }, items);
  const dom = el(
    "div",
    { class: "wbe-ve-toolbar wbe-ve-findbar", role: "search", "aria-label": "Find and replace", hidden: true },
    group(find, count, previous, next),
    group(replacement, one, all),
    group(mode, matchCase.dom, wholeWord.dom),
    el("span", { class: "wbe-ve-spacer" }),
    button("×", "Close (Esc)", close),
    info
  );

  function tell(text) {
    info.textContent = text;
    info.hidden = !text;
  }

  /** Words on either side of a match in a source, which can't be seen in the text. */
  function quoteSource(view, { from, inside }) {
    const { start, end } = inside.found;
    const text = inside.text.replace(/\uFFFC/g, "…");
    const number = sourcesKey.getState(view.state).sources.at.get(from)?.number;
    return `In source ${number}: ${start > 50 ? "…" : ""}${text.slice(Math.max(0, start - 50), start)}“${text.slice(start, end)}”${text.slice(end, end + 70)}${text.length > end + 70 ? "…" : ""}`;
  }

  function describe(message = "") {
    const view = getView();
    const match = matches[current];
    const isWrong = Boolean(search?.error);
    count.textContent = !search || isWrong ? "" : matches.length ? `${current + 1} of ${matches.length}` : "None";
    find.setAttribute("aria-invalid", String(isWrong));
    previous.disabled = next.disabled = !matches.length;
    one.disabled = !match || match.isFixed;
    all.disabled = !matches.some(({ isFixed }) => !isFixed);
    const parts = [message];
    if (isWrong) parts.push(`That isn't a regular expression yet: ${search.error}.`);
    else if (!search) parts.push(HINTS[mode.value]);
    else {
      if (match?.inside) parts.push(quoteSource(view, match));
      if (match?.isFixed) parts.push("This has a source or something else that isn't words in the middle of it, so it can't be replaced.");
      if (elsewhere) parts.push(`${elsewhere} more in stickers, categories or wikitext: click one of those to change it.`);
    }
    tell(parts.filter(Boolean).join(" · "));
  }

  function show(message, { move = true } = {}) {
    const view = getView();
    const { tr } = view.state;
    const match = matches[current];
    if (match && move) {
      tr.setSelection(match.inside ? NodeSelection.create(tr.doc, match.from) : TextSelection.create(tr.doc, match.from, match.to));
    }
    view.dispatch(tr.setMeta(findKey, { matches, current }).setMeta("addToHistory", false));
    describe(message);
    if (!match || !move) return;
    const place = view.dom.querySelector(".wbe-ve-found-current");
    const area = view.dom.closest(".wbe-ve-scroll").getBoundingClientRect();
    const at = place?.getBoundingClientRect();
    if (at && (at.top < area.top + 20 || at.bottom > area.bottom - 20)) place.scrollIntoView({ block: "center" });
  }

  function look(message, options) {
    clearTimeout(timer);
    timer = null;
    search = compileSearch({ find: find.value, mode: mode.value, matchCase: matchCase.box.checked, wholeWord: wholeWord.box.checked });
    ({ matches, elsewhere } = findInDocument(getView().state.doc, search, readSource));
    current = matches.findIndex((match) => isFrom(match, anchor));
    if (current < 0 && matches.length) current = 0;
    show(message, options);
  }

  // Typing and pressing Enter at once uses what was typed
  const catchUp = () => timer && look();

  function step(by) {
    catchUp();
    if (!matches.length) return;
    current = (current + by + matches.length) % matches.length;
    anchor = { pos: matches[current].from, inside: matches[current].inside?.from };
    show();
  }

  function replaceOne() {
    catchUp();
    const match = matches[current];
    if (!match || match.isFixed) return;
    const view = getView();
    const { tr, next: after } = replaceInDocument(view.state, [match], replacement.value, search, readSource);
    if (!tr) {
      describe("That can't be put here.");
      return;
    }
    view.dispatch(tr);
    anchor = after;
    look();
  }

  function replaceAll() {
    catchUp();
    if (!matches.length) return;
    const view = getView();
    const { tr, count: done } = replaceInDocument(view.state, matches, replacement.value, search, readSource);
    const left = matches.length - done;
    if (tr) view.dispatch(tr);
    look(`${done} replaced.${left ? ` ${left} couldn't be.` : ""}${done ? " Undo puts them back." : ""}`, { move: false });
  }

  function open() {
    const { state } = getView();
    const { $from, $to, from, to } = state.selection;
    if (dom.hidden) readSource = sourceReader();
    const isWords = $from.parent.inlineContent && $from.sameParent($to) && to > from && !(state.selection instanceof NodeSelection);
    const words = isWords ? state.doc.textBetween(from, to) : "";
    // The words selected are what to find, unless they're what was just found
    if (words && words.length < 200 && !(matches[current]?.from === from && matches[current]?.to === to)) {
      find.value = words;
      mode.value = "text";
    }
    anchor = { pos: from };
    dom.hidden = false;
    look("", { move: Boolean(find.value) });
    find.focus();
    find.select();
  }

  function close() {
    clearTimeout(timer);
    timer = null;
    dom.hidden = true;
    matches = [];
    current = -1;
    show("", { move: false });
    getView().focus();
  }

  const soon = () => {
    clearTimeout(timer);
    timer = setTimeout(look, 150);
  };
  find.addEventListener("input", soon);
  for (const control of [mode, matchCase.box, wholeWord.box]) control.addEventListener("change", () => look());
  dom.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close();
    } else if (event.key === "Enter" && !event.isComposing && [find, replacement].includes(event.target)) {
      event.preventDefault();
      if (event.metaKey || event.ctrlKey) replaceAll();
      else if (event.target === replacement && !event.shiftKey) replaceOne();
      else step(event.shiftKey ? -1 : 1);
    }
  });

  return {
    dom,
    open,
    close,
    isOpen: () => !dom.hidden,
    /** The text was changed while the bar is open. */
    changed() {
      if (dom.hidden) return;
      clearTimeout(timer);
      timer = setTimeout(() => look("", { move: false }), 300);
    },
    destroy: () => clearTimeout(timer),
  };
}
