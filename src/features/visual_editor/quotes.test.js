import { EditorState, TextSelection } from "prosemirror-state";
import { readWikitext, writeWikitext } from "./converter";
import { findIssues } from "./checks";
import { backspaceInQuote, deleteInQuote, enterInQuote, findQuotes, quotesPlugin, toggleQuote } from "./quotes";

const TEXT = "== Biography ==\nBefore.\n\nFirst words.\n\nSecond words.\n\nAfter.\n\n== Sources ==\n<references />\n";

function open(text) {
  const { doc, origins, exact } = readWikitext(text);
  expect(exact).toBe(true);
  let state = EditorState.create({ doc, plugins: [quotesPlugin()] });
  const find = (words) => {
    let found = null;
    state.doc.descendants((node, pos) => {
      if (node.isText && node.text.includes(words)) found = pos + node.text.indexOf(words);
    });
    return found;
  };
  return {
    select(from, to = from) {
      state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, find(from), find(to) + to.length)));
    },
    cursor(words, atEnd) {
      state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, find(words) + (atEnd ? words.length : 0))));
    },
    run: (command) => command(state, (tr) => (state = state.apply(tr))),
    type: (words) => (state = state.apply(state.tr.insertText(words))),
    split: () => (state = state.apply(state.tr.split(state.selection.from))),
    text: () => writeWikitext(state.doc, origins),
    issues: () => findIssues(state.doc).map(({ message }) => message),
    quoted: () => {
      const shown = [];
      state.doc.forEach((node, pos) => {
        if (state.plugins[0].getState(state).find(pos, pos + node.nodeSize).some((found) => found.from === pos)) shown.push(node.textContent);
      });
      return shown;
    },
    quotes: () => findQuotes(state.doc).length,
  };
}

const QUOTED = TEXT.replace("Before.\n\nFirst words.\n\nSecond words.\n\nAfter", "Before.\n<blockquote>\nFirst words.\n\nSecond words.\n</blockquote>\nAfter");

test("paragraphs become a quotation, and go back exactly", () => {
  const editor = open(TEXT);
  editor.select("First words.", "Second words.");
  expect(editor.run(toggleQuote)).toBe(true);
  expect(editor.text()).toBe(QUOTED);
  expect(editor.quoted()).toEqual(["First words.", "Second words."]);
  expect(editor.issues()).toEqual([]);
  editor.run(toggleQuote);
  expect(editor.text()).toBe(TEXT);
});

test("a saved quotation is shown as one, and can be undone", () => {
  const editor = open(QUOTED);
  expect(editor.quoted()).toEqual(["First words.", "Second words."]);
  editor.cursor("First");
  editor.run(toggleQuote);
  expect(editor.text()).not.toContain("blockquote");
});

test.each([
  ["on one line", "A\n\n<blockquote>One line</blockquote>\n\nB\n", ["One line"]],
  ["with the tags around the words", "A\n\n<blockquote>One\n\nTwo</blockquote>\n\nB\n", ["One", "Two"]],
  ["with a style", '<blockquote style="color:red">\nOne\n</blockquote>\n', ["One"]],
  ["never closed", "<blockquote>\nOne\n", []],
])("quotation %s", (name, text, quoted) => {
  expect(open(text).quoted()).toEqual(quoted);
});

test("a heading can't be in one, nor can one be put across another", () => {
  const editor = open(QUOTED);
  editor.select("Biography", "Before.");
  expect(editor.run(toggleQuote)).toBe(false);
  editor.select("Before.", "First words.");
  expect(editor.run(toggleQuote)).toBe(false);
});

test("Enter on an empty last line leaves it", () => {
  const editor = open(QUOTED);
  editor.cursor("Second words.", true);
  editor.split();
  expect(editor.run(enterInQuote)).toBe(true);
  editor.type("Outside.");
  expect(editor.quoted()).toEqual(["First words.", "Second words."]);
  expect(editor.text()).toContain("</blockquote>\nOutside.");
});

test("Backspace and Delete never leave half of it", () => {
  let editor = open(QUOTED);
  editor.cursor("First");
  editor.run(backspaceInQuote);
  expect(editor.quotes()).toBe(0);
  expect(editor.text()).not.toContain("blockquote");
  editor = open(QUOTED);
  editor.cursor("After");
  editor.run(backspaceInQuote);
  editor.type("!");
  expect(editor.text()).toContain("Second words.!\n</blockquote>");
  editor.cursor("Before.", true);
  editor.run(deleteInQuote);
  editor.type("X");
  expect(editor.text()).toContain("<blockquote>\nXFirst");
  editor = open("<blockquote>One</blockquote>\n");
  editor.cursor("One");
  editor.run(backspaceInQuote);
  expect(editor.text()).toBe("One\n");
});
