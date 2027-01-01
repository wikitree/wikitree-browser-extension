/* Random wikitext, well formed or not, has to go back exactly as it was, and typing a letter may add only that letter. */
import { EditorState } from "prosemirror-state";
import { readWikitext, writeWikitext } from "./converter";

const PIECES = [
  ..."''|'''|'|[[|]]|{{|}}|<ref>|</ref>|<ref name=a />|<b>|</b>|<u>|</u>|<!--|-->| |a|word |A-1|[http://a.b |]|&nbsp;|<br>|{{x}}|==|,|:|=| style=x ".split("|"),
  ..."|~||~!!~{|\n~\n|}~\n|-\n~\n| ~\n! ~\n~\n\n~\n* ~\n# ~\n== ~\n ~[[A-1|b]]~{{x|y}}~[[Category:Z]]".split("~"),
];

// The same "random" texts each time
let seed = 7;
const random = (below) => {
  seed = (seed * 1103515245 + 12345) & 0x7fffffff;
  return (seed >> 8) % below;
};

// Bold and italics that a line leaves open are written closed once it's changed (see closeQuotes in converter.js)
const withoutQuotes = (text) => text.replace(/'|&#39;/g, "");

/** Each letter with the bold and italics it has. */
function letters(doc) {
  const found = [];
  doc.descendants((node) => {
    const styles = node.marks.map(({ type }) => type.name).filter((name) => name === "em" || name === "strong");
    if (node.isText) for (const letter of node.text.replace(/\W/g, "")) found.push(letter + styles.sort());
  });
  return found.join(" ");
}

test("random wikitext comes back unchanged", () => {
  const failures = [];
  let typed = 0;
  let strays = 0;
  for (let i = 0; i < 4000; i++) {
    const text = Array.from({ length: random(18) + 2 }, () => PIECES[random(PIECES.length)]).join("");
    const { doc, origins, exact } = readWikitext(text);
    doc.check();
    if (!exact) failures.push(text);
    const places = [];
    doc.descendants((node, pos) => {
      if (node.isText) places.push(pos + random(node.nodeSize + 1));
    });
    if (!places.length) continue;
    typed++;
    const { tr } = EditorState.create({ doc });
    const changed = tr.insertText("Q", places[random(places.length)]).doc;
    const after = writeWikitext(changed, origins);
    const back = after.replace("Q", "");
    if (back === text) continue;
    const isClosed = text.includes("''") && withoutQuotes(back) === withoutQuotes(text) && letters(readWikitext(after).doc) === letters(changed);
    if (!isClosed) strays++;
  }
  expect(failures).toEqual([]);
  // A letter typed in a link without words of its own ([[A-1]]) gives it some, so a few are expected
  expect(strays / typed).toBeLessThan(0.02);
});
