import {
  ancestorWord,
  CHRISTMAS_FIELDS,
  christmasFromScan,
  christmasDay,
  christmasGroups,
  groupsFor,
  jobsLeft,
  litBaubles,
  mergeNiceList,
  putRight,
  recheckChristmas,
  rowLabel,
  rowOf,
  rowOrder,
  summarize,
  treeRows,
} from "./christmas_tree_data";

const YEAR = 2026;
const MEMBER = 42;
// Shapes as the live API sent them (see haunted_tree_data.js)
const person = (fields) => ({
  Id: 1,
  Name: "Smith-1",
  BirthDate: "1950-04-01",
  DeathDate: "2010-05-06",
  Father: 5,
  Mother: 6,
  Templates: [],
  Connected: 1,
  Meta: { Degrees: 2 },
  ...fields,
});

test("asks for the manager too", () => {
  expect(CHRISTMAS_FIELDS.split(",")).toContain("Manager");
  expect(CHRISTMAS_FIELDS.split(",")).toContain("Templates");
});

describe("christmasGroups", () => {
  test("Haunted Tree's checks, with no Halloween folk", () => {
    expect(christmasGroups(person({}), YEAR)).toEqual([]);
    expect(
      christmasGroups(person({ DeathDate: "0000-00-00", DeathDateDecade: "unknown", BirthDate: "1850-01-01" }), YEAR)
    ).toEqual(["undead"]);
    expect(christmasGroups(person({ Templates: [{ name: "unsourced" }] }), YEAR)).toEqual(["skeleton"]);
    expect(christmasGroups(person({ Father: 0, Mother: 0 }), YEAR)).toEqual(["headless"]);
    expect(christmasGroups(person({ BirthDate: "1900-10-31" }), YEAR)).toEqual([]);
  });

  test("invitees' profiles are left alone, whatever the {{Invited}} parameter", () => {
    const unsourcedOrphan = { Father: 0, Mother: 0, Connected: 0 };
    // Plain, Declined and No-Response, as the API sends them
    for (const params of [{}, { Declined: "" }, { "No-Response": "" }]) {
      const invited = person({ ...unsourcedOrphan, Templates: [{ name: "Unsourced" }, { name: " invited ", params }] });
      expect(christmasGroups(invited, YEAR, "watchlist")).toEqual([]);
    }
    expect(christmasGroups(person({ BirthDate: "1980-12-25", Templates: [{ name: "Invited" }] }), YEAR)).toEqual([]);
    // Other templates that merely start with "Invited" aren't it
    expect(christmasGroups(person({ Father: 0, Mother: 0, Templates: [{ name: "Invited Guest" }] }), YEAR)).toEqual([
      "headless",
    ]);
  });

  test("Lone wolves only in the watchlist", () => {
    expect(christmasGroups(person({ Connected: 0 }), YEAR, "cc7")).toEqual([]);
    expect(christmasGroups(person({ Connected: 0 }), YEAR, "watchlist")).toEqual(["lonewolf"]);
    expect(groupsFor("cc7")).not.toContain("lonewolf");
    // The member's ancestors are connected through the member
    expect(christmasGroups(person({ Connected: 0 }), YEAR, "ancestors")).toEqual([]);
    expect(groupsFor("ancestors")).not.toContain("lonewolf");
  });

  test("Christmas folk: born or died on 25 December", () => {
    expect(christmasGroups(person({ BirthDate: "1880-12-25" }), YEAR)).toEqual(["christmas"]);
    expect(christmasGroups(person({ DeathDate: "1931-12-25", Father: 0, Mother: 0 }), YEAR)).toEqual([
      "headless",
      "christmas",
    ]);
    expect(christmasGroups(person({ BirthDate: "1880-12-00" }), YEAR)).toEqual([]);
  });

  test("christmasDay says which", () => {
    expect(christmasDay(person({ BirthDate: "1880-12-25" }))).toBe("born");
    expect(christmasDay(person({ DeathDate: "1931-12-25" }))).toBe("died");
    expect(christmasDay(person({ BirthDate: "1880-12-25", DeathDate: "1931-12-25" }))).toBe("both");
    expect(christmasDay(person({}))).toBe(null);
  });

  test("WikiTree's project accounts are left out", () => {
    expect(christmasGroups(person({ Name: "WikiTree-11", Father: 0, Mother: 0 }), YEAR)).toEqual([]);
  });
});

