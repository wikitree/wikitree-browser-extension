import { EditorState } from "prosemirror-state";
import { addColumnAfter, addRowAfter, CellSelection, deleteColumn, deleteRow, mergeCells } from "prosemirror-tables";
import { readFragment, readInlineFragment, readWikitext, writeWikitext } from "./converter";
import { tableFromRows } from "./editorSetup";
import { schema } from "./schema";
import { wizardTable } from "./tableTools";
import { readTemplate, writeTemplate } from "./templateText";
import { readRef, writeRef } from "./wikitextScan";

const PROFILE = `[[Category: Smith Name Study]]
[[Category:Ohio, Pioneers]]

{{Died Young|pic=Ribbon}}
{{Image|file=Smith-1.jpg
|align=r
|caption=John, ''about'' 1880
}}
== Biography ==
'''John Smith''' was the son of [[Smith-2|William Smith]] and [[Jones-3|''Mary'' Jones]].<ref name="birth">
Birth record, ''Ohio Births'',
[https://example.com/a?b=1 image].
</ref>  He was born in 1850,<ref name=birth /> and
lived in Ohio.<br>A second line&nbsp;here.

===Children===
# Ann, born 1880
# Bill, born 1882
#* twin of <u>Carl</u>
:indented
;term : meaning

{| class="wikitable" border=1
|+ The family
! Name !! Born
|-
| [[Smith-4|Ann]] || 1880
|- style="color:red"
| align="right" | Bill
|
* one
* two
|}

<!-- a note -->
----
 typed text
  as it is
== Sources ==
<references />
* [http://example.com/x ''Title''], p. 4

`;

const texts = (doc) => {
  const found = [];
  doc.descendants((node, pos) => {
    if (node.isText) found.push({ text: node.text, pos });
  });
  return found;
};

/** Reads wikitext, changes it as someone would, and writes it. */
function edit(wikitext, change) {
  const { doc, origins, exact } = readWikitext(wikitext);
  expect(exact).toBe(true);
  let state = EditorState.create({ doc });
  change(state, (tr) => (state = state.apply(tr)));
  state.doc.check();
  return writeWikitext(state.doc, origins);
}

/** Replaces some text, wherever it is. */
const swap = (from, to) => (state, dispatch) => {
  const found = texts(state.doc).find(({ text }) => text.includes(from));
  const start = found.pos + found.text.indexOf(from);
  dispatch(state.tr.insertText(to, start, start + from.length));
};

const kinds = (wikitext) =>
  readWikitext(wikitext).doc.content.content.map((node) => (node.attrs.kind ? `${node.type.name}:${node.attrs.kind}` : node.type.name));

describe("what isn't touched goes back as it was", () => {
  test.each([
    ["a whole profile", PROFILE],
    ["nothing", ""],
    ["only blank lines", "\n\n  \n"],
    ["text with no line at the end", "Hello"],
    ["unclosed things", "<ref>a <b>b {{c [[d ''e\n\n== f\n{| class=x\n| a\n\nb"],
    ["odd spacing", "  \n==A==  \ntext  \nmore \n\n\n\n*  x\n**y\n*\n#  \n"],
    ["odd quotes", "''''a'''' ''''''b'''''' '''''a'' b''' ''c '''d'' e'''\nl'''amour'' x"],
    ["tags", "<div style='x'>\n<center>'''a'''</center></div>\n<span style=\"color:red\">a <b>b</span></b>"],
    ["nested templates", "a {{b|{{c|d=[[e|f]]}}|g}} h"],
    ["links", "[[A-1]] [[A-1|A-1]] [[A-1|]] ''[[A-1|b]]'' [[A-1|''b'']] [[A-1|x ''b'']] [http://a.b] [http://a.b  c] http://a.b"],
    ["neighbouring links", "[[A-1|b]][[A-1|c]] '''a'''''b''"],
    ["an odd table", "{|\n| a || b\n| c\n|-\n|-\n| only one\n|-\n|}"],
    ["a table with text in odd places", "{|\nstray\n| a\n|}"],
    ["a table in a table", "{|\n| a\n{|\n| b\n|}\n|}"],
    ["text after a table", "{|\n| a\n|} after\nmore"],
    ["pipes in cells", "{|\n| style=\"color:red\" | a | b\n| {{x|y}} [[A-1|b]]\n|not=an attribute here | c\n|}"],
  ])("%s", (name, wikitext) => {
    const { doc, origins, exact } = readWikitext(wikitext);
    doc.check();
    expect(writeWikitext(doc, origins)).toBe(wikitext);
    expect(exact).toBe(true);
  });

  test("it isn't all kept as raw wikitext", () => {
    expect(kinds(PROFILE)).toEqual([
      "wiki_block:category",
      "wiki_block:category",
      "wiki_block:template",
      "wiki_block:template",
      "heading",
      "paragraph",
      "heading",
      "list_item",
      "list_item",
      "list_item",
      "list_item",
      "list_item",
      "table",
      "wiki_block:comment",
      "wiki_block:line",
      "wiki_block:typed",
      "heading",
      "wiki_block:references",
      "list_item",
    ]);
  });
});

