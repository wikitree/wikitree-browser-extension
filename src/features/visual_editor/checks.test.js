import { EditorState } from "prosemirror-state";
import {
  addCategory,
  addProjectBox,
  addSourceList,
  addSticker,
  changeSource,
  fixIssue,
  removeSource,
  reuseSource,
} from "./changes";
import { findIssues, linkedProfiles, profileIdOf } from "./checks";
import { readWikitext, writeWikitext } from "./converter";
import { collectSources, suggestName } from "./sources";

const COMPLETE = "== Biography ==\nText.\n\n== Sources ==\n<references />\n";
const withBiography = (text) => COMPLETE.replace("Text.", text);

function open(text) {
  const { doc, origins } = readWikitext(text);
  const state = EditorState.create({ doc });
  return { state, doc, write: (tr) => writeWikitext(tr.doc, origins) };
}

const messages = (text, options) => findIssues(open(text).doc, { isProfile: true, ...options }).map((issue) => issue.message);

function fixFirst(text, options) {
  const { state, doc, write } = open(text);
  const issue = findIssues(doc, { isProfile: true, ...options }).find((other) => other.fix);
  return write(fixIssue(state, issue));
}

const positionOf = (doc, kind, index = 0) => {
  const found = [];
  doc.descendants((node, pos) => {
    if (node.attrs.kind === kind) found.push(pos);
  });
  return found[index];
};

describe("checks", () => {
  test("a complete biography has nothing wrong", () => {
    expect(messages(withBiography("See [[Smith-1|John]].<ref>Census</ref>"))).toEqual([]);
  });

  test("headings and the list of sources", () => {
    expect(messages("Text")).toEqual(["There's no Biography heading.", "There's no Sources heading."]);
    expect(messages("== Biographie ==\nText\n\n== Quellen ==\n<references />")).toEqual([]);
    expect(messages("== Biography ==\nText\n\n== Sources ==\n")).toEqual(["The list of sources is missing, so readers can't see them."]);
    expect(findIssues(open("Text").doc, { isProfile: false })).toEqual([]);
  });

  test("profile links", () => {
    const profiles = new Map([
      ["Smith-1", { status: "missing" }],
      ["Smith-2", { status: "moved", name: "Smith-3" }],
    ]);
    expect(messages(withBiography("[[Smith-1|John]]"), { profiles })).toEqual(["There's no profile Smith-1."]);
    expect(messages(withBiography("A<ref>By [[smith-1|John]]</ref>"), { profiles })).toEqual(["In a source: There's no profile Smith-1."]);
    expect(fixFirst(withBiography("[[Smith-2|John]]"), { profiles })).toBe(withBiography("[[Smith-3|John]]"));
    expect(fixFirst(withBiography("[[Smith 1]]"))).toBe(withBiography("[[Smith-1]]"));
    expect(linkedProfiles(open("[[Smith-1|a]] [[Space:X|b]] x<ref>[[Jones-2|c]]</ref>").doc)).toEqual(["Smith-1", "Jones-2"]);
  });

  test("a profile link with something odd in it is changed to the profile that was meant", () => {
    const profiles = new Map([
      ["`Smith-1", { status: "missing" }],
      ["Smith-1", { status: "found", name: "Smith-1" }],
    ]);
    expect(messages(withBiography("[[`Smith-1|John]]"), { profiles })).toEqual(["There's no profile `Smith-1. Did you mean Smith-1?"]);
    expect(fixFirst(withBiography("[[`Smith-1|John]]"), { profiles })).toBe(withBiography("[[Smith-1|John]]"));
    expect(fixFirst(withBiography("[[`Smith-1|`Smith-1]]"), { profiles })).toBe(withBiography("[[Smith-1]]"));
  });

  test("WikiTree IDs", () => {
    expect(profileIdOf("van der Berg-12")).toBe("Van der Berg-12");
    expect(profileIdOf("Smith_Jones-1")).toBe("Smith Jones-1");
    expect(profileIdOf("Space:Smith-1")).toBe("");
    expect(profileIdOf("Smith")).toBe("");
  });

  test("web addresses", () => {
    expect(messages(withBiography("[https://example.com/a?b=1 x]"))).toEqual([]);
    expect(messages(withBiography("[http://nowhere x]"))).toEqual(["“http://nowhere” isn't a complete web address."]);
    expect(fixFirst(withBiography("[https://www.wikitree.com/wiki/Smith-1 John]"))).toBe(withBiography("[[Smith-1|John]]"));
  });

  test("sources", () => {
    expect(fixFirst(withBiography("A<ref></ref> b"))).toBe(withBiography("A b"));
    expect(messages(withBiography('A<ref name="x" />'))).toEqual(["Source “x” is used, but its text isn't here."]);
    expect(messages(withBiography('A<ref name="x">a</ref> b<ref name="x">b</ref>'))).toEqual([
      "Two different sources have the name “x”. WikiTree shows only one of them.",
    ]);
    expect(fixFirst(withBiography("A<ref>1881 census</ref> b<ref>1881 census</ref>"))).toBe(
      withBiography('A<ref name="1881census">1881 census</ref> b<ref name="1881census" />')
    );
  });

  test("tags and marks that aren't closed", () => {
    expect(messages(withBiography("A <ref>never closed"))[0]).toMatch(/never closed/);
    expect(messages(withBiography("A [[Smith-1 b"))).toEqual(["A link is opened here with [[ but never closed."]);
    expect(messages(withBiography("A {{Died Young b"))).toEqual(["A template is opened here with {{ but never closed."]);
  });
});

