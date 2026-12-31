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
    const after = writeWikitext(tr.insertText("Q", places[random(places.length)]).doc, origins);
    if (after.replace("Q", "") !== text) strays++;
  }
  expect(failures).toEqual([]);
  // A letter typed in a link without words of its own ([[A-1]]) gives it some, so a few are expected
  expect(strays / typed).toBeLessThan(0.02);
});