describe("changes stay where they're made", () => {
  test.each([
    ["Ohio.", "Kansas."],
    ["Mary", "Maria"],
    ["Bill, born 1882", "Bill, born 1883"],
    ["Carl", "Karl"],
    ["Ann", "Anne"],
    ["one", "1"],
    ["Biography", "Life"],
    ["Titl", "The titl"],
    ["1880", "1881"],
  ])("%s → %s", (from, to) => {
    const first = PROFILE.indexOf(from);
    // The first of these in the text itself, not in a template or a source
    const { doc } = readWikitext(PROFILE);
    const found = texts(doc).find(({ text }) => text.includes(from));
    expect(found).toBeTruthy();
    const after = edit(PROFILE, swap(from, to));
    const candidates = [];
    for (let at = first; at !== -1; at = PROFILE.indexOf(from, at + 1)) {
      candidates.push(PROFILE.slice(0, at) + to + PROFILE.slice(at + from.length));
    }
    expect(candidates).toContain(after);
  });

  test("changing a paragraph and changing it back leaves no trace", () => {
    const back = edit(PROFILE, (state, dispatch) => {
      const { pos } = texts(state.doc).find(({ text }) => text.includes("lived in"));
      dispatch(state.tr.insertText("X", pos, pos));
    });
    expect(back).not.toBe(PROFILE);
    expect(edit(back, swap("Xlived", "lived"))).toBe(PROFILE);
  });

  test("splitting and joining paragraphs", () => {
    expect(edit("one two\n\nthree", (state, dispatch) => dispatch(state.tr.split(5)))).toBe("one\n\ntwo\n\nthree");
    expect(edit("one\n\ntwo\n\n\nthree", (state, dispatch) => dispatch(state.tr.join(5)))).toBe("onetwo\n\n\nthree");
  });

  test("taking a category out takes out its line", () => {
    const after = edit(PROFILE, (state, dispatch) => dispatch(state.tr.delete(0, 1)));
    expect(after).toBe(PROFILE.replace("[[Category: Smith Name Study]]\n", ""));
  });
});

