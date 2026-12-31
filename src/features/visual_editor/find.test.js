import { EditorState } from "prosemirror-state";
import { compileSearch } from "../find_and_replace/find_and_replace_engine";
import { addListedSource } from "./changes";
import { readInlineFragment, readWikitext, writeWikitext } from "./converter";
import { findInDocument, replaceInDocument } from "./find";

const BIO = `[[Category:Smith Cemetery]]
== Biography ==
John Smith knew [[Smith-1|John '''Smith''']].<ref name="a">Smith family tree, [https://smith.example/smith Smith site], ''Smith''</ref> Smith<ref>None</ref> again.

{| class="wikitable"
| Smith || x
|}

== Sources ==
<references />
`;

function replaceAll(text, options, template) {
  const { doc, origins } = readWikitext(text);
  const search = compileSearch(options);
  const found = findInDocument(doc, search);
  const { tr, count } = replaceInDocument(EditorState.create({ doc }), found.matches, template, search);
  return { ...found, count, text: tr ? writeWikitext(tr.doc, origins) : text };
}

describe("find and replace", () => {
  test("replaces words in the text, tables and sources, but not addresses or categories", () => {
    const { text, count, elsewhere } = replaceAll(BIO, { find: "smith" }, "Jones");
    expect(count).toBe(7);
    expect(elsewhere).toBe(1);
    expect(text).toBe(
      BIO.replace("John Smith knew", "John Jones knew")
        .replace("'''Smith'''", "'''Jones'''")
        .replace("Smith family", "Jones family")
        .replace(" Smith site", " Jones site")
        .replace("''Smith''</ref> Smith<ref>", "''Jones''</ref> Jones<ref>")
        .replace("| Smith ||", "| Jones ||")
    );
  });

  test("finds words across formatting, and leaves a match with a source in it alone", () => {
    const text = "'''John''' Smith lived<ref>x</ref> here.";
    expect(replaceAll(text, { find: "john smith" }, "Ann").text).toBe("'''Ann''' lived<ref>x</ref> here.");
    const across = replaceAll(text, { find: "lived*here", mode: "wildcards" }, "gone");
    expect(across.matches).toHaveLength(1);
    expect(across.matches[0].isFixed).toBe(true);
    expect(across.text).toBe(text);
  });

  test("wildcards, regex, deleting and wikitext in the replacement", () => {
    expect(replaceAll("Born 1852, died 1899.", { find: "18##", mode: "wildcards" }, "19##").text).toBe("Born 1952, died 1999.");
    expect(replaceAll("Smith, John", { find: "(\\w+), (\\w+)", mode: "regex" }, "$2 $1").text).toBe("John Smith");
    expect(replaceAll("a very old man", { find: "very " }, "").text).toBe("a old man");
    expect(replaceAll("He met Ann.", { find: "Ann" }, "[[Smith-1|Ann]]").text).toBe("He met [[Smith-1|Ann]].");
    expect(replaceAll("One two", { find: " ", mode: "text" }, "$1").text).toBe("One$1two");
  });

  test("a replacement can't put a source inside a source", () => {
    const { text, count } = replaceAll("Text<ref>old</ref>", { find: "old" }, "<ref>new</ref>");
    expect(count).toBe(0);
    expect(text).toBe("Text<ref>old</ref>");
  });
});

describe("a source listed without a number", () => {
  const add = (text) => {
    const { doc, origins } = readWikitext(text);
    return writeWikitext(addListedSource(EditorState.create({ doc }), readInlineFragment("{{FindAGrave|1}}")).doc, origins);
  };
  test("goes last under Sources", () => {
    expect(add("Text\n\n== Sources ==\n<references />\n* One\n")).toBe("Text\n\n== Sources ==\n<references />\n* One\n* {{FindAGrave|1}}\n");
    expect(add("== Sources ==\n<references />\n\n== Notes ==\nx")).toBe("== Sources ==\n<references />\n* {{FindAGrave|1}}\n\n== Notes ==\nx");
  });
  test("comes with the section when there's none", () => {
    expect(add("Text")).toMatch(/^Text\n+== Sources ==\n<references \/>\n\* \{\{FindAGrave\|1\}\}$/);
  });
});
