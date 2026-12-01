import {
  compileFacts,
  findPrivateRanges,
  linksToProfile,
  mergeRanges,
  pageProfileKey,
  personIdFromHref,
  personInLink,
} from "./presentation_mode_matcher";

const facts = [
  {
    id: 101,
    name: "Example-6",
    hidden: false,
    phrases: ["Ian Christopher Example", "Example, Ian Christopher"],
    tokens: ["Christopher"],
    dates: [{ y: 1969, m: 4, d: 14 }],
    places: ["Birkenhead, Cheshire, England"],
    photo: "",
    bioPrivate: true,
    publicName: "Ian C. Example",
    lastNames: [["example"]],
    years: [1969],
  },
  {
    id: 102,
    name: "Van der Byl-7",
    hidden: true,
    phrases: ["Frederick John Byl", "Fred Byl"],
    tokens: ["Frederick", "Fred"],
    dates: [{ y: 1947, m: 9, d: 0 }],
    places: [],
    photo: "",
    bioPrivate: false,
    publicName: "Private",
    lastNames: [["van", "der", "byl"]],
    years: [1947],
  },
];
const compiled = compileFacts(facts);
const hidden = (text, ids, options) =>
  findPrivateRanges(text, compiled, ids, null, options).map(([s, e]) => text.slice(s, e));
// A date is hidden only where the text around it names its person (see the file comment).
const nextTo = (card) => ({ card });

