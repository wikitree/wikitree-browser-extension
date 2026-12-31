/** @jest-environment jsdom */
import { EditorState } from "prosemirror-state";
import { readWikitext, withApostrophes, writeWikitext } from "./converter";

/** Types into the text of a wikitext, after some words. */
function typeAfter(text, words, typed) {
  const { doc, origins } = readWikitext(text);
  const { tr } = EditorState.create({ doc });
  let at = null;
  doc.descendants((node, pos) => {
    if (node.isText && node.text.includes(words)) at = pos + node.text.indexOf(words) + words.length;
  });
  return writeWikitext(tr.insertText(typed, at).doc, origins);
}

describe("web addresses in double brackets", () => {
  test.each([
    "See [[https://example.com 1888]] now.",
    "See [[https://example.com]] now.",
    "See [[https://example.com|words]] now.",
    "See [[//example.com/a 1888]] now.",
  ])("stay as they are until they're changed: %s", (text) => {
    expect(readWikitext(text).exact).toBe(true);
    expect(typeAfter(text, "See", " it")).toBe(text.replace("See", "See it"));
  });

  test("become a web link when their words are changed", () => {
    expect(typeAfter("See [[https://example.com 1888]] now.", "18", "X")).toBe("See [https://example.com 18X88] now.");
    expect(typeAfter("See [[https://example.com]] now.", "https://exam", "X")).toBe("See [https://example.com https://examXple.com] now.");
  });

  test("a page's link still gets its words after a line", () => {
    expect(typeAfter("See [[Smith-1]] now.", "Smi", "X")).toBe("See [[Smith-1|SmiXth-1]] now.");
  });
});

describe("tags in a long biography with lines that can't change", () => {
  const odd = "<i>a</i>''</i>* <b>x y}}";
  const open = (text) => {
    const { doc, origins } = readWikitext(text);
    return writeWikitext(withApostrophes(doc, origins), origins);
  };

  test("the other lines change, and the odd ones stay", () => {
    const text = Array.from({ length: 30 }, (_, index) => (index % 10 === 4 ? odd : `Line ${index} is <i>here</i>.`)).join("\n\n");
    const result = open(text);
    expect(result.match(/''here''/g)).toHaveLength(27);
    expect(readWikitext(result).exact).toBe(true);
  });

  test("it's quick", () => {
    const text = [odd, ...Array.from({ length: 800 }, (_, index) => `Line ${index} is <i>here</i>.`)].join("\n\n");
    const start = performance.now();
    const result = open(text);
    expect(performance.now() - start).toBeLessThan(4000); // (it took 14 seconds)
    expect(result.match(/''here''/g)).toHaveLength(800);
  });
});
