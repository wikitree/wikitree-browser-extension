import { pairTexts } from "./textRows";

const sides = (rows) => [0, 1].map((side) => rows.map((row) => row[side]).filter((line) => line !== null).join("\n"));

test("a line is beside its new version, with an added paragraph above it", () => {
  const before = "Born in Leeds.\n\nPhilip (31) married Martha Teece on 3 September 1855 in Wallasey.\n\nDied.";
  const after =
    "Born in Leeds.\n\nPhilip worked for Laird, shipbuilders in Birkenhead.\n\nPhilip (31) married Martha Teece on 3 September 1855 in the church at Wallasey.\n\nDied.";
  const rows = pairTexts(before, after);
  expect(rows.find(([left]) => /married/.test(left))[1]).toMatch(/married/);
  expect(rows.find(([, right]) => /Laird/.test(right))[0]).toBe(null);
  expect(sides(rows)).toEqual([before, after]);
});

test("nothing is lost or moved, whatever has changed", () => {
  const lines = ["a b c", "", "d e f g", "| x || y", "", "a b d", "* z"];
  let seed = 7;
  const random = (n) => (seed = (seed * 48271) % 2147483647) % n;
  const make = () => Array.from({ length: 1 + random(12) }, () => lines[random(lines.length)]).join("\n");
  for (let i = 0; i < 300; i++) {
    const [before, after] = [make(), make()].map((text) => `${text}\nend`);
    expect(sides(pairTexts(before, after))).toEqual([before, after]);
  }
});
