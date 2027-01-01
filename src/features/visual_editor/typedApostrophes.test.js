/** @jest-environment jsdom */
import { EditorState, TextSelection } from "prosemirror-state";
import { baseKeymap } from "prosemirror-commands";
import { history, undo } from "prosemirror-history";
import { keymap } from "prosemirror-keymap";
import { EditorView } from "prosemirror-view";
import { readWikitext, writeWikitext } from "./converter";
import { clearFormatting, newLine } from "./editorSetup";
import { schema } from "./schema";
import { isOpenAt, splitInStyle, toggleStyle, typedApostrophes } from "./typedApostrophes";

let view;
let origins;
beforeAll(() => {
  Range.prototype.getClientRects = () => [];
  Range.prototype.getBoundingClientRect = () => ({ top: 0, bottom: 0, left: 0, right: 0 });
});
afterEach(() => view.destroy());

/** An editor with this wikitext and the cursor where | is. */
function open(text) {
  const read = readWikitext(text);
  origins = read.origins;
  const place = document.createElement("div");
  document.body.replaceChildren(place);
  view = new EditorView(place, { state: EditorState.create({ doc: read.doc, plugins: [typedApostrophes(), history(), keymap({ Enter: splitInStyle(newLine) }), keymap(baseKeymap)] }) });
  let at = null;
  view.state.doc.descendants((node, pos) => {
    if (node.isText && node.text.includes("|")) at = pos + node.text.indexOf("|");
  });
  const { tr } = view.state;
  view.dispatch(tr.setSelection(TextSelection.create(tr.doc, at)).delete(at, at + 1));
}
const press = (name) => view.someProp("handleKeyDown", (run) => run(view, new KeyboardEvent("keydown", { key: name })));
function type(text) {
  for (const letter of text) {
    const { from, to } = view.state.selection;
    if (letter === "\n") press("Enter");
    else if (letter === "<") press("Backspace") || view.dispatch(view.state.tr.delete(from - 1, from));
    else if (!view.someProp("handleTextInput", (run) => run(view, from, to, letter))) view.dispatch(view.state.tr.insertText(letter));
  }
}
const text = () => writeWikitext(view.state.doc, origins);
const inStyle = (name) => [...view.dom.querySelectorAll(`.wbe-ve-typed-${name}`)].map((part) => part.textContent).join("");
const moveTo = (words) => view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, placeOf(words))));
function placeOf(words) {
  let at = null;
  view.state.doc.descendants((node, pos) => {
    if (at === null && node.isText && node.text.includes(words)) at = pos + node.text.indexOf(words);
  });
  return at;
}
const note = () => document.querySelector(".wbe-ve-typing").textContent;
const typed = (keys, start = "He |.") => {
  open(start);
  type(keys);
  return text();
};