describe("findPrivateRanges", () => {
  test("full dates in the usual formats", () => {
    for (const date of [
      "14 Apr 1969",
      "14 April 1969",
      "14th April, 1969",
      "Apr 14, 1969",
      "April 14 1969",
      "1969-04-14",
      "14/04/1969",
      "04/14/1969",
      "14.4.1969",
      "14 Apr. 1969",
    ]) {
      expect(hidden(`Ian Example, born ${date} in`)).toEqual([date]);
    }
  });

  test("leaves other dates alone", () => {
    expect(hidden("Example: born 15 Apr 1969, 14 Apr 1970, 114 Apr 1969, 14 Apr 19690")).toEqual([]);
  });

  test("month and year when there is no day", () => {
    expect(hidden("born Sept 1947 or September 1947, not Sep 1948", [], nextTo("Van der Byl"))).toEqual([
      "Sept 1947",
      "September 1947",
    ]);
  });

  test("private name phrases everywhere, but not the public form", () => {
    expect(hidden("Ian Christopher  Example and Ian C. Example")).toEqual(["Ian Christopher  Example"]);
    expect(hidden("Example, Ian Christopher (1969 - )")).toEqual(["Example, Ian Christopher"]);
  });

  test("in a matched name, only the words the public can't see", () => {
    const named = compileFacts([
      {
        ...facts[0],
        phrases: ["Alan Christopher Example", "Example, Alan Christopher"],
        privateWords: ["christopher", "buster"],
      },
      { ...facts[1], privateWords: ["frederick", "john", "fred", "byl"] },
    ]);
    const shown = (text) => findPrivateRanges(text, named).map(([s, e]) => text.slice(s, e));
    expect(shown("Alan Christopher Example")).toEqual(["Christopher"]);
    expect(shown("Example, Alan Christopher")).toEqual(["Christopher"]);
    // An unlisted person's names are hidden whole.
    expect(shown("Fred Byl")).toEqual(["Fred Byl"]);
  });

  test("a single word only in that person's context", () => {
    const text = "Christopher Columbus sailed from Birkenhead in 1969";
    expect(hidden(text)).toEqual([]);
    expect(hidden(text, [101])).toEqual(["Christopher", "Birkenhead", "1969"]);
  });

  test("a year in their context, but not as part of someone else's full date", () => {
    for (const text of ["Last edited Jul 4, 1969", "B. 13 Jul 1969", "the 4th of July, 1969", "1969-07-04", "04/07/1969"]) {
      expect(hidden(text, [101])).toEqual([]);
    }
    expect(hidden("abt 1969 - Jul 1969", [101])).toEqual(["1969", "1969"]);
    // Their own full date is still hidden whole.
    expect(hidden("Apr 14, 1969", [101])).toEqual(["Apr 14, 1969"]);
  });

  test("a name in their context, but not as part of someone else's WikiTree ID", () => {
    expect(hidden("Christopher-8356 and Smith-Christopher-12", [101])).toEqual([]);
    expect(hidden("Christopher-Smith and Christopher 12", [101])).toEqual(["Christopher", "Christopher"]);
  });

  test("an unlisted profile's ID, with spaces or underscores", () => {
    expect(hidden("See Van der Byl-7 and Van_der_Byl-7 but not Van der Byl-77")).toEqual([
      "Van der Byl-7",
      "Van_der_Byl-7",
    ]);
  });

  test("email addresses", () => {
    expect(hidden("Write to someone.else@example.co.uk today")).toEqual(["someone.else@example.co.uk"]);
    expect(findPrivateRanges("a@b.com", compileFacts(facts, { emails: false }))).toEqual([]);
  });

  test("in a link to a profile, only that person's names count", () => {
    const linked = (text, id) => findPrivateRanges(text, compiled, [101], id).map(([s, e]) => text.slice(s, e));
    // A link to a public ancestor who happens to share a private relative's name.
    expect(linked("Ian Christopher Example", 0)).toEqual([]);
    expect(linked("Fred Byl", 101)).toEqual([]);
    // A link to the private person themselves.
    expect(linked("Ian Christopher Example", 101)).toEqual(["Ian Christopher Example"]);
    // Their own words still count; the page's context (101 here) doesn't apply to someone else's link.
    expect(linked("Fred", 102)).toEqual(["Fred"]);
    expect(linked("Christopher", 0)).toEqual([]);
    // Their dates too: a public person born the same day isn't them. Email addresses are hidden anyway.
    expect(linked("14 April 1969 a@b.com", 0)).toEqual(["a@b.com"]);
    expect(linked("14 April 1969", 101)).toEqual(["14 April 1969"]);
  });

  test("a namesake whose years are all different keeps their name", () => {
    // A living Jeremiah Cahir, born 1955, whose first name the public can't see.
    const named = compileFacts([
      {
        id: 201,
        name: "Cahir-30",
        hidden: false,
        phrases: ["Jeremiah Cahir", "Cahir, Jeremiah"],
        tokens: ["Jeremiah"],
        privateWords: ["jeremiah"],
        dates: [{ y: 1955, m: 3, d: 3 }],
        places: [],
        lastNames: [["cahir"]],
        years: [1955],
      },
    ]);
    const shown = (text, card, ids = []) =>
      findPrivateRanges(text, named, ids, null, { card }).map(([s, e]) => text.slice(s, e));
    // His great-grandfather's profile heading and biography.
    const heading = "Jeremiah Cahir 28° Born 21 Dec 1864 in County Clare, Ireland Died 24 Dec 1932 at age 68";
    expect(shown("Jeremiah Cahir", heading)).toEqual([]);
    expect(shown("BIRTH: Jeremiah Cahir was 34 [really 36] in 1901; 45 in 1911.", undefined)).toEqual([]);
    // Nothing to tell them apart by, or a year that fits him (give or take one): hidden.
    expect(shown("Jeremiah Cahir", "Jeremiah Cahir")).toEqual(["Jeremiah"]);
    expect(shown("Jeremiah Cahir", "Jeremiah Cahir 1950s")).toEqual(["Jeremiah"]);
    expect(shown("Jeremiah Cahir", "Jeremiah Cahir b. 1956 m. 1980")).toEqual(["Jeremiah"]);
    // On his own page, or linked from the row: his, whatever the years.
    expect(shown("Jeremiah Cahir", heading, [201])).toEqual(["Jeremiah"]);
    // Nobody's years known: hidden.
    const yearless = compileFacts([{ ...named.byId.get(201), years: [] }]);
    expect(findPrivateRanges("Jeremiah Cahir", yearless, [], null, { card: heading })).toEqual([[0, 8]]);
  });

  test("a date is hidden only next to the person's surname", () => {
    const dated = compileFacts([
      {
        id: 301,
        name: "Jones-1",
        hidden: false,
        phrases: [],
        tokens: [],
        dates: [{ y: 1950, m: 10, d: 31 }],
        places: [],
        lastNames: [["jones"], ["van", "der", "byl"]],
        years: [1950],
      },
    ]);
    const shown = (text, card, ids = []) =>
      findPrivateRanges(text, dated, ids, null, { card }).map(([s, e]) => text.slice(s, e));
    // A public profile's heading that happens to share the date.
    expect(shown("31 Oct 1950", "John Franklin Candy 16° Born 31 Oct 1950 in Newmarket, Ontario")).toEqual([]);
    expect(shown("Born 31 Oct 1950 in Newmarket", undefined)).toEqual([]);
    // Next to one of their surnames (all of its words), in their own context, or from an older list: hidden.
    expect(shown("31 Oct 1950", "Mary Jones b. 31 Oct 1950")).toEqual(["31 Oct 1950"]);
    expect(shown("31 Oct 1950", "Mary Van der Byl b. 31 Oct 1950")).toEqual(["31 Oct 1950"]);
    expect(shown("31 Oct 1950", "Mary Byl b. 31 Oct 1950")).toEqual([]);
    expect(shown("31 Oct 1950", "Born 31 Oct 1950", [301])).toEqual(["31 Oct 1950"]);
    const old = compileFacts([{ ...dated.byId.get(301), lastNames: undefined }]);
    expect(findPrivateRanges("31 Oct 1950", old)).toEqual([[0, 11]]);
  });

  test("an unlisted profile's ID wherever it is", () => {
    expect(hidden("Van der Byl-7", [], nextTo("Someone Else 1820-1890"))).toEqual(["Van der Byl-7"]);
  });

  test("text the public can read anyway: only email addresses", () => {
    const text = "Ian Christopher Example, born 14 Apr 1969 in Birkenhead; a@b.com";
    expect(hidden(text, [101], { people: false })).toEqual(["a@b.com"]);
  });

  test("a match inside a longer word does not count", () => {
    expect(hidden("Fred Bylander", [])).toEqual([]);
    expect(hidden("Fredericks", [102])).toEqual([]);
  });
});

