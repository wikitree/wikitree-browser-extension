/**
 * @jest-environment jsdom
 */
import { hasPrivateChildren, hasPrivateFamily, inferFromFamily, readFamily, stepsFromRecord, wtIdFromHref } from "./familyInference";

const USER = "Jones-2";
const PROFILE = "Smith-1";

// Cut down from a real profile page.
const PAGE = `
<p id="Parents">Son of
  <span id="Father" itemprop="parent"><a href="/wiki/Juvet-7" itemprop="url"><span itemprop="name">Hellik Røraas</span></a></span> and
  <span id="Mother" itemprop="parent"><a href="/wiki/Bakke-61" itemprop="url"><span itemprop="name">Gunhild Røraas</span></a></span>
  <a href="/index.php?title=Special:EditPerson&amp;u=1#Family">edit</a></p>
<p id="Siblings">Brother of <span itemprop="sibling"><a href="/wiki/Røraas-9"><span itemprop="name">Marie Røraas</span></a></span></p>
<div id="Spouses"><div class="spouse">Husband of <span itemprop="spouse"><a href="/wiki/Svalde-7">Aslaug Røraas</a></span></div></div>
<p id="Children">Father of <span itemprop="children"><a href="/wiki/R%C3%B8raas-22">Aud Busengdal</a></span> and
  <span title="Daughter">[private daughter <span>(1930s - unknown)</span>]</span></p>
<div id="ancestor-cell-f"><a href="/wiki/Juvet-7"><img></a><h6><a href="/wiki/Juvet-7">Hellik Juvet</a></h6></div>
<div id="ancestor-cell-fm"><h6><a href="/wiki/Taraldsdatter-43">Mari Taraldsdatter</a></h6><a href="/wiki/Taraldsdatter-43#Ancestors"><span></span></a></div>
<div id="ancestor-cell-mf"><a href="/index.php?title=Special:EditFamily&amp;who=father">Maternal Grandfather?</a></div>
<div id="ancestor-cell-fmff"><ul><li><a href="/wiki/Madson-240">Per Madson</a></li></ul></div>
<div id="descendantsContainer"><ol>
  <li><a href="/wiki/Røraas-22" title="Go to profile for child Røraas-22">Aud</a>
    <a href="/wiki/Røraas-22#Ancestors" title="Go to ancestors of child Røraas-22"></a>
    m. <a href="/wiki/Busengdal-5" title="Go to profile for spouse of child">Ørnulf</a></li>
  <div><ol><li>[private granddaughter]</li>
    <li><a href="/wiki/Busengdal-6" title="Go to profile for child Busengdal-6">Ellen</a></li></ol></div>
</ol></div>`;

test("reads the family on the page", () => {
  document.body.innerHTML = PAGE;
  const family = readFamily(document, "Røraas-12").map(({ id, link, steps, gender }) => [id, link, steps, gender]);
  expect(family).toEqual([
    ["Juvet-7", "ancestor", 1, "Male"],
    ["Bakke-61", "ancestor", 1, "Female"],
    ["Røraas-22", "descendant", 1, ""],
    ["Røraas-9", "sibling", 1, ""],
    ["Svalde-7", "spouse", 1, ""],
    ["Taraldsdatter-43", "ancestor", 2, "Female"],
    ["Busengdal-6", "descendant", 2, ""],
    ["Madson-240", "ancestor", 4, "Male"],
  ]);
  expect(hasPrivateChildren(document)).toBe(true);
  expect(hasPrivateFamily(document)).toBe(true);
});

// Cut down from a profile page with Change Family Lists on.
const CHANGED_LISTS = `<div id="nVitals">
<ol id="parentList">
  <li><span itemprop="Father"><a href="/wiki/Lowton-88" class="ancestor"><span itemprop="name">Peter Lowton</span></a></span></li>
  <li><span itemprop="Mother"><a href="/wiki/Rothwell-1831"><span itemprop="name">Betty Lowton</span></a></span></li></ol>
<ol id="siblingList">
  <li><span itemprop="sibling"><a href="/wiki/Lowton-87" class="ancestor"><span itemprop="name">Ann Eden</span></a></span></li>
  <li id="profilePerson"><span itemprop="sibling"><a href="#n" class="activeProfile" data-wtid="Lowton-89">Mary Lowton</a></span></li></ol>
<ol id="childrenList"><li class="editAction"><span itemprop="children">
  <a href="https://www.wikitree.com/index.php?title=Special:EditFamily&amp;u=1&amp;who=child"><span itemprop="name">[children?]</span></a></span></li></ol></div>`;

