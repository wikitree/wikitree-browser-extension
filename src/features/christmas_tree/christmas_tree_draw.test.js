import { baubleCount, drawTree, isSummerChristmas, litPattern, presentPile, rowDescription } from "./christmas_tree_draw";

const row = (key, total, dark, label = `Degree ${key}`) => ({ key, label, total, dark, lit: total - dark });
const count = (svg, className) => (svg.match(new RegExp(`class="${className}"`, "g")) || []).length;

test("litPattern spreads the lit baubles along the row", () => {
  expect(litPattern(2, 4)).toEqual([false, true, false, true]);
  expect(litPattern(0, 3)).toEqual([false, false, false]);
  expect(litPattern(3, 3)).toEqual([true, true, true]);
  expect(litPattern(1, 5).filter(Boolean)).toHaveLength(1);
});

test("baubleCount: more room lower down, never more baubles than people", () => {
  expect(baubleCount(0, 7, 1000)).toBeLessThan(baubleCount(6, 7, 1000));
  expect(baubleCount(6, 7, 3)).toBe(3);
  expect(baubleCount(0, 7, 1)).toBe(1);
});

test("rowDescription", () => {
  expect(rowDescription(row("3", 412, 37), "relatives")).toBe("Degree 3: 412 relatives, 37 need help");
  expect(rowDescription(row("1", 5, 1), "relatives")).toBe("Degree 1: 5 relatives, 1 needs help");
  expect(rowDescription(row("1", 5, 0), "relatives")).toBe("Degree 1: 5 relatives, all lit");
});

describe("drawTree", () => {
  test("a tier per row, top first in the data, each clickable with its row key", () => {
    const svg = drawTree([row("1", 10, 0), row("2", 40, 40), row("3", 200, 100)], { noun: "relatives" });
    expect(svg.startsWith("<svg")).toBe(true);
    expect(svg.match(/data-row="(\d)"/g)).toEqual(['data-row="3"', 'data-row="2"', 'data-row="1"']);
    expect(svg).toContain('aria-label="Degree 2: 40 relatives, 40 need help"');
  });

  test("lit and dark baubles follow each row", () => {
    const allLit = drawTree([row("1", 4, 0)]);
    expect(count(allLit, "ct-dark")).toBe(0);
    expect(count(allLit, "ct-lit")).toBe(baubleCount(0, 1, 4));
    const allDark = drawTree([row("1", 4, 4)]);
    expect(count(allDark, "ct-lit")).toBe(0);
    const someDark = drawTree([row("1", 1000, 1)]);
    expect(count(someDark, "ct-dark")).toBe(1);
  });

  test("the star", () => {
    expect(drawTree([row("1", 3, 0)], { starLit: true })).toContain("ct-star-lit");
    expect(drawTree([row("1", 3, 0)], { starLit: false })).not.toContain("ct-star-lit");
  });

  test("labels are escaped, and an empty list still draws", () => {
    expect(drawTree([row("1", 2, 1, `Degree <1> & "you"`)])).toContain("Degree &lt;1&gt; &amp; &quot;you&quot;");
    expect(drawTree([])).toContain("</svg>");
  });
});

test("a summer Christmas south of the equator: sun, sand, a surfing Santa and the reindeer resting; at home, an evening sleigh ride", () => {
  expect(isSummerChristmas("Australia/Sydney")).toBe(true);
  expect(isSummerChristmas("Australia/Perth")).toBe(true);
  expect(isSummerChristmas("Pacific/Auckland")).toBe(true);
  expect(isSummerChristmas("Africa/Johannesburg")).toBe(true);
  expect(isSummerChristmas("America/Sao_Paulo")).toBe(true);
  expect(isSummerChristmas("America/Argentina/Buenos_Aires")).toBe(true);
  expect(isSummerChristmas("America/Santiago")).toBe(true);
  expect(isSummerChristmas("Africa/Lagos")).toBe(false); // north of the equator
  expect(isSummerChristmas("America/Bogota")).toBe(false);
  expect(isSummerChristmas("Australia")).toBe(false); // only real zone names
  expect(isSummerChristmas("Europe/London")).toBe(false);
  expect(isSummerChristmas("America/New_York")).toBe(false);
  expect(isSummerChristmas("")).toBe(false);
  const rows = [row(1, 4, 1)];
  const summer = drawTree(rows, { summer: true });
  const winter = drawTree(rows);
  expect(summer).toContain("#f6d79d"); // sand
  expect(summer).toContain('fill="#8b5a2b"'); // the reindeer, on their day off
  expect(winter).toContain('fill="#8b5a2b"'); // the reindeer, pulling the sleigh
  expect(winter).toContain('fill="#fff6d5"'); // the moon: they fly in the evening
  expect(summer).not.toContain('fill="#fff6d5"');
  expect(winter).not.toContain("#f6d79d");
  expect(count(summer, "ct-lit") + count(summer, "ct-dark")).toBe(count(winter, "ct-lit") + count(winter, "ct-dark"));
});

test("rowDescription says one profile, not one profiles", () => {
  expect(rowDescription(row("early", 1, 1, "Before 1500"), "profiles")).toBe("Before 1500: 1 profile, 1 needs help");
  expect(rowDescription(row(1, 1, 0), "relatives")).toBe("Degree 1: 1 relative, all lit");
  expect(rowDescription(row(2, 3, 2), "relatives")).toBe("Degree 2: 3 relatives, 2 need help");
});