describe("new text", () => {
  const { nodes, marks } = schema;
  const write = (...blocks) => writeWikitext(nodes.doc.create(null, blocks));
  const text = (value, ...on) => schema.text(value, on);

  test("headings, lists, paragraphs", () => {
    const wikitext = write(
      nodes.heading.create({ level: 2 }, text("Biography")),
      nodes.paragraph.create(null, [text("Bold", marks.strong.create()), text(" and "), text("both", marks.em.create(), marks.strong.create())]),
      nodes.paragraph.create(),
      nodes.paragraph.create(null, text("Next")),
      nodes.list_item.create({ marker: "*" }, text("a")),
      nodes.list_item.create({ marker: "**" }, text("b")),
      nodes.heading.create({ level: 3 }, text("Sources"))
    );
    expect(wikitext).toBe("== Biography ==\n'''Bold''' and '''''both'''''\n\nNext\n* a\n** b\n\n=== Sources ===");
  });

  test("text that only looks like wikitext stays text", () => {
    const wikitext = write(nodes.paragraph.create(null, text("#1 son")), nodes.paragraph.create(null, text("= x =")));
    expect(wikitext).toBe("<nowiki>#</nowiki>1 son\n\n<nowiki>=</nowiki> x =");
  });

  test("an apostrophe beside italics", () => {
    expect(write(nodes.paragraph.create(null, [text("l'"), text("amour", marks.em.create())]))).toBe("l&#39;''amour''");
  });

  test("bold isn't carried over a line break in the wikitext", () => {
    const strong = marks.strong.create();
    const paragraph = nodes.paragraph.create(null, [text("a", strong), nodes.soft_break.create(null, null, [strong]), text("b", strong)]);
    expect(write(paragraph)).toBe("'''a'''\n'''b'''");
  });

  test("links", () => {
    const link = (target, external = false) => marks.link.create({ target, external });
    expect(write(nodes.paragraph.create(null, [text("Ann", link("Smith-1")), text(" "), text("Smith-1", link("Smith-1")), text(" "), text("site", link("https://a.b", true))]))).toBe(
      "[[Smith-1|Ann]] [[Smith-1]] [https://a.b site]"
    );
  });

  test("wikitext that is pasted is read", () => {
    const content = readFragment("== A ==\n* ''b''\n{{Died Young}}");
    expect(content.content.map((node) => node.type.name)).toEqual(["heading", "list_item", "wiki_block"]);
    expect(content.firstChild.attrs.id).toBe(null);
    expect(readInlineFragment("a [[Smith-1|b]]").childCount).toBe(2);
    expect(readInlineFragment("{{FindAGrave|1}}").firstChild.type.name).toBe("wiki_inline");
    expect(readInlineFragment("a\n\nb")).toBe(null);
  });
});