describe("with the lists rebuilt by Change Family Lists", () => {
  test("reads the family, and doesn't take [children?] or the profile person for private", () => {
    document.body.innerHTML = CHANGED_LISTS;
    expect(readFamily(document, "Lowton-89").map(({ id, link, gender }) => [id, link, gender])).toEqual([
      ["Lowton-88", "ancestor", "Male"],
      ["Rothwell-1831", "ancestor", "Female"],
      ["Lowton-87", "sibling", ""],
    ]);
    expect(hasPrivateChildren(document)).toBe(false);
    expect(hasPrivateFamily(document)).toBe(false);
  });

  test("private people have no link", () => {
    document.body.innerHTML = `<span itemprop="children" class="privateChild"><span itemprop="name">[private son]</span></span>`;
    expect(hasPrivateChildren(document)).toBe(true);
    document.body.innerHTML = `<span itemprop="Father"><a itemprop="url"><span itemprop="name">[private father]</span></a></span>`;
    expect(hasPrivateFamily(document)).toBe(true);
  });

  test.each([
    ["Lowton-88", "5th great grandfather", 7],
    ["Lowton-87", "4th great grandmother", 6],
  ])("a 5th great-grandfather's daughter is at 7, knowing only %s", (id, relationship, distance) => {
    document.body.innerHTML = CHANGED_LISTS;
    const known = new Map([[id, { relationship, distance }]]);
    const result = inferFromFamily(readFamily(document, "Lowton-89"), known, USER, "Lowton-89", {
      privateChildren: hasPrivateChildren(document),
    });
    expect(result).toMatchObject({ distance: 7, isCertain: true, steps: { up: 7, down: 1 } });
  });
});

test("reads WikiTree IDs from links", () => {
  expect(wtIdFromHref("https://www.wikitree.com/wiki/Van_Dyke-1#Ancestors")).toBe("Van_Dyke-1");
  expect(wtIdFromHref("/wiki/Help:Photos_FAQ")).toBe("");
});

test.each([
  ["father", 1, 0],
  ["grandmother", 2, 0],
  ["great grandfather", 3, 0],
  ["4th great-grandfather", 6, 0],
  ["great granddaughter", 0, 3],
  ["sister", 1, 1],
  ["uncle", 2, 1],
  ["aunt or uncle", 2, 1],
  ["granduncle", 3, 1],
  ["2nd great grandaunt", 5, 1],
  ["grandnephew", 1, 3],
  ["cousin", 2, 2],
  ["3rd cousin", 4, 4],
])("%s is %i up, %i down", (relationship, up, down) => {
  expect(stepsFromRecord({ relationship })).toEqual({ up, down });
});

test("reads which way a cousin is removed from the common ancestors", () => {
  const relationship = "1st cousin once removed";
  expect(stepsFromRecord({ relationship })).toBeNull();
  expect(stepsFromRecord({ relationship, commonAncestors: [{ path1Length: 3, path2Length: 2 }] })).toEqual({
    up: 3,
    down: 2,
  });
});

test.each(["", "great uncle", "bio father", "father and 2nd cousin", "wife", "self"])(
  "'%s' gives no steps",
  (relationship) => expect(stepsFromRecord({ relationship })).toBeNull()
);

