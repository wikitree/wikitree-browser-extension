/** @jest-environment jsdom */
import { TextSelection } from "prosemirror-state";
import { findIssues } from "./checks";
import { readWikitext, writeWikitext } from "./converter";
import { createEditor, toggleTag } from "./editorSetup";
import { marksAt, openAt } from "./typedApostrophes";

let view;
let origins;
beforeAll(() => {
  Range.prototype.getClientRects = () => [];
  Range.prototype.getBoundingClientRect = () => ({ top: 0, bottom: 0, left: 0, right: 0 });
});

function open(text) {
  view?.destroy();
  const read = readWikitext(text);
  origins = read.origins;
  document.body.innerHTML = "<div></div>";
  view = createEditor(document.body.firstChild, read.doc, { onChange() {}, onSourceListed() {}, editItem() {} }, { origins });
  const at = placeOf("|");
  const { tr } = view.state;
  view.dispatch(tr.setSelection(TextSelection.create(tr.doc, at)).delete(at, at + 1));
}
function placeOf(words) {
  let at = null;
  view.state.doc.descendants((node, pos) => {
    if (at === null && node.isText && node.text.includes(words)) at = pos + node.text.indexOf(words);
  });
  return at;
}
const moveTo = (words) => view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, placeOf(words))));
const press = (key) => view.someProp("handleKeyDown", (run) => run(view, new KeyboardEvent("keydown", { key })));
function type(keys) {
  for (const letter of keys) {
    const { from, to } = view.state.selection;
    if (letter === "\n") press("Enter");
    else if (!view.someProp("handleTextInput", (run) => run(view, from, to, letter))) view.dispatch(view.state.tr.insertText(letter));
  }
}
const text = () => writeWikitext(view.state.doc, origins);
const note = () => document.querySelector(".wbe-ve-typing").textContent;
const inside = () => [...view.dom.querySelectorAll(".wbe-ve-typed-inside")].map((part) => part.textContent).join("");
const typed = (keys, start = "He |.") => {
  open(start);
  type(keys);
  return text();
};