describe("tables", () => {
  const TABLE = `Before

{| class="wikitable sortable" style="width:50%"
|+ Children
! Name !! style="color:red" | Born
|-
| Ann||1880
|- align="center"
| style="background:yellow" | Bill
| 1882, {{x|y}}
|-
| Carl
|}

After`;
  const cellPositions = (doc) => {
    const found = [];
    doc.descendants((node, pos) => {
      if (/cell/.test(node.type.spec.tableRole || "")) found.push(pos);
    });
    return found;
  };
  const inCell = (index, command) => (state, dispatch) => {
    const at = cellPositions(state.doc)[index];
    const selected = state.apply(state.tr.setSelection(CellSelection.create(state.doc, at)));
    command(selected, dispatch);
  };

  test("only the cell that's changed is written again", () => {
    expect(edit(TABLE, swap("1880", "1881"))).toBe(TABLE.replace("1880", "1881"));
    expect(edit(TABLE, swap("Bill", "William"))).toBe(TABLE.replace("Bill", "William"));
    expect(edit(TABLE, swap("Born", "Birth"))).toBe(TABLE.replace("Born", "Birth"));
  });

  test("a row without all its cells gets one when something is typed there", () => {
    const after = edit(TABLE, (state, dispatch) => dispatch(state.tr.insertText("1885", cellPositions(state.doc)[7] + 2)));
    expect(after).toBe(TABLE.replace("| Carl\n", "| Carl || 1885\n"));
  });

  test("a new row leaves the others alone", () => {
    expect(edit(TABLE, inCell(2, addRowAfter))).toBe(TABLE.replace("1880\n", "1880\n|-\n|  || \n"));
    expect(edit(TABLE, inCell(2, deleteRow))).toBe(TABLE.replace("|-\n| Ann||1880\n", ""));
  });

  test("a new column", () => {
    const after = edit(TABLE, inCell(0, addColumnAfter));
    expect(after).toContain('! Name !!  !! style="color:red" | Born\n');
    expect(after).toContain("| Ann ||  || 1880\n");
    expect(after).toContain('| style="background:yellow" | Bill\n| \n| 1882, {{x|y}}\n');
    expect(readWikitext(after).doc.child(1).type.name).toBe("table");
  });

  test("taking out a column, and merging cells", () => {
    const less = edit(TABLE, inCell(0, deleteColumn));
    expect(less).toContain('! style="color:red" | Born\n|-\n| 1880\n');
    const merged = edit(TABLE, (state, dispatch) => {
      const at = cellPositions(state.doc);
      mergeCells(state.apply(state.tr.setSelection(CellSelection.create(state.doc, at[2], at[3]))), dispatch);
    });
    expect(merged).toContain('| colspan="2" | Ann\n\n1880\n');
    expect(merged.replace('| colspan="2" | Ann\n\n1880\n', "| Ann||1880\n")).toBe(TABLE);
  });

  const LINES = "{|\n|- bgcolor=#D6E8FF\n| '''Name'''\n| '''Age'''\n| '''Job'''\n|-\n| Ann\n| 29\n| \n|}";
  const JOINED = "{|\n|- bgcolor=#D6E8FF\n| '''Name''' || '''Age''' || '''Job'''\n|-\n| Ann || 29 || \n|}";

  test("a pasted table keeps its layout", () => {
    for (const text of [LINES, JOINED]) expect(writeWikitext(schema.nodes.doc.create(null, readFragment(text)))).toBe(text);
  });

  test("a new row is laid out like the rest of the table", () => {
    expect(edit(LINES, inCell(3, addRowAfter))).toBe(LINES.replace("|}", "|-\n| \n| \n| \n|}"));
    expect(edit(JOINED, inCell(3, addRowAfter))).toBe(JOINED.replace("|}", "|-\n|  ||  || \n|}"));
  });

  test("a table changed in the Wikitable Wizard keeps its layout", () => {
    for (const text of [LINES, JOINED]) {
      const { doc, origins } = readWikitext(text);
      const view = { state: EditorState.create({ doc }) };
      view.dispatch = (tr) => (view.state = view.state.apply(tr));
      view.state = view.state.apply(view.state.tr.setSelection(CellSelection.create(doc, cellPositions(doc)[0])));
      // (the Wizard writes every row as one line)
      expect(wizardTable(view, origins).save(JOINED.replace("29", "30"))).toBe(true);
      expect(writeWikitext(view.state.doc, origins)).toBe(text.replace("29", "30"));
    }
  });

  test("a new table has each row on one line", () => {
    const table = tableFromRows([["Name", "Age"], ["Ann", ""], ["Bill", "3"]], true);
    expect(writeWikitext(schema.nodes.doc.create(null, [table]))).toBe(
      '{| class="wikitable"\n|-\n! Name !! Age\n|-\n| Ann || \n|-\n| Bill || 3\n|}'
    );
  });

  test("a row with a list in a cell still has its cells on lines of their own", () => {
    const text = "{|\n| a || b\n|-\n| c\n|\n* d\n* e\n| f\n|}";
    const after = writeWikitext(schema.nodes.doc.create(null, readFragment(text)));
    expect(after).toBe(text);
  });

  test("a pipe typed in a cell stays text", () => {
    expect(edit(TABLE, swap("Carl", "a | b"))).toBe(TABLE.replace("Carl", "a &#124; b"));
    // Not needed in a cell with attributes of its own, but it does no harm to leave it
    expect(readWikitext(edit(TABLE, swap("Ann", "a || b"))).doc.child(1).childCount).toBe(4);
  });
});