// [what the family member is to the profile, what they are to the user, distance, profile's distance, its steps]
const member = (id, link, steps = 1) => ({ id, name: id, gender: "Male", link, steps });
test.each([
  ["descendant", 1, "4th great grandfather", 6, 7, { up: 7, down: 0 }],
  ["descendant", 2, "father", 1, 3, { up: 3, down: 0 }],
  ["descendant", 1, "2nd cousin", 5, 6, null],
  ["sibling", 1, "grandfather", 2, 3, { up: 3, down: 1 }],
  ["sibling", 1, "2nd cousin", 5, 6, null],
  ["ancestor", 1, "grandfather", 2, 2, { up: 2, down: 1 }],
  ["ancestor", 2, "grandfather", 2, 4, null],
  ["ancestor", 1, "2nd cousin", 5, 6, { up: 3, down: 4 }],
  ["spouse", 1, "granduncle", 3, 4, null],
])("%s (%i steps) who is the user's %s", (link, steps, relationship, distance, expected, expectedSteps) => {
  const result = inferFromFamily([member("A-1", link, steps)], new Map([["A-1", { relationship, distance }]]), USER, PROFILE);
  expect(result.distance).toBe(expected);
  expect(result.steps).toEqual(expectedSteps);
});

test("the user's own new parent and child", () => {
  expect(inferFromFamily([member(USER, "descendant")], new Map(), USER, PROFILE)).toMatchObject({
    distance: 1,
    steps: { up: 1, down: 0 },
  });
  expect(inferFromFamily([member(USER, "ancestor")], new Map(), USER, PROFILE)).toMatchObject({
    distance: 1,
    steps: { up: 0, down: 1 },
    commonAncestors: [],
  });
});

test("an ancestor's child with an unknown child may be the user's own ancestor, so isn't called an uncle", () => {
  const known = new Map([["A-1", { relationship: "grandfather", distance: 2 }]]);
  const father = member("A-1", "ancestor");
  expect(inferFromFamily([father, member("C-1", "descendant")], known, USER, PROFILE).steps).toBeNull();
  expect(inferFromFamily([father], known, USER, PROFILE, { privateChildren: true }).steps).toBeNull();
  known.set("C-1", { relationship: "cousin", distance: 3 });
  expect(inferFromFamily([father, member("C-1", "descendant")], known, USER, PROFILE).steps).toEqual({ up: 2, down: 1 });
});

test("the closest family member wins, and both parents are common ancestors", () => {
  const known = new Map([
    ["A-1", { relationship: "grandfather", distance: 2 }],
    ["B-1", { relationship: "grandmother", distance: 2 }],
    ["S-1", { distance: 9 }],
  ]);
  const family = [member("S-1", "spouse"), member("A-1", "ancestor"), { ...member("B-1", "ancestor"), name: "<b>" }];
  const result = inferFromFamily(family, known, USER, PROFILE);
  expect(result).toMatchObject({ distance: 2, steps: { up: 2, down: 1 } });
  expect(result.commonAncestors).toMatchObject([
    { path1Length: 2, path2Length: 1, ancestor: { mName: "A-1" } },
    { path1Length: 2, path2Length: 1, ancestor: { mName: "B-1", mDerived: { LongNameWithDates: "&lt;b&gt;" } } },
  ]);
});

describe("whether the distance is certain", () => {
  const father = member("F-1", "ancestor");
  const son = member("S-1", "descendant");
  const infer = (family, known, unlinked) =>
    inferFromFamily(family, new Map(Object.entries(known)), USER, PROFILE, unlinked);

  test("not if the way may go through an unknown family member", () => {
    expect(infer([father, son], { "S-1": { distance: 20 } })).toMatchObject({ distance: 21, isCertain: false });
    const unlinked = { privateFamily: true };
    expect(infer([son], { "S-1": { distance: 20 } }, unlinked)).toMatchObject({ distance: 21, isCertain: false });
  });

  test("if all the close family are known", () => {
    const known = { "S-1": { distance: 20 }, "F-1": { distance: 18 } };
    expect(infer([father, son], known)).toMatchObject({ distance: 19, isCertain: true });
  });

  test("if a family member would otherwise be closer than they are", () => {
    const known = { "S-1": { distance: 20 }, "F-1": { distance: 18 } };
    const wife = member("W-1", "spouse");
    expect(infer([father, son, wife], known)).toMatchObject({ distance: 19, isCertain: true });
  });

  test("if it follows a bloodline that is the shortest way", () => {
    const relationship = "4th great grandfather";
    expect(infer([father, son], { "S-1": { distance: 6, relationship } })).toMatchObject({ distance: 7, isCertain: true });
    expect(infer([father, son], { "S-1": { distance: 4, relationship } })).toMatchObject({ distance: 5, isCertain: false });
  });

  test("not if it comes from another upper limit", () => {
    expect(infer([son], { "S-1": { atMost: 20 } })).toMatchObject({ distance: 21, isCertain: false });
  });

  test("if the user is in the close family", () => {
    expect(infer([father, member(USER, "spouse")], {})).toMatchObject({ distance: 1, isCertain: true });
  });
});