test("animated: falling snow, glints and star rays on screen; the still drawing (Save picture) has none", () => {
  const rows = [row("1", 4, 1), row("2", 10, 3)];
  const still = drawTree(rows, { starLit: true });
  const moving = drawTree(rows, { starLit: true, animated: true });
  for (const part of ["ct-flake", "ct-glint", "ct-star-rays", "ct-animated", "--ct-h"]) {
    expect(still).not.toContain(part);
    expect(moving).toContain(part);
  }
  // The same baubles, lit and dark, either way
  expect(count(moving, "ct-lit")).toBe(count(still, "ct-lit"));
  expect(count(moving, "ct-dark")).toBe(count(still, "ct-dark"));
  expect(count(moving, "ct-bulb")).toBe(count(still, "ct-lit"));
  // The same scatter every time, so a redraw doesn't move the snow
  expect(drawTree(rows, { animated: true })).toBe(drawTree(rows, { animated: true }));
  // No star rays while the star is out; no snow on the beach
  expect(drawTree(rows, { animated: true })).not.toContain("ct-star-rays");
  expect(drawTree(rows, { animated: true, summer: true })).not.toContain("ct-flake");
  // Santa is findable for a click in both scenes
  expect(moving).toContain("ct-santa ct-sleigh");
  expect(drawTree(rows, { summer: true })).toContain("ct-santa ct-surfer");
});

test("presents: one under the tree for each door done, clickable, with its label; Christmas Day's is the big one", () => {
  const rows = [row("1", 4, 1), row("2", 10, 3)];
  expect(drawTree(rows)).not.toContain("ct-present");
  const presents = [
    { door: 1, label: "Door 1: Bea <Brown> (1900–1980), parent added. Thank you!" },
    { door: 2, label: "Door 2: someone" },
    { door: 25, label: "Door 25: a Christmas Day relative" },
  ];
  const svg = drawTree(rows, { presents });
  expect(count(svg, "ct-present")).toBe(3);
  expect(svg).toContain('data-door="25"');
  expect(svg).toContain("Bea &lt;Brown&gt;");
  // In both scenes, and in the still picture (Save picture) too
  expect(count(drawTree(rows, { presents, summer: true }), "ct-present")).toBe(3);
  // The big one is drawn last, in front
  const pile = presentPile(presents, 180, 100);
  expect(pile.lastIndexOf("data-door")).toBe(pile.indexOf('data-door="25"'));
  // 24 places for doors 1-24, plus Christmas Day's: none left out, all inside the picture
  const all = Array.from({ length: 25 }, (_, i) => ({ door: i + 1, label: `Door ${i + 1}` }));
  const full = presentPile(all, 180, 100);
  expect(count(full, "ct-present")).toBe(25);
  const boxes = [...full.matchAll(/<g class="ct-present" data-door="(\d+)"><title>[^<]*<\/title><rect x="([\d.-]+)" y="([\d.-]+)" width="([\d.]+)"/g)];
  expect(boxes).toHaveLength(25);
  for (const [, , x, , width] of boxes) {
    expect(Number(x)).toBeGreaterThanOrEqual(0);
    expect(Number(x) + Number(width)).toBeLessThanOrEqual(360);
  }
  // The same pile every time
  expect(presentPile(all, 180, 100)).toBe(full);
});

test("art: the scenery pictures replace the drawn sky, moon, sun, sleigh and resting reindeer; Santa still moves", () => {
  const rows = [row("1", 4, 1), row("2", 10, 3)];
  const art = {
    winterSky: "ext/winter_sky.webp",
    winterHorizon: "ext/winter_horizon.webp",
    sleigh: "ext/sleigh.webp",
    summerSky: "ext/summer_sky.webp",
    summerHorizon: "ext/summer_horizon.webp",
    reindeer: "ext/reindeer.webp",
  };
  const pictures = (svg) => [...svg.matchAll(/<image href="([^"]+)"/g)].map((m) => m[1]);
  const winter = drawTree(rows, { art, animated: true });
  const summer = drawTree(rows, { art, summer: true, animated: true });
  expect(pictures(winter)).toEqual([art.winterSky, art.winterHorizon, art.sleigh]);
  expect(pictures(summer)).toEqual([art.summerSky, art.summerHorizon, art.reindeer]);
  // The pictures stand in for the drawn moon, sun and umbrella, and the drawn sleigh team
  expect(winter).not.toContain('fill="#fff6d5"');
  expect(summer).not.toContain("ct-sun");
  expect(winter).not.toContain('fill="#8b5a2b"');
  expect(summer).not.toContain('fill="#8b5a2b"');
  // Santa's sleigh picture is in the group a click and the lap move; the drawn surfer stays
  expect(winter).toMatch(/<g class="ct-santa ct-sleigh"><image href="ext\/sleigh.webp"/);
  expect(summer).toContain("ct-santa ct-surfer");
  // The sky is clipped to the picture's rounded corners and keeps its top (the moon) whatever the height
  expect(winter).toContain('<clipPath id="ct-frame">');
  expect(winter).toContain('preserveAspectRatio="xMidYMin slice" clip-path="url(#ct-frame)"');
  // URLs are escaped
  expect(drawTree(rows, { art: { ...art, winterSky: 'a"b&c' } })).toContain('href="a&quot;b&amp;c"');
  // Without art, nothing changes
  expect(pictures(drawTree(rows))).toEqual([]);
  expect(drawTree(rows)).not.toContain("ct-frame");
});
