import templates from "../../../public/features/wtPlus/templatesExp.json";
import { prepareBioCheck, runBioCheck } from "./bioCheckIssues";
import { findIssues } from "./checks";
import { readWikitext } from "./converter";

const page = ({ birth = "1 Jan 1850", place = "Kent, England" } = {}) => {
  document.body.innerHTML = `<input id="mBirthDate" value="${birth}"><input id="mDeathDate"><input id="mBirthLocation" value="${place}"><input id="mDeathLocation">`;
};
function check(text) {
  const { doc } = readWikitext(text);
  const result = runBioCheck(text, doc, findIssues(doc, { isProfile: true }));
  const shown = result.issues.map(({ message, from, to }) => [message, from === null ? null : doc.textBetween(from, to, " ", "*")]);
  return { ...result, shown, messages: result.issues.map((issue) => issue.message) };
}
const bio = (text, sources = "") => `== Biography ==\n${text}\n\n== Sources ==\n<references />\n${sources}`;
const GOOD = "<ref>England and Wales Census, 1881, Brighton, Sussex, RG11/1089, folio 5, page 3</ref>";

beforeAll(() => prepareBioCheck(templates.templates));
beforeEach(() => page());

test("a sourced biography has nothing to point out", () => {
  const { issues, score } = check(bio(`John was born in 1850.${GOOD}`));
  expect(issues).toEqual([]);
  expect(typeof score).toBe("number");
});

test("no sources", () => {
  expect(check(bio("John was born in 1850.")).messages).toContain("Profile may be unsourced.");
});

test("weak sources are shown where they are, each in its own place", () => {
  const { shown } = check(bio(`John.<ref>Ancestry.com</ref> He died.${GOOD}`, "* Ancestry family trees\n"));
  expect(shown).toEqual([
    [expect.stringContaining("isn't clearly identified: “Ancestry family trees”"), "Ancestry family trees"],
    [expect.stringContaining("isn't clearly identified: “Ancestry.com”"), "*"],
  ]);
});

test("what the editor's checks already say isn't repeated", () => {
  const { messages } = check(`John.${GOOD} Again<ref name="x" />`);
  expect(messages.filter((message) => /Missing|citation/.test(message))).toEqual([]);
});

test("a tag the editor's own tip names isn't reported again", () => {
  expect(check(bio(`A <big>word</big>.${GOOD}`)).messages.filter((message) => /HTML tag/.test(message))).toEqual([]);
});

test("things in the wrong place are found in the text", () => {
  const { shown } = check(`{{Died Young}}\n${bio(`John.${GOOD}`)}`);
  expect(shown.some(([message, text]) => /Died Young/i.test(message) && text !== null)).toBe(true);
});

test("the page's dates count", () => {
  page({ birth: "1 Jan 1650" });
  expect(check(bio(`John.<ref>Ancestry.com</ref>`)).messages.join()).toContain("isn't reliable or clearly identified");
});

test("the same message for many places is one item", () => {
  const lines = [1, 2, 3].map((n) => `* Source: <span id='S${n}'>S${n}</span> Book ${n}\n`).join("");
  const { messages, shown } = check(bio("John.<ref>Source:</ref> He died.<ref>Source: </ref>", lines));
  expect(messages.filter((message) => /HTML tag/.test(message))).toEqual([expect.stringMatching(/^3 lines contain an HTML tag that is not recommended, such as: \* Source/)]);
  expect(shown.filter(([message]) => /“Source:”/.test(message))).toEqual([[expect.stringMatching(/^2 sources aren't/), "*"]]);
});

describe("where Bio Check's messages take you", () => {
  function find(text, wanted) {
    const { doc } = readWikitext(text);
    const { issues } = runBioCheck(text, doc, findIssues(doc, { isProfile: true }));
    const issue = issues.find(({ message }) => wanted.test(message));
    if (!issue) throw new Error(`Only: ${issues.map(({ message }) => message).join("\n")}`);
    if (issue.from === null) return [issue.message, null];
    const read = ({ from, to }) => doc.textBetween(from, to, " ", ({ attrs }) => attrs.raw ?? " ");
    return [issue.message, (issue.places || [issue]).map(read)];
  }

  test("every line with a tag, also when some are the same", () => {
    const line = (id) => `* <span id='${id}'></span>''A Book about ${id}'' (New York)\n`;
    const [message, places] = find(bio(`John.${GOOD}`, ["DRCHNJ", "VanWinkle", "CNYGBS", "DRCHNJ", "Wardell"].map(line).join("")), /HTML tag/);
    expect(message).toMatch(/^5 lines contain/);
    expect(places).toEqual(["DRCHNJ", "VanWinkle", "CNYGBS", "DRCHNJ", "Wardell"].map((id) => `<span id='${id}'></span>`));
  });

  test.each([
    ["one tag, in the second line of a paragraph", bio(`John was born.${GOOD}\nHe <span id="a">was</span> here.`), /HTML tag/, ["was"]],
    ["all of the same weak source", bio("John.<ref>Source:</ref> He died.<ref>Source: </ref>"), /sources aren't/, ["<ref>Source:</ref>", "<ref>Source: </ref>"]],
    ["a second Biography heading", `${bio(`John.${GOOD}`)}\n== Biography ==\nMore.`, /^Multiple Biography/, ["Biography"]],
    ["a category in the wrong place", bio(`John.${GOOD}\n[[Category: Kent, England]]\n`), /before \[\[Cat/i, ["[[Category: Kent, England]]"]],
    ["lines above the list of sources", `== Biography ==\nJohn.${GOOD}\n\n== Sources ==\n* A Book of Kent\n* Another\n<references />\n`, /between Sources/, ["A Book of Kent", "Another"]],
    ["a sub-heading for Sources", `== Biography ==\nJohn.${GOOD}\n\n=== Sources ===\n<references />\n`, /^Sources subsection/, ["Sources"]],
    ["an email address", bio(`Ask jo@example.com about it.${GOOD}`), /email/, ["jo@example.com"]],
  ])("%s", (name, text, wanted, places) => {
    expect(find(text, wanted)[1]).toEqual(places);
  });
});