describe("rows", () => {
  test("CC7: the degree, with anything past 7 on row 7", () => {
    expect(rowOf(person({ Meta: { Degrees: 1 } }))).toBe("1");
    expect(rowOf(person({ Meta: { Degrees: 7 } }))).toBe("7");
    expect(rowOf(person({ Meta: { Degrees: 9 } }))).toBe("7");
    expect(rowOf(person({ Meta: undefined, Degrees: 3 }))).toBe("3");
    expect(rowOf(person({ Meta: {} }))).toBe("undated");
  });

  test("watchlist: the birth century, from a date or a decade", () => {
    expect(rowOf(person({ BirthDate: "1856-03-02" }), "watchlist")).toBe("1800");
    expect(rowOf(person({ BirthDate: "0000-00-00", BirthDateDecade: "1790s" }), "watchlist")).toBe("1700");
    expect(rowOf(person({ BirthDate: "1066-00-00" }), "watchlist")).toBe("early");
    expect(rowOf(person({ BirthDate: "0000-00-00", BirthDateDecade: "unknown" }), "watchlist")).toBe("undated");
    expect(rowOf(person({ BirthDate: undefined }), "watchlist")).toBe("undated");
  });

  test("order: degree 1 at the top; watchlist newest at the top, oldest at the bottom", () => {
    expect(rowOrder({ 3: 5, 1: 2, 2: 0, 7: 9 }, "cc7")).toEqual(["1", "3", "7"]);
    expect(rowOrder({ 1700: 3, 1900: 4, early: 1, undated: 2, 1800: 6 }, "watchlist")).toEqual([
      "undated",
      "1900",
      "1800",
      "1700",
      "early",
    ]);
  });

  test("ancestors: a generation each up to 7, then bands; parents at the top", () => {
    const gen = (n) => rowOf(person({ Meta: { Degrees: n } }), "ancestors");
    expect([1, 2, 7, 8, 10, 11, 14, 15, 25].map(gen)).toEqual([
      "1",
      "2",
      "7",
      "8-10",
      "8-10",
      "11-14",
      "11-14",
      "15-25",
      "15-25",
    ]);
    expect(gen(26)).toBe("undated");
    expect(rowOf(person({ Meta: {} }), "ancestors")).toBe("undated");
    expect(rowOrder({ "15-25": 3, 2: 4, 1: 2, "8-10": 9, 3: 0, undated: 1 }, "ancestors")).toEqual([
      "1",
      "2",
      "8-10",
      "15-25",
      "undated",
    ]);
  });

  test("ancestors' labels", () => {
    expect(rowLabel("1", "ancestors")).toBe("Parents");
    expect(rowLabel("2", "ancestors")).toBe("Grandparents");
    expect(rowLabel("3", "ancestors")).toBe("Great-grandparents");
    expect(rowLabel("4", "ancestors")).toBe("2× great-grandparents");
    expect(rowLabel("8-10", "ancestors")).toBe("6×–8× great-grandparents");
    expect(rowLabel("15-25", "ancestors")).toBe("13×–23× great-grandparents");
    expect(rowLabel("undated", "ancestors")).toBe("Other ancestors");
    expect(ancestorWord(1)).toBe("parent");
    expect(ancestorWord(5)).toBe("3× great-grandparent");
  });

  test("an ancestors scan counts each row and keeps those who need help", () => {
    const scanned = [
      person({ Id: 1, Meta: { Degrees: 1 } }),
      person({ Id: 2, Meta: { Degrees: 1 }, Father: 0, Mother: 0 }),
      person({ Id: 3, Meta: { Degrees: 9 }, Connected: 0 }),
    ];
    const { rows, people } = christmasFromScan(scanned, YEAR, "ancestors", MEMBER);
    expect(rows).toEqual({ 1: 2, "8-10": 1 });
    expect(people.map((p) => [p.Id, p.row, p.groups])).toEqual([[2, "1", ["headless"]]]);
    expect(treeRows(rows, people, "ancestors").map((r) => [r.label, r.lit, r.total])).toEqual([
      ["Parents", 1, 2],
      ["6×–8× great-grandparents", 1, 1],
    ]);
  });

  test("labels", () => {
    expect(rowLabel("3", "cc7")).toBe("Degree 3");
    expect(rowLabel("1800", "watchlist")).toBe("1800s");
    expect(rowLabel("early", "watchlist")).toBe("Before 1500");
    expect(rowLabel("undated", "watchlist")).toBe("Undated");
  });
});

