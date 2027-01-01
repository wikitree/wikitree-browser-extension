/** @jest-environment jsdom */
import { undo } from "prosemirror-history";
import { NodeSelection, TextSelection } from "prosemirror-state";
import { setExpansions } from "../text_expander/expansions";
import { readWikitext, writeWikitext } from "./converter";
import { createEditor } from "./editorSetup";

const EXPANSIONS = {
  wt: ["WikiTree"],
  rn: ["== Research Notes =="],
  cen: ["<ref>1880 census</ref>"],
  ref: ["<ref>^</ref>", "^"],
  link: ["[[^]]", "^"],
  cem: ["[[Space:^|the cemetery]]", "^"],
  it: ["''^''", "^"],
  born: ["He was born in ^ in Ohio.", "^"],
  two: ["One line.\n\nAnother line."],
  li: ["* one\n* two"],
  secs: ["== Notes ==\n^\n\n== Sources ==", "^"],
  odd: ['{| class="^"\n| a\n|}', "^"],
};
let view;
let origins;
let ui;
beforeAll(() => {
  Range.prototype.getClientRects = () => [];
  Range.prototype.getBoundingClientRect = () => ({ top: 0, bottom: 0, left: 0, right: 0 });
});
beforeEach(() => {
  setExpansions((abbr) => {
    if (!(abbr in EXPANSIONS)) return null;
    const [text, mark] = EXPANSIONS[abbr];
    const at = mark ? text.indexOf(mark) : -1;
    return at === -1 ? { text, cursorOffset: text.length, hasPlaceholder: false } : { text: text.replace(mark, ""), cursorOffset: at, hasPlaceholder: true };
  });
});
afterEach(() => {
  view.destroy();
  setExpansions(null);
});

function open(text) {
  const read = readWikitext(text);
  origins = read.origins;
  const place = document.createElement("div");
  document.body.replaceChildren(place);
  ui = { onChange: () => {}, editItem: jest.fn(), editLink: jest.fn() };
  view = createEditor(place, read.doc, ui, { origins });
  let at = null;
  view.state.doc.descendants((node, pos) => {
    if (node.isText && node.text.includes("|")) at = pos + node.text.indexOf("|");
  });
  const { tr } = view.state;
  view.dispatch(tr.setSelection(TextSelection.create(tr.doc, at)).delete(at, at + 1));
}
function type(text) {
  for (const letter of text) {
    const { from, to } = view.state.selection;
    if (!view.someProp("handleTextInput", (run) => run(view, from, to, letter))) view.dispatch(view.state.tr.insertText(letter));
  }
}
const text = () => writeWikitext(view.state.doc, origins);

test.each([
  ["a word", "on wt now", "See |.", "See on WikiTree now."],
  ["no abbreviation", "cwt now", "See |.", "See cwt now."],
  ["in italics", "wt now", "''See |it''", "''See WikiTree nowit''"],
  ["after typed apostrophes", "''wt'' now", "See |", "See ''WikiTree'' now"],
  ["a source", "cen then", "Here.|", "Here.cen then"],
  ["a source, as a word", " cen then", "Here.|", "Here. <ref>1880 census</ref> then"],
  ["a heading, on an empty line", "rn  x", "|", "== Research Notes x =="],
  ["the cursor in the words", "born 1850", "|", "He was born in 1850 in Ohio."],
  ["the cursor in italics", "it Ann", "See | now", "See ''Ann'' now"],
  ["two paragraphs", "two x", "|", "One line.\n\nAnother line.x"],
  ["the cursor under a heading", "secs x", "|", "== Notes ==\nx\n\n== Sources =="],
])("%s", (name, keys, start, result) => {
  open(start);
  type(keys);
  expect(text().trim()).toBe(result);
  expect(text()).not.toContain("\uE000");
});

test("a heading in the middle of a page", () => {
  open("== Biography ==\nHe was. |\n\n== Sources ==\n<references />");
  type("rn ");
  expect(text()).toMatch(/He was\.\s+== Research Notes ==\s+== Sources ==/);
  expect(view.state.selection.$from.parent.textContent).toBe("Research Notes");
});

test("a list", () => {
  open("|");
  type("li x");
  expect(text().trim()).toBe("* one\n* twox");
});

test("a source to fill in opens its box", () => {
  open("Here. | now");
  type("ref ");
  expect(ui.editItem).toHaveBeenCalledTimes(1);
  const [, pos, node] = ui.editItem.mock.calls[0];
  expect(node.attrs).toMatchObject({ kind: "ref", raw: "<ref></ref>" });
  expect(view.state.doc.nodeAt(pos)).toBe(node);
  expect(view.state.selection).toBeInstanceOf(NodeSelection);
});

test("a link to fill in opens its box", () => {
  open("See | now");
  type("link ");
  expect(ui.editLink).toHaveBeenCalledTimes(1);
  expect(text()).toBe("See  now");
  open("See | now");
  type("cem ");
  expect(ui.editLink).toHaveBeenCalledTimes(1);
  expect(text()).toBe("See [[Space:|the cemetery]] now");
});

test("a cursor that can't be anywhere is left out", () => {
  open("|");
  type("odd ");
  expect(text()).toContain('{| class=""');
  expect(text()).not.toContain("\uE000");
});

test("nothing when Text Expander is off, and undo brings the abbreviation back", () => {
  open("See |.");
  type("wt");
  type(" ");
  undo(view.state, view.dispatch);
  expect(text()).not.toContain("WikiTree");
  setExpansions(null);
  open("See |.");
  type("wt ");
  expect(text()).toBe("See wt .");
});