describe("typed apostrophes", () => {
  test.each([
    ["italics", "sailed on ''Ann'' home", "He sailed on ''Ann'' home."],
    ["bold", "was '''John''' then", "He was '''John''' then."],
    ["both", "was '''''John''''' then", "He was '''''John''''' then."],
    ["bold in italics", "''a '''b''' c'' d", "He ''a '''b''' c'' d."],
    ["both closed one at a time", "'''''a'' b''' c", "He '''''a'' b''' c."],
    ["an apostrophe in a word", "isn't John's", "He isn't John's."],
    ["an apostrophe at the end of italics", "''the dogs''' tails", "He ''the dogs''' tails."],
  ])("%s", (name, keys, result) => {
    expect(readWikitext(typed(keys)).doc.textContent).toBe(readWikitext(result).doc.textContent);
    expect(readWikitext(text()).doc.eq(readWikitext(text()).doc)).toBe(true);
    if (name !== "an apostrophe at the end of italics") expect(text()).toBe(result);
    else expect(text().replace("&#39;", "'")).toBe(result);
    expect(note()).toBe("");
  });

  test("everything after them on the line has the style, until they're typed again somewhere on it", () => {
    open("He was |a farmer in Ohio.\nThen he left.");
    type("'''");
    expect(inStyle("strong")).toBe("a farmer in Ohio.");
    expect(note()).toBe("Everything after the three apostrophes is bold, to the end of the line. Type three more where the bold should stop.");
    moveTo(" in Ohio");
    expect(inStyle("strong")).toBe("a farmer in Ohio.");
    expect(note()).not.toBe("");
    type("'''");
    expect(inStyle("strong")).toBe("");
    expect(note()).toBe("");
    expect(text()).toBe("He was '''a farmer''' in Ohio.\nThen he left.");
    type(" x");
    expect(text()).toBe("He was '''a farmer''' x in Ohio.\nThen he left.");
  });

  test("shows the apostrophes until then", () => {
    open("He |was.");
    type("'''");
    let raw = "";
    view.state.doc.descendants((node) => {
      if (node.attrs.kind === "unclosed") raw += node.attrs.raw;
    });
    expect(raw).toBe("'''");
  });

  test("closes what's never closed at the end of the line", () => {
    expect(typed("''", "He saw |the Ann.\nThen")).toBe("He saw ''the Ann.''\nThen");
    expect(typed("'''", "a |b '''c''' [[Ohio|Ohio]] ''d''")).toBe("a '''b c [[Ohio|Ohio]] ''d'''''");
    expect(typed("'''", "a|")).toBe("a");
  });

  test("words that were bold already are bold again after it", () => {
    open("a |b c '''d''' e");
    type("'''");
    moveTo(" c");
    type("'''");
    expect(text()).toBe("a '''b''' c '''d''' e");
  });

  test("the other end can be typed first", () => {
    open("a b| c");
    type("'''");
    moveTo("b");
    type("'''");
    expect(text()).toBe("a '''b''' c");
    expect(note()).toBe("");
  });

  test("B ends it too, or takes it off what's selected", () => {
    const { strong } = schema.marks;
    open("a |b c d");
    type("'''");
    moveTo(" c");
    expect(isOpenAt(view.state, "strong")).toBe(true);
    toggleStyle(strong)(view.state, view.dispatch);
    expect(text()).toBe("a '''b''' c d");
    open("a |b c d");
    type("'''");
    const at = placeOf("c");
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, at, at + 1)));
    toggleStyle(strong)(view.state, view.dispatch);
    expect(text()).toBe("a '''b '''c''' d'''");
    expect(isOpenAt(view.state, "strong")).toBe(false);
  });

  test("Plain takes it off what's selected", () => {
    const select = (from, to) => view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, from, to)));
    open("a |b c d");
    type("'''''");
    select(placeOf("c"), placeOf("c") + 1);
    clearFormatting(view.state, view.dispatch);
    expect(text()).toBe("a '''''b '''''c''''' d'''''");
    open("a |b c d");
    type("'''");
    select(1, view.state.doc.content.size - 1);
    clearFormatting(view.state, view.dispatch);
    expect(text()).toBe("a b c d");
    expect(note()).toBe("");
  });

  test("the note follows what's on", () => {
    open("He |.");
    type("''");
    expect(note()).toMatch(/two apostrophes is in italics/);
    type("'");
    expect(note()).toMatch(/three apostrophes is bold/);
    type("''");
    expect(note()).toMatch(/five apostrophes is bold and in italics/);
    type("a''");
    expect(note()).toMatch(/three apostrophes is bold/);
    type("b'''");
    expect(note()).toBe("");
    expect(text()).toBe("He '''''a''b'''.");
  });

  test("Backspace takes back one apostrophe at a time", () => {
    open("He |.");
    type("'''''<<");
    expect(note()).toMatch(/three apostrophes/);
    type("<");
    expect(note()).toMatch(/two apostrophes/);
    type("<");
    expect(note()).toBe("");
    expect(text()).toBe("He '.");
    type("<");
    expect(text()).toBe("He .");
    type("a");
    expect(text()).toBe("He a.");
  });

  test.each([
    ["italics", "saw ''Ann\nthen'' left", "He |", "He saw ''Ann''\n\n''then'' left"],
    ["bold", "saw '''Ann\nthen''' left", "He |", "He saw '''Ann'''\n\n'''then''' left"],
    ["both, closed one at a time", "'''''a\nb'' c\nd''' e", "x|", "x'''''a'''''\n\n'''''b'' c'''\n\n'''d''' e"],
    ["in the middle of a line", "''\nx", "He |was there.", "He\n\n''xwas there.''"],
    ["in a list", "''a\nb'' c", "* x|", "* x''a''\n* ''b'' c"],
    ["out of a list", "''a\n\nb'' c", "* x|", "* x''a''\n''b'' c"],
    ["after they're closed", "''a''\nb", "x|", "x''a''\n\nb"],
    ["not after a heading", "''a\nb", "== x| ==", "== x''a'' ==\nb"],
  ])("a new line closes them and goes on with them: %s", (name, keys, start, result) => {
    expect(typed(keys, start)).toBe(result);
    expect(note()).toBe("");
  });

  test("a new line goes on with the I button too, until it's pressed again", () => {
    open("He |");
    toggleStyle(schema.marks.em)(view.state, view.dispatch);
    type("saw\nthen");
    toggleStyle(schema.marks.em)(view.state, view.dispatch);
    type(" left");
    expect(text()).toBe("He ''saw''\n\n''then'' left");
  });

  test("another line isn't changed by it", () => {
    open("He |was.\n\nThen");
    type("''");
    moveTo("Then");
    expect(note()).toBe("");
    type("a ''b'' ");
    expect(text()).toBe("He ''was.''\n\na ''b'' Then");
  });

  test("ends italics that were there already, in the middle", () => {
    open("''one |two''");
    type("''x");
    expect(note()).toBe("");
    type("''");
    expect(text()).toBe("''one ''x''two''");
  });

  test.each([
    ["He saw ''Ann| there.", "He saw ''Ann'' there."],
    ["He saw |Ann'' there.", "He saw ''Ann'' there."],
    ["A ''ship'' and ''Ann|", "A ''ship'' and ''Ann''"],
  ])("closes older ones that were left open: %s", (start, result) => {
    open(start);
    const before = text();
    type("''");
    expect(text()).toBe(result);
    expect(note()).toBe("");
    type("<<");
    expect(text()).toBe(before);
  });

  test("closes older bold, with the third apostrophe", () => {
    expect(typed("'''", "He saw '''Ann| there.")).toBe("He saw '''Ann''' there.");
  });

  test("undo takes away what was typed", () => {
    open("He |.");
    type("''Ann''");
    while (undo(view.state, view.dispatch));
    expect(view.state.doc.textContent).not.toContain("Ann");
    expect(note()).toBe("");
  });

  const openedAt = (doc, at, name) => isOpenAt({ doc, selection: TextSelection.create(doc, at) }, name);

  test("never writes something that reads differently", () => {
    const pieces = ["''", "'''", "'", "a", " ", "b", "<", "\n"];
    let seed = 7;
    const random = (size) => (seed = (seed * 48271) % 2147483647) % size;
    for (let round = 0; round < 400; round++) {
      const keys = Array.from({ length: 12 }, () => pieces[random(pieces.length)]).join("");
      typed(keys, "Start |end");
      const again = readWikitext(text());
      const plain = (doc) => doc.textBetween(0, doc.content.size, "|", (node) => (node.attrs.raw === "&#39;" ? "'" : node.attrs.kind === "quote" ? "Q" : "")).replace(/\s+/g, "").replace(/\|+/g, "|").replace(/^\||\|$/g, "");
      expect([keys, plain(again.doc)]).toEqual([keys, plain(view.state.doc)]);
      // What's shown as bold or italics is written so too
      const letters = (doc) => {
        const found = [];
        doc.descendants((node, pos) => {
          if (!node.isText) return;
          [...node.text].forEach((letter, index) => {
            if (!/\w/.test(letter)) return;
            const on = ["em", "strong"].filter((name) => schema.marks[name].isInSet(node.marks) || openedAt(doc, pos + index, name));
            found.push(letter + on);
          });
        });
        return found.join(" ");
      };
      expect([keys, letters(again.doc)]).toEqual([keys, letters(view.state.doc)]);
      view.destroy();
    }
  });
});