describe("scans", () => {
  const scanned = [
    person({ Id: 1, Name: "A-1", Meta: { Degrees: 1 } }),
    person({ Id: 2, Name: "B-2", Meta: { Degrees: 1 }, Father: 0, Mother: 0, Manager: MEMBER }),
    person({ Id: 3, Name: "C-3", Meta: { Degrees: 2 }, BirthDate: "1890-12-25" }),
    person({ Id: 4, Name: "D-4", Meta: { Degrees: 2 }, Templates: [{ name: "Unsourced" }], Manager: 7 }),
    person({ Id: 5, Name: "WikiTree-3", Meta: { Degrees: 2 }, Father: 0, Mother: 0 }),
  ];

  test("a full scan counts everyone in each row, and keeps only those who need help or are Christmas folk", () => {
    const { rows, people } = christmasFromScan(scanned, YEAR, "cc7", MEMBER);
    expect(rows).toEqual({ 1: 2, 2: 2 });
    expect(people.map((p) => [p.Id, p.groups, p.row, p.managed])).toEqual([
      [2, ["headless"], "1", true],
      [3, ["christmas"], "2", false],
      [4, ["skeleton"], "2", false],
    ]);
  });

  test("tree rows and the summary: Christmas folk aren't dark", () => {
    const { rows, people } = christmasFromScan(scanned, YEAR, "cc7", MEMBER);
    expect(treeRows(rows, people, "cc7")).toEqual([
      { key: "1", label: "Degree 1", total: 2, dark: 1, lit: 1 },
      { key: "2", label: "Degree 2", total: 2, dark: 1, lit: 1 },
    ]);
    const summary = summarize(rows, people);
    expect(summary).toMatchObject({ dark: 2, total: 4, percentLit: "50" });
    expect(summary.counts).toMatchObject({ headless: 1, skeleton: 1, christmas: 1, ghost: 0 });
  });

  test("percent lit: never rounded up to 100 while anyone needs help", () => {
    const rows = { 1: 1000 };
    const people = [{ Id: 1, groups: ["ghost"], row: "1" }];
    expect(summarize(rows, people).percentLit).toBe("99.9");
    expect(summarize(rows, []).percentLit).toBe("100");
    expect(summarize({}, []).percentLit).toBe("0");
  });

  test("re-check: the put-right drop out (unless Christmas folk), rows are kept, missing people stay", () => {
    const { people } = christmasFromScan(scanned, YEAR, "cc7", MEMBER);
    const fresh = [
      person({ Id: 2, Name: "B-2", Meta: undefined, Manager: MEMBER }), // parents added
      person({ Id: 3, Name: "C-3", Meta: undefined, BirthDate: "1890-12-25" }), // still Christmas folk
      // 4 not sent back (deleted, or can't be seen any more)
    ];
    const result = recheckChristmas(people, fresh, YEAR, "cc7", MEMBER);
    expect(result.fixed).toEqual(["2"]);
    expect(result.people.map((p) => [p.Id, p.groups, p.row])).toEqual([
      [3, ["christmas"], "2"],
      [4, ["skeleton"], "2"],
    ]);
  });

  test("re-check: a merged-away profile is matched through redirectedFrom", () => {
    const before = [{ Id: 9, Name: "X-9", groups: ["headless"], row: "3", Degrees: 3 }];
    const fresh = [person({ Id: 10, Name: "X-10", redirectedFrom: 9, Father: 0, Mother: 0 })];
    const result = recheckChristmas(before, fresh, YEAR, "cc7", MEMBER);
    expect(result.people.map((p) => [p.Id, p.row, p.Degrees])).toEqual([[10, "3", 3]]);
    expect(result.fixed).toEqual([]);
  });
});

describe("invitees in scans", () => {
  const invited = (fields) =>
    person({ Father: 0, Mother: 0, Templates: [{ name: "Invited", params: { "No-Response": "" } }], ...fields });

  test("a scan leaves them out of the people and the rows' totals", () => {
    const scanned = [person({ Id: 1, Name: "A-1" }), invited({ Id: 2, Name: "B-2" })];
    expect(christmasFromScan(scanned, YEAR, "cc7", MEMBER)).toEqual({ rows: { 2: 1 }, people: [] });
  });

  test("given {{Invited}} since the last scan: dropped on a re-check, but not put right", () => {
    const before = [{ Id: 2, Name: "B-2", groups: ["headless"], row: "2", Degrees: 2 }];
    const fresh = [invited({ Id: 2, Name: "B-2" })];
    expect(recheckChristmas(before, fresh, YEAR, "cc7", MEMBER)).toEqual({ people: [], fixed: [] });
    expect(putRight(before, fresh, YEAR, "cc7")).toEqual([]);
  });
});