describe("personIdFromHref", () => {
  test("profile links in their various forms", () => {
    expect(personIdFromHref("https://www.wikitree.com/wiki/Example-6", compiled)).toBe(101);
    expect(personIdFromHref("/wiki/Van_der_Byl-7#Biography", compiled)).toBe(102);
    expect(personIdFromHref("/index.php?title=Special:EditPerson&u=101", compiled)).toBe(101);
    expect(personIdFromHref("https://apps.wikitree.com/apps/x/?id=Van%20der%20Byl-7", compiled)).toBe(102);
    expect(personIdFromHref("/wiki/Example-66", compiled)).toBeNull();
    expect(personIdFromHref("/wiki/Space:Example-6_Notes", compiled)).toBeNull();
  });
});

describe("personInLink", () => {
  test("private people, other profiles, and links that aren't to profiles", () => {
    expect(personInLink("/wiki/Example-6", null, compiled)).toBe(101);
    expect(personInLink("https://www.wikitree.com/wiki/Beacall-11", null, compiled)).toBe(0);
    expect(personInLink(null, "101", compiled)).toBe(101);
    expect(personInLink(null, "19271984", compiled)).toBe(0);
    expect(personInLink("/index.php?title=Special:EditPerson&u=555", null, compiled)).toBe(0);
    expect(personInLink("/wiki/Category:Birkenhead,_Cheshire", null, compiled)).toBeNull();
    expect(personInLink("/wiki/Space:Example-6_Notes", null, compiled)).toBeNull();
    expect(personInLink("#top", null, compiled)).toBeNull();
    expect(personInLink(null, "abc", compiled)).toBeNull();
  });
});

describe("linksToProfile", () => {
  test("the profile, its tree widget and edit page, and Tree Apps people, but no other page about them", () => {
    expect(linksToProfile("/wiki/Van_der_Byl-7", null)).toBe(true);
    expect(linksToProfile("/treewidget/Van_der_Byl-7/5", null)).toBe(true);
    expect(linksToProfile("/index.php?title=Special:EditPerson&u=102", null)).toBe(true);
    expect(linksToProfile(null, "102")).toBe(true);
    expect(
      linksToProfile("/index.php?title=Special:EditFamilySearch&action=viewUser&user_name=Van_der_Byl-7", null)
    ).toBe(false);
    expect(linksToProfile("/index.php?title=Special:TrustedList&u=102", null)).toBe(false);
  });
});

describe("mergeRanges", () => {
  test("overlapping and touching ranges", () => {
    expect(
      mergeRanges([
        [5, 8],
        [0, 3],
        [2, 4],
        [8, 9],
      ])
    ).toEqual([
      [0, 4],
      [5, 9],
    ]);
  });
});

describe("pageProfileKey", () => {
  test("profile pages, tree widgets and edit pages", () => {
    expect(pageProfileKey("https://www.wikitree.com/wiki/Example-7")).toBe("Example-7");
    expect(pageProfileKey("https://www.wikitree.com/wiki/Van_der_Byl-59#Biography")).toBe("Van_der_Byl-59");
    expect(pageProfileKey("https://www.wikitree.com/wiki/O%27Brien-12")).toBe("O'Brien-12");
    expect(pageProfileKey("https://www.wikitree.com/treewidget/Example-7/5")).toBe("Example-7");
    expect(pageProfileKey("https://www.wikitree.com/index.php?title=Special:EditPerson&u=12345")).toBe("12345");
    expect(pageProfileKey("https://www.wikitree.com/index.php?title=Special:EditPerson&w=Van%20der%20Byl-59")).toBe(
      "Van_der_Byl-59"
    );
    expect(pageProfileKey("https://www.wikitree.com/index.php?title=Special:EditPerson&w=nonsense")).toBeNull();
  });
  test("not other pages, or the apps", () => {
    expect(pageProfileKey("https://www.wikitree.com/wiki/Category:Example_Name")).toBeNull();
    expect(pageProfileKey("https://www.wikitree.com/wiki/Space:Example-7")).toBeNull();
    expect(pageProfileKey("https://www.wikitree.com/genealogy/Example-7")).toBeNull();
    expect(pageProfileKey("https://apps.wikitree.com/apps/example/?id=Example-7")).toBeNull();
    expect(pageProfileKey("not a url")).toBeNull();
  });
});
