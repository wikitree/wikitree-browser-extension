import { applyCorrections, findCorrections, formatParams } from "./corrections";

const list = [
  { description: "Headings", actions: [{ action: "replaceRegEx", from: "^==\\s*Biografy\\s*==", flags: "gm", to: "== Biography ==", description: "spelling" }] },
  { description: "Spaces", actions: [{ action: "replaceRegEx", from: " +$", flags: "gm", to: "", description: "at the end" }, { action: "replace", from: "teh", to: "the", description: "typo" }] },
  { description: "Unknown", actions: [{ action: "explode" }] },
  { description: "Bad", actions: [{ action: "replaceRegEx", from: "(", flags: "", to: "" }] },
  { description: "Everything", actions: [{ action: "replaceRegEx", from: "[^]*", flags: "", to: "" }] },
];

test("only the corrections that change something are found", () => {
  expect(findCorrections("== Biografy ==\nteh end", list).map(({ correction, done }) => [correction.description, done])).toEqual([
    ["Headings", ["spelling"]],
    ["Spaces", ["typo"]],
  ]);
  expect(findCorrections("Fine", list)).toEqual([]);
  expect(findCorrections("Fine", undefined)).toEqual([]);
});

test("the chosen ones are made", () => {
  const text = "== Biografy ==  \nteh end";
  expect(applyCorrections(text, [list[1]])).toBe("== Biografy ==\nthe end");
  expect(applyCorrections(text, list)).toBe("== Biography ==\nthe end");
});

test("template values", () => {
  expect(formatParams("{{Image\n | file =  a.jpg\n|caption=x | y\n}}")).toBe("{{Image\n|file= a.jpg\n|caption= x | y\n}}");
  expect(formatParams("{{Born in|Leeds}}")).toBe("{{Born in|Leeds}}");
});