describe("litBaubles", () => {
  test("rounded, but some dark if anyone needs help and some lit if anyone is fine", () => {
    expect(litBaubles(50, 100, 10)).toBe(5);
    expect(litBaubles(999, 1000, 10)).toBe(9);
    expect(litBaubles(1, 1000, 10)).toBe(1);
    expect(litBaubles(100, 100, 10)).toBe(10);
    expect(litBaubles(0, 100, 10)).toBe(0);
    expect(litBaubles(0, 0, 10)).toBe(0);
  });
});

describe("Santa's Nice List", () => {
  const before = [
    { Id: 2, Name: "B-2", LongName: "Bea Brown", years: "1900–1980", groups: ["headless"], row: "2", Degrees: 2 },
    { Id: 3, Name: "C-3", groups: ["christmas"], row: "2", Degrees: 2 }, // never needed help
    { Id: 4, Name: "D-4", groups: ["skeleton", "headless"], row: "3", Degrees: 3 },
    { Id: 5, Name: "E-5", groups: ["headless"], row: "3", Degrees: 3 }, // not read again
  ];

  test("put right: needed help before, read again, and doesn't now; with what was put right and their row", () => {
    const fresh = [
      person({ Id: 2, Name: "B-2", LongName: "Bea Browne", Meta: undefined }), // parents added (and renamed)
      person({ Id: 3, Name: "C-3", BirthDate: "1890-12-25" }),
      person({ Id: 4, Name: "D-4", Templates: [{ name: "Unsourced" }] }), // a parent added, but still unsourced
    ];
    expect(putRight(before, fresh, YEAR, "cc7")).toEqual([
      { Id: 2, Name: "B-2", LongName: "Bea Browne", years: "1950–2010", Degrees: 2, groups: ["headless"], row: "2" },
    ]);
    expect(putRight(before, [], YEAR, "cc7")).toEqual([]);
    expect(putRight(undefined, undefined, YEAR, "cc7")).toEqual([]);
  });

  test("a merged-away profile counts once it's put right, under the profile it was merged into", () => {
    const fresh = [person({ Id: 50, Name: "E-50", redirectedFrom: 5 })];
    expect(putRight(before, fresh, YEAR, "cc7").map((p) => [p.Id, p.groups])).toEqual([[50, ["headless"]]]);
  });

  test("merge: old and new once each; anyone who needs help again leaves the list", () => {
    const old = [
      { Id: 2, Name: "B-2", groups: ["headless"] },
      { Id: 7, Name: "G-7", groups: ["ghost"] },
    ];
    const right = [
      { Id: 2, Name: "B-2", groups: ["headless"] },
      { Id: 8, Name: "H-8", groups: ["undead"] },
    ];
    const people = [{ Id: 7, groups: ["skeleton"] }];
    expect(mergeNiceList(old, right, people).map((p) => p.Id)).toEqual([2, 8]);
    expect(mergeNiceList(undefined, right, []).map((p) => p.Id)).toEqual([2, 8]);
    // Christmas folk only don't need help, so they stay on
    expect(mergeNiceList(old, [], [{ Id: 7, groups: ["christmas"] }]).map((p) => p.Id)).toEqual([2, 7]);
  });

  test("a door's job done isn't enough: someone still without parents stays off (Threatt-808, read by getPeople)", () => {
    const was = [{ Id: 9, Name: "T-9", groups: ["skeleton", "headless"], row: "3", Degrees: 3 }];
    const sourced = person({ Id: 9, Name: "T-9", Father: 0, Mother: 0 }); // {{Unsourced}} gone, still no parents
    expect(putRight(was, [sourced], YEAR, "cc7")).toEqual([]);
  });
});

describe("jobsLeft", () => {
  test("the other scored jobs, quickest first, without the door's own", () => {
    expect(jobsLeft({ groups: ["headless", "christmas", "skeleton", "ghost"] }, "skeleton")).toEqual([
      "ghost",
      "headless",
    ]);
    expect(jobsLeft({ groups: ["headless"] }, "skeleton")).toEqual(["headless"]);
  });

  test("nothing left: put right (not kept), only Christmas folk, or only the door's job", () => {
    expect(jobsLeft(undefined, "skeleton")).toEqual([]);
    expect(jobsLeft({ groups: ["christmas"] }, "skeleton")).toEqual([]);
    expect(jobsLeft({ groups: ["skeleton"] }, "skeleton")).toEqual([]);
  });
});