test("goes through the closest family member: John is at 5 and his mother at 6, so his father is at 6, not 7", () => {
  const john = member("John-1", "descendant");
  const mother = member("Mother-1", "spouse");
  const known = new Map([
    ["John-1", { distance: 5 }],
    ["Mother-1", { distance: 6 }],
  ]);
  [
    [john, mother],
    [mother, john],
  ].forEach((family) => {
    expect(inferFromFamily(family, known, USER, PROFILE)).toMatchObject({ distance: 6, isCertain: true, via: { id: "John-1" } });
  });
});

describe("relationships proved by a family member's saved common ancestors", () => {
  const shared = (id, path1Length, path2Length) => ({ path1Length, path2Length, ancestor: { mName: id } });
  const infer = (family, id, relationship, distance, commonAncestors) =>
    inferFromFamily(family, new Map([[id, { relationship, distance, commonAncestors }]]), USER, PROFILE);
  const john = member("John-1", "descendant");

  test("a cousin's father is an uncle if he descends from the common ancestor", () => {
    const grandfather = member("Grandad-1", "ancestor");
    const cousin = ["John-1", "1st cousin", 3, [shared("Grandad-1", 2, 2)]];
    const result = infer([john, grandfather], ...cousin);
    expect(result.steps).toEqual({ up: 2, down: 1 });
    expect(result.distance).toBe(2);
    expect(result.commonAncestors).toEqual([shared("Grandad-1", 2, 1)]);
    expect(infer([john, member("Other-1", "ancestor")], ...cousin).steps).toBeNull();
  });

  test("an uncle's father who is the common ancestor is a grandfather", () => {
    expect(infer([john], "John-1", "uncle", 2, [shared(PROFILE, 2, 1)])).toMatchObject({
      distance: 2,
      steps: { up: 2, down: 0 },
    });
  });

  test("a cousin's sister is a cousin if she descends from the common ancestor", () => {
    const grandfather = member("Grandad-1", "ancestor", 2);
    const cousin = ["Sis-1", "1st cousin", 3, [shared("Grandad-1", 2, 2)]];
    expect(infer([member("Sis-1", "sibling"), grandfather], ...cousin).steps).toEqual({ up: 2, down: 2 });
    expect(infer([member("Sis-1", "sibling")], ...cousin).steps).toBeNull();
  });

  test("a granduncle's brother with an unknown child may be a grandfather", () => {
    const family = [member("Sis-1", "sibling"), member("Great-1", "ancestor")];
    const granduncle = ["Sis-1", "granduncle", 3, [shared("Great-1", 3, 1)]];
    expect(infer([...family, member("C-1", "descendant")], ...granduncle).steps).toBeNull();
    expect(infer(family, ...granduncle).steps).toEqual({ up: 3, down: 1 });
  });
});

test("the closest relationship is used, whichever family member it comes from", () => {
  const known = new Map([
    ["F-1", { distance: 9, relationship: "4th cousin" }],
    ["John-1", { distance: 5, relationship: "3rd great grandfather" }],
  ]);
  const family = [member("F-1", "ancestor"), member("John-1", "descendant")];
  expect(inferFromFamily(family, known, USER, PROFILE)).toMatchObject({ distance: 6, steps: { up: 6, down: 0 } });
});

test("nothing known gives nothing", () => {
  expect(inferFromFamily([member("A-1", "sibling")], new Map(), USER, PROFILE)).toBeNull();
});
