/* Bold and italics written as tags are changed to WikiTree's apostrophes, and nothing else changes with them. */
import { EditorState } from "prosemirror-state";
import { fixIssue } from "./changes";
import { findIssues } from "./checks";
import { readFragment, readWikitext, withApostrophes, writeWikitext } from "./converter";
import { schema } from "./schema";

const words = (doc) => doc.textBetween(0, doc.content.size, "", ({ attrs }) => (attrs.raw === "&#39;" ? "'" : "")).replace(/\s+/g, "");

function change(text) {
  const { doc, origins, exact } = readWikitext(text);
  expect(exact).toBe(true);
  return writeWikitext(withApostrophes(doc, origins), origins);
}

test.each([
  ["The <i>Mary Ann</i> sailed.", "The ''Mary Ann'' sailed."],
  ["A <b>bold</b> and <strong>strong</strong> word", "A '''bold''' and '''strong''' word"],
  ["<B>Census</B> <EM>of 1851</em>", "'''Census''' ''of 1851''"],
  ["<b><i>Both</i></b>", "'''''Both'''''"],
  ["<i>one\ntwo</i>", "''one''\n''two''"],
  ["the ship's <i>crew</i>", "the ship's ''crew''"],
  ["<u>under <i>and</i></u>", "<u>under ''and''</u>"],
  ["* An <i>item</i>\n* Another", "* An ''item''\n* Another"],
  ["== <b>Early Life</b> ==", "== '''Early Life''' =="],
  ["See [[Smith-1|<i>John Smith</i>]].", "See ''[[Smith-1|John Smith]]''."],
  ["See [[Smith-1|John <b>Smith</b>]].", "See [[Smith-1|John '''Smith''']]."],
  ["See <u>[[Smith-1|<i>John</i>]] now</u>.", "See <u>''[[Smith-1|John]]'' now</u>."],
  ["{|\n| <b>Name</b> || Age\n|}", "{|\n| '''Name''' || Age\n|}"],
  ["Text.<ref name=\"a\">Jones, <i>A History</i>, p. 3.</ref>", "Text.<ref name=\"a\">Jones, ''A History'', p. 3.</ref>"],
  ["Text.<ref>{{Cite|title=<i>A History</i>}}</ref>", "Text.<ref>{{Cite|title=''A History''}}</ref>"],
  ["Text.<ref> <i> A History </i> by Jones </ref>", "Text.<ref> '' A History '' by Jones </ref>"],
  [" <i>Set out</i> like this", " ''Set out'' like this"],
  ["* <span id='S1'></span><i>[[Space:Book|Book]]</i>, 2004", "* <span id='S1'></span>''[[Space:Book|Book]]'', 2004"],
  ["my <b>five children\n:Jesse and Nancy</b> to them", "my '''five children'''\n:'''Jesse and Nancy''' to them"],
  ["<i>One.\n\nTwo.</i> Three.", "''One.''\n\n''Two.'' Three."],
  ["<b>x <i>y</b> z</i>", "'''x ''y''' z''"],
  ["{{Image|file=a.jpg|caption=On the <i>Mary</i>}}", "{{Image|file=a.jpg|caption=On the ''Mary''}}"],
])("%j becomes %j", (text, expected) => {
  expect(change(text)).toBe(expected);
  expect(findIssues(readWikitext(expected).doc).some(({ fix }) => fix?.type === "apostrophes")).toBe(false);
});

test.each([
  "Only ''this'' and '''that'''.",
  "<nowiki><i>shown</i></nowiki> <!-- <b>hidden</b> -->",
  '<i style="color:red">styled</i>',
  "<u>under</u> x<sup>2</sup>",
  "<i>never closed",
  "<i>One.\n\n== Heading ==\nTwo.</i>",
  "[[Smith-1|<u>John</u>]] and <s>[[Smith-2|<u>Ann</u> <sup>2</sup>]]</s>",
])("%j stays", (text) => expect(change(text)).toBe(text));

test.each([
  ["l'<i>amour</i>", "l&#39;''amour''"],
  ["<i>'tis</i> so", "''<nowiki/>'tis'' so"],
  ["<b>Jones'</b> farm", "'''Jones'''' farm"],
  ["<i>the boys'</i> school", "''the boys&#39;'' school"],
  ["<b>John</b>'s farm", "'''John'''<nowiki/>'s farm"],
])("an apostrophe next to the tags isn't counted with them: %j", (text, expected) => {
  expect(change(text)).toBe(expected);
  expect(findIssues(readWikitext(expected).doc).some(({ message }) => /never closed/.test(message))).toBe(false);
});