describe("templates and sources", () => {
  const RAW = "{{Image|file=a.jpg\n|align = r\n|caption=[[A-1|b]] = ''c''\n}}";

  test("reads a template", () => {
    expect(readTemplate("{{Died_Young|Ribbon|b={{x|y=1}}}}")).toEqual({
      name: "Died Young",
      params: [
        { name: "1", value: "Ribbon", positional: true },
        { name: "b", value: "{{x|y=1}}", positional: false },
      ],
    });
    expect(readTemplate(RAW).params.map((param) => param.name)).toEqual(["file", "align", "caption"]);
  });

  test("changes only what's asked", () => {
    expect(writeTemplate(RAW, {})).toBe(RAW);
    expect(writeTemplate(RAW, { align: "l" })).toBe(RAW.replace("= r", "= l"));
    expect(writeTemplate(RAW, { align: "" })).toBe(RAW.replace("|align = r\n", ""));
    expect(writeTemplate("{{Died Young}}", { 1: "Ribbon", text: "x" })).toBe("{{Died Young|Ribbon|text=x}}");
    expect(writeTemplate("{{A|b|c}}", { 1: "" })).toBe("{{A||c}}");
    expect(writeTemplate("{{A|b|c}}", { 2: "" })).toBe("{{A|b}}");
  });

  test("sources", () => {
    expect(readRef('<ref name="a b">x</ref>')).toMatchObject({ name: "a b", content: "x", selfClosing: false });
    expect(readRef("<ref name=a/>")).toMatchObject({ name: "a", selfClosing: true });
    expect(writeRef("<ref>x</ref>", { name: "a" })).toBe('<ref name="a">x</ref>');
    expect(writeRef("<ref name=a>x</ref >", { content: "y" })).toBe("<ref name=a>y</ref >");
    expect(writeRef("<ref name=a group=g>x</ref>", { name: "" })).toBe("<ref group=g>x</ref>");
    expect(writeRef("<ref name=a />", { content: "y" })).toBe("<ref name=a>y</ref>");
  });
});

test("a text that takes the place of another leaves both exact, whichever is in the editor", () => {
  const old = "\n\n== Biography ==\nOld  text.\n\n\n== Sources ==\n<references />\n\n\n";
  const replacement = "[[Category:A]]\n== Biography ==\nNew text.\n* One\n\n== Sources ==\n<references />";
  const { doc, origins } = readWikitext(old);
  const second = readWikitext(replacement, origins);
  expect(second.exact).toBe(true);
  expect(writeWikitext(second.doc, origins)).toBe(replacement);
  expect(writeWikitext(doc, origins)).toBe(old);
  expect(writeWikitext(readWikitext(old, origins).doc, origins)).toBe(old);
});

test("a new table in a text that ends with empty lines has none in its cells", () => {
  const { doc, origins } = readWikitext("Text.\n\n\n");
  const table = readFragment('{| class="wikitable"\n|-\n| a\n| b\n|}');
  const text = writeWikitext(doc.copy(doc.content.append(table)), origins);
  expect(text).toContain("|-\n| a\n| b\n|}");
});

test("a tag inside a link stays inside it when the paragraph changes", () => {
  const { doc, origins, exact } = readWikitext("See [[Smith-1|<u>John</u>]] here.");
  expect(exact).toBe(true);
  expect(doc.firstChild.type.name).toBe("paragraph");
  const { tr } = EditorState.create({ doc });
  expect(writeWikitext(tr.insertText("Do s", 1, 2).doc, origins)).toBe("Do see [[Smith-1|<u>John</u>]] here.");
});

describe("a table with colons in front", () => {
  const TABLE = '::{| border="1"\n|-\n|<b>Name</b>||Age\n|-\n|Milton||35\n|}';

  test("is a table, as on WikiTree", () => {
    const { doc, exact, origins } = readWikitext(`:: Place\n${TABLE}\n\n: Next`);
    expect(exact).toBe(true);
    expect(doc.children.map((node) => node.type.name)).toEqual(["list_item", "table", "list_item"]);
    expect(doc.child(1).textContent).toBe("NameAgeMilton35");
    let at = null;
    doc.descendants((node, pos) => {
      if (node.isText && node.text === "Milton") at = pos;
    });
    const changed = EditorState.create({ doc }).tr.insertText("John", at, at + 6).doc;
    expect(writeWikitext(changed, origins)).toBe(`:: Place\n${TABLE.replace("Milton", "John")}\n\n: Next`);
  });

  test("with a space after them it's only text, as on WikiTree", () => {
    const { doc, exact } = readWikitext(":: {| border=1\n| a\n|}");
    expect(exact).toBe(true);
    expect(doc.firstChild.type.name).toBe("list_item");
  });

  test("one inside another table keeps the outer one whole", () => {
    const { doc, exact } = readWikitext("{|\n| a\n:{|\n| b\n|}\n|}\n\nAfter");
    expect(exact).toBe(true);
    expect(doc.children.map((node) => node.type.name)).toEqual(["wiki_block", "paragraph"]);
  });
});