describe("changes", () => {
  test("missing headings are added", () => {
    const text = "[[Category:X]]\nText";
    const { state, doc, write } = open(text);
    const [biography] = findIssues(doc, { isProfile: true });
    expect(write(fixIssue(state, biography))).toBe("[[Category:X]]\n== Biography ==\nText");
    expect(write(addSourceList(state))).toBe("[[Category:X]]\nText\n\n== Sources ==\n<references />");
  });

  test("categories, boxes and stickers go where they belong", () => {
    const { state, write } = open(`[[Category:X]]\n${COMPLETE}`);
    expect(write(addCategory(state, "[[Category:Y]]"))).toBe(`[[Category:X]]\n[[Category:Y]]\n${COMPLETE}`);
    expect(write(addProjectBox(state, "{{England}}"))).toBe(`[[Category:X]]\n{{England}}\n${COMPLETE}`);
    // The cursor is above the biography, where a sticker can't go
    expect(write(addSticker(state, "{{Died Young}}"))).toBe(`[[Category:X]]\n${COMPLETE.replace("==\nText", "==\n{{Died Young}}\nText")}`);
  });

  test("a source's text moves when its first use is removed", () => {
    const { state, doc, write } = open('A<ref name="x">Census</ref> b<ref name="x" />');
    expect(write(removeSource(state, positionOf(doc, "ref")))).toBe('A b<ref name="x">Census</ref>');
    expect(write(removeSource(state, positionOf(doc, "ref", 1)))).toBe('A<ref name="x">Census</ref> b');
  });

  test("a source is renamed and changed everywhere", () => {
    const { state, doc, write } = open('A<ref name="x">Census</ref> b<ref name="x" />');
    const [source] = collectSources(doc).list;
    expect(write(changeSource(state, source, { content: "1881 census", name: "y" }))).toBe('A<ref name="y">1881 census</ref> b<ref name="y" />');
  });

  test("a source without a name is given one to be used again", () => {
    const { state, doc, write } = open("A<ref>1881 census of Kent</ref> b");
    const [source] = collectSources(doc).list;
    expect(write(reuseSource(state, source, doc.content.size - 1))).toBe('A<ref name="1881censusof">1881 census of Kent</ref> b<ref name="1881censusof" />');
  });

  test("a source inside a template is left alone", () => {
    const { state, doc } = open('{{Blockquote|x<ref name="x">Census</ref>}}\n\nA<ref name="x" />');
    const [source] = collectSources(doc).list;
    expect(changeSource(state, source, { content: "Census", name: "y" })).toBeNull();
  });

  test("names for sources don't repeat", () => {
    expect(suggestName("1881", [])).toBe("source1881");
    expect(suggestName("1881 census", [{ name: "1881census" }])).toBe("1881census2");
  });
});

test("tags that aren't recommended get one tip, with a link", () => {
  const tips = (text) => findIssues(readWikitext(text).doc).filter(({ help }) => help);
  const [tip, ...more] = tips('A <font color="red">b</font> <big>c</big> <font size="2">d</font>\n');
  expect(more).toEqual([]);
  expect(tip).toMatchObject({ level: "tip", help: { page: "Help:Recommended_Tags" } });
  expect(tip.message).toMatch(/^<font> and <big> aren't on/);
  expect(tips("A <u>b</u> <s>c</s> <sup>d</sup> <sub>e</sub><br>\n<center>f</center>\n\n<blockquote>g</blockquote>\n")).toEqual([]);
  expect(tips('<span id="Census"></span>Words <nowiki><font></nowiki> <!-- <div> -->\n')).toEqual([]);
});