describe("typed tags", () => {
  test("what's after <ref> on the line is the source, until </ref> is typed somewhere on it", () => {
    open("He farmed.| 1850 census, p. 4 Then he left.\nMore.");
    type("<ref>");
    expect(inside()).toBe(" 1850 census, p. 4 Then he left.");
    expect(note()).toBe("Everything after <ref> is the source, to the end of the line. Type </ref> where the source should stop.");
    moveTo(" Then");
    type("</ref>");
    expect(text()).toBe("He farmed.<ref> 1850 census, p. 4</ref> Then he left.\nMore.");
    expect(inside() + note()).toBe("");
    expect(view.dom.querySelectorAll(".wbe-ve-inline-ref").length).toBe(1);
    type(" x");
    expect(text()).toContain("</ref> x Then he left.");
  });

  test.each([
    ["<ref>1850 census</ref>"],
    ['<ref name="c">1850 census</ref> and <ref name="c" />'],
    ["<ref>''The Book'', p. 4</ref>"],
    ["<ref>'''Baptism''': ''Church [[Ohio]]''</ref>"],
    ["<ref>[[Smith-1|John]] said {{FindAGrave|123}} so</ref>"],
    ["<ref>[https://example.com A page]</ref>"],
    [`<ref>${"A long citation. ".repeat(50)}</ref>`],
    ["<!-- ask ''John'' -->"],
    ["<nowiki>[[x]]</nowiki>"],
    ["a<br>b"],
    ["<u>a ''b''</u> c"],
    ["x<sup>2</sup> and <sub>3</sub>"],
    ["{{Sticker|[[Smith-1|John]]}}"],
    ["[[Smith-1|''John'' Smith]] x"],
  ])("%s", (keys) => {
    expect(typed(keys, "He |")).toBe(`He ${keys}`);
    expect(note()).toBe("");
    // Read, not just text
    const { doc } = readWikitext(`He ${keys}`);
    expect(view.state.doc.firstChild.content.toString()).toBe(doc.firstChild.content.toString());
  });

  test("<i> and <b> are written as apostrophes", () => {
    expect(typed("<i>a</i> <strong>b</strong> <b>c''' d", "He |")).toBe("He ''a'' '''b''' '''c''' d");
    open("|a b");
    type("<b>");
    expect(text()).toBe("'''a b'''");
  });

  test("a source that's never closed ends with the line, or where the next one is", () => {
    expect(typed("<ref>", "a |b c\nd")).toBe("a <ref>b c</ref>\nd");
    open("a |b<ref>x</ref> c");
    type("<ref>");
    expect(inside()).toBe("b");
    expect(text()).toBe("a <ref>b</ref><ref>x</ref> c");
    expect(typed("<ref>", "a|")).toBe("a");
    expect(findIssues(view.state.doc, origins).map(({ message }) => message).join()).toMatch(/source isn't closed yet/);
  });

  test("the closing tag can be typed first", () => {
    open("a b| c");
    type("</ref>");
    expect(findIssues(view.state.doc, origins).map(({ message }) => message).join()).toMatch(/<\/ref> here/);
    moveTo("b");
    type("<ref>");
    expect(text()).toBe("a <ref>b</ref> c");
    open("a b| c");
    type("</u>");
    moveTo("b");
    type("<u>");
    expect(text()).toBe("a <u>b</u> c");
  });

  test("closes one that was open in the biography already", () => {
    expect(typed("</ref>", "a <ref>1850 census| Then")).toBe("a <ref>1850 census</ref> Then");
    expect(typed("<ref>", "a |1850 census</ref> Then")).toBe("a <ref>1850 census</ref> Then");
    expect(typed("</u>", "a <u>b| c")).toBe("a <u>b</u> c");
  });

  test("bold around a source isn't in it", () => {
    expect(typed("'''John <ref>'''Born''': 1850</ref> Smith''' x", "|")).toBe("'''John <ref>'''Born''': 1850</ref> Smith''' x");
    expect(typed("<ref>a</ref>", "'''b | c'''")).toBe("'''b <ref>a</ref> c'''");
  });

  test("the U button ends <u>", () => {
    open("a |b c");
    type("<u>");
    moveTo(" c");
    toggleTag("u")(view.state, view.dispatch);
    expect(text()).toBe("a <u>b</u> c");
  });

  test("empty lines make blank lines, as on the profile", () => {
    open("a|\n\nb\n\n\n== c ==\n\n\n\n\nd");
    const blank = [...view.dom.querySelectorAll(".wbe-ve-blank-lines")].map((dom) => [dom.nextElementSibling.textContent, dom.style.getPropertyValue("--wbe-ve-blank-lines")]);
    expect(blank).toEqual([["c", "1"], ["d", "2"]]);
    expect(text()).toBe("a\n\nb\n\n\n== c ==\n\n\n\n\nd");
  });

  test("never writes something that reads differently", () => {
    const pieces = ["''", "'''", "<ref>", "</ref>", "<u>", "</u>", "<b>", "</b>", "<!--", "-->", "a", " ", "b", "c d", "[[A-1|e]]"];
    let seed = 11;
    const random = (size) => (seed = (seed * 48271) % 2147483647) % size;
    const letters = (doc, isTyped) => {
      const found = [];
      doc.descendants((node, pos) => {
        if (node.attrs.kind === "ref") found.push("R");
        if (!node.isText) return;
        [...node.text].forEach((letter, index) => {
          if (!/\w/.test(letter)) return;
          const open = isTyped ? openAt(doc, pos + index) : [];
          if (open.some(({ isHolder }) => isHolder)) return;
          const names = [...node.marks.map(({ type, attrs }) => attrs.tag || type.name), ...open.map(({ name }) => name)];
          found.push(letter + [...new Set(names)].sort());
        });
      });
      return found.filter((one) => one !== "R").join(" ");
    };
    let checked = 0;
    for (let round = 0; round < 1500; round++) {
      const keys = Array.from({ length: 9 }, () => pieces[random(pieces.length)]).join("");
      typed(keys, "Start |end");
      // A closing tag with nothing to close stays as it was typed
      if (/<\/|-->|<!--/.test(view.state.doc.textContent)) continue;
      // (nor is a <ref> in a hidden note in a source read as one)
      if (/<!--[^>]*<ref/.test(text())) continue;
      checked++;
      expect([keys, text(), letters(readWikitext(text()).doc)]).toEqual([keys, text(), letters(view.state.doc, true)]);
    }
    expect(checked).toBeGreaterThan(150);
  });
});