test("a line that can't be changed doesn't keep the others from it", () => {
  const { doc, origins } = readWikitext("A <i>ship</i>.\n\n''Stray <i>'x</i>'\n\nA <b>farm</b>.");
  const text = writeWikitext(withApostrophes(doc, origins), origins);
  expect(text).toMatch(/^A ''ship''\./);
  expect(text).toMatch(/A '''farm'''\.$/);
});

test("lines without tags aren't rewritten", () => {
  const odd = "==Biography==\n:*  Odd   spacing , [[ Smith-1 |x]]\n\n\n\n";
  expect(change(`${odd}<i>One</i>.\n\n${odd}`)).toBe(`${odd}''One''.\n\n${odd}`);
});

test("the check names the tags and its button changes them all", () => {
  const { doc, origins } = readWikitext("== Biography ==\n<i>One</i> and <b>two</b>.<ref>In <em>Three</em></ref>\n\n== Sources ==\n<references />\n");
  const issue = findIssues(doc).find(({ fix }) => fix?.type === "apostrophes");
  expect(issue.message).toBe("WikiTree uses apostrophes instead of <i>, <b> and <em> tags: two for ''italics'' and three for '''bold'''.");
  const tr = fixIssue(EditorState.create({ doc }), issue);
  expect(writeWikitext(tr.doc, origins)).toContain("''One'' and '''two'''.<ref>In ''Three''</ref>");
  expect(findIssues(tr.doc).some(({ message }) => /<(?:i|b|em)>/.test(message))).toBe(false);
});

test("pasted wikitext gets apostrophes too", () => {
  const text = writeWikitext(schema.nodes.doc.create(null, readFragment("A <i>ship</i>.<ref>In <b>x</b></ref>")));
  expect(text).toBe("A ''ship''.<ref>In '''x'''</ref>");
});

test("random text keeps its words", () => {
  let seed = 11;
  const random = (below) => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return (seed >> 8) % below;
  };
  const pieces = ["<i>", "</i>", "<b>", "</b>", "<em>", "</em>", "''", "'''", "'", "word ", "a", " ", "\n", "\n\n", "* ", "<u>", "</u>", "<ref>", "</ref>", "[[A-1|b]]", "<br>", "{{x|<i>y</i>}}"];
  const lost = [];
  const kept = [];
  let changed = 0;
  for (let i = 0; i < 4000; i++) {
    const text = Array.from({ length: random(16) + 3 }, () => pieces[random(pieces.length)]).join("");
    const { doc, origins, exact } = readWikitext(text);
    if (!exact) continue;
    const after = withApostrophes(doc, origins);
    if (after !== doc) changed++;
    const result = readWikitext(writeWikitext(after, origins));
    if (!result.exact || words(result.doc) !== words(doc)) lost.push(text);
    // (next to stray apostrophes, tags can't be changed without changing what's bold)
    if (after === doc && !text.replace(/<[^>]*>/g, "").includes("''") && findIssues(doc).some(({ fix }) => fix?.type === "apostrophes")) kept.push(text);
  }
  expect(lost).toEqual([]);
  expect(kept).toEqual([]);
  expect(changed).toBeGreaterThan(300);
});

test("a tag that's never closed can be removed", () => {
  const { doc, origins } = readWikitext("== Biography ==\n<I>Book, 1901.\n\n== Sources ==\n<references />\n");
  const issue = findIssues(doc).find(({ message }) => message === "This <i> is never closed.");
  expect(writeWikitext(fixIssue(EditorState.create({ doc }), issue).doc, origins)).toContain("\nBook, 1901.\n");
});

test.each([
  ["x\n<i>\nGeorge\nWebb\n</i>\ny", "x\n''George''\n''Webb''\ny"],
  ["<ref>Page: 6\n<i>\nGeorge\nWebb.</i></ref>", "<ref>Page: 6\n''George''\n''Webb.''</ref>"],
  ["<ref>Page: 6\n<i>\nGeorge\n\nWebb\n</i></ref>", "<ref>Page: 6\n''George''\n\n''Webb''</ref>"],
  ["<i>a</i>\n<i>\nb\n\nc</i>", "''a''\n''b''\n\n''c''"],
  ["a <i>\n\nb\n\n</i> c", "a\n\n''b''\n\nc"],
  ["<i>\nTitle <b>x</b>\n</i>\n<b>\nq\n</b>", "''Title '''x'''''\n'''q'''"],
  ["a\n<i>\n</i>\nb", "a\nb"],
])("a tag alone on a line doesn't leave an empty line: %j", (text, expected) => {
  expect(change(text)).toBe(expected);
});
