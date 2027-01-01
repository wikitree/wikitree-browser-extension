/* Bold and italics that a line of the biography never closes: WikiTree ends them with the line, so that's how they're shown. */
import { EditorState } from "prosemirror-state";
import { readWikitext, writeWikitext } from "./converter";

/** The text with what's in italics as [..], and bold as {..}, and other items as their wikitext. */
function show(doc) {
  let out = "";
  doc.descendants((node, pos, parent) => {
    if (node.isTextblock) out += out ? "\n" : "";
    if (!node.isInline) return;
    const words = node.isText ? node.text : node.type.name === "soft_break" ? "/" : `‹${node.attrs.raw}›`;
    const has = (name) => node.marks.some(({ type }) => type.name === name);
    out += (has("em") ? "[" : "") + (has("strong") ? "{" : "") + words + (has("strong") ? "}" : "") + (has("em") ? "]" : "");
  });
  return out;
}

const REPORTED = `=== Baptism ===
: Date: 10 Sep 1832<ref name="b"/>
::<ref name="b"/>''September 10
::''Naam van tKind '''Anna Elizabeth'''
::''Geboren den 3 Mei 1832
::''Ouders Andries Migiel Gert '''Vermeulen'''`;

test("the reported profile", () => {
  const { doc, origins, exact } = readWikitext(REPORTED);
  expect(exact).toBe(true);
  expect(writeWikitext(doc, origins)).toBe(REPORTED);
  expect(show(doc).split("\n").slice(2)).toEqual([
    '‹<ref name="b"/>›[September 10]',
    "[Naam van tKind ][{Anna Elizabeth}]",
    "[Geboren den 3 Mei 1832]",
    "[Ouders Andries Migiel Gert ][{Vermeulen}]",
  ]);
});

test.each([
  ["bold", "'''Born 1850", "{Born 1850}"],
  ["both", "'''''Born 1850", "[{Born 1850}]"],
  ["in the middle, after a pair", "a ''b'' c ''d", "a [b] c [d]"],
  ["each line of a paragraph", "''a\n''b\nc", "[a]/[b]/c"],
  ["a heading", "== ''Notes ==", "[Notes]"],
  ["a space at the end", "* ''a ", "[a]"],
  ["an apostrophe at the end", "''the dogs'", "[the dogs][‹&#39;›]"],
  ["around a tag", "''a <u>b</u>", "[a ][b]"],
  ["a closing one alone stays as it is", "He saw Ann'' there.", "He saw Ann‹''› there."],
  ["at the end of a line", "He saw Ann''", "He saw Ann‹''›"],
  ["both left open", "'''a ''b", "‹'''›a ‹''›b"],
  ["open inside a link", "''a [[Smith-1|''b]]", "‹''›a ‹''›b"],
])("%s", (name, text, result) => {
  const { doc, origins, exact } = readWikitext(text);
  expect(exact).toBe(true);
  expect(writeWikitext(doc, origins)).toBe(text);
  expect(show(doc)).toBe(result);
});

test("in a table", () => {
  const text = "{|\n| ''a || b\n|-\n| '''c\n| d\n|}";
  const { doc, origins } = readWikitext(text);
  expect(show(doc)).toBe("[a]\nb\n{c}\nd");
  expect(writeWikitext(doc, origins)).toBe(text);
});

test("only the line that's changed is written closed", () => {
  const { doc, origins } = readWikitext(REPORTED);
  let at = 0;
  doc.descendants((node, pos) => {
    if (node.isText && node.text.startsWith("Geboren")) at = pos;
  });
  const changed = EditorState.create({ doc }).tr.insertText("x", at + 3).doc;
  expect(writeWikitext(changed, origins)).toBe(REPORTED.replace("''Geboren den 3 Mei 1832", "''Gebxoren den 3 Mei 1832''"));
});
