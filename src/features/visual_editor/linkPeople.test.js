/** @jest-environment jsdom */
import { datesAfterName, findLocal, readHint, readPage, readPlace, readQuery, whereToLook } from "./linkPeople";
import { createPeopleSearch, splitYears } from "./profileLookup";

const mockSearch = jest.fn();
jest.mock("../../core/API/WikiTreeAPI", () => ({ WikiTreeAPI: { searchPerson: (...args) => mockSearch(...args) } }));

const person = (id, name, style) => `
  <div class="tree--person mt-3" style="background-color:${style};">
    <a href="/wiki/${id}" title="">${name}</a>
    <ul><li><a href="/wiki/${id}#Ancestors"><span class="icon"></span></a></li></ul>
  </div>`;
const PAGE = `
  <input id="mBirthDate" value="1851-03-02"><input id="mDeathDate" value="1920">
  <input id="mBirthLocation" value="Gairloch, Ross and Cromarty, Scotland, United Kingdom">
  <input id="mDeathLocation" value="Nashville, Davidson, Tennessee, United States">
  <input id="birthLastName" value="McLean"><input id="mLastNameCurrent" value="Garcia Lopez"><input id="mLastNameOther" value="Smith, Van Dyke">
  <div id="Family"><a href="/wiki/Help:Adding_Family">Help</a></div>
  <div id="Parents"><div id="Father"><a href="/wiki/Help:Editing_Parents">?</a>${person(
    "MacLean-2500",
    "John MacLean",
    "#eef"
  )}</div>
    <div id="Mother">${person("Macrae-730", "Margaret (Macrae) Maclean", "#fee")}</div></div>
  <div id="Spouses">${person("Brown-77", "Ann (Brown) McLean", "#fee")}</div>
  <div id="Children">${person("McLean-41", "Andrew McLean", "#eef")}
    <div class="tree--person"><span class="p-gender">♀</span>private daughter (1910s - 2010s)</div></div>`;

const page = () => {
  document.body.innerHTML = PAGE;
  return readPage(document, "McLean-4138");
};
const namesFor = (typed, before = "", saved = []) => {
  const now = page();
  const hint = readHint(before);
  const query = readQuery(typed, now.surnames);
  const { people, isSure } = findLocal([...now.family, ...saved], query, {
    hint,
    look: whereToLook(now, hint, query.year),
    page: now,
  });
  return { ids: people.map((entry) => entry.person.Name), isSure };
};

test("the family is read from the page, without private people and links to help", () => {
  expect(page().family.map(({ id, label }) => `${label} ${id}`)).toEqual([
    "Father MacLean-2500",
    "Mother Macrae-730",
    "Wife Brown-77",
    "Son McLean-41",
  ]);
});

test("a page without a family or dates gives nothing", () => {
  document.body.innerHTML = "";
  const empty = readPage(document, "");
  expect(empty.family).toEqual([]);
  expect(whereToLook(empty, null)).toMatchObject({ from: 0, to: 0, regions: [], countries: [] });
});

test.each([
  ["He married his wife ", "spouse", "Female"],
  ["They had a son. Later, his daughter ", "child", "Female"],
  ["He was the son of ", "parent", ""],
  ["She was the mother of ", "child", ""],
  ["His grandfather ", "grandparent", "Male"],
  ["The son of John and his wife ", "spouse", "Female"],
])("%s", (before, relation, gender) => expect(readHint(before)).toEqual({ relation, gender }));

test.each(["", "He had a son. In 1880, ", "Mr. Anderson of Parsons saw "])("%p says nothing", (before) =>
  expect(readHint(before)).toBeNull()
);

test.each([
  ["Andrew Brown", { first: "Andrew", last: "Brown", year: "" }],
  ["Brown, Andrew", { first: "Andrew", last: "Brown", year: "" }],
  ["Andrew J. Brown Jr. 1851", { first: "Andrew J.", last: "Brown", year: "1851" }],
  ["Ludwig van Beethoven", { first: "Ludwig", last: "van Beethoven" }],
  ["Maria Garcia Lopez", { first: "Maria", last: "Garcia Lopez" }],
  ["Andrew", { first: "", last: "Andrew" }],
])("%s is read as a name", (typed, expected) => expect(readQuery(typed, page().surnames)).toMatchObject(expected));

test("the start of an ID", () => {
  expect(readQuery("Brown-")).toEqual({ id: { name: "Brown", number: "" } });
  expect(readQuery("Brown-11")).toEqual({ id: { name: "Brown", number: "11" } });
});

test.each([
  ["Gairloch, Ross and Cromarty, Scotland, United Kingdom", "Ross and Cromarty", "Scotland"],
  ["Nashville, Davidson, Tennessee, United States", "Tennessee", ""],
  ["Madison, Tennessee", "Tennessee", ""],
  ["Brighton, Sussex, England", "Sussex", "England"],
  ["Brighton, Sussex", "Sussex", ""],
  ["Toronto, Ontario, Canada", "Ontario", "Canada"],
  ["Scotland", "", "Scotland"],
  ["", "", ""],
])("%s", (place, region, country) => expect(readPlace(place)).toEqual({ region, country }));

describe("people on the page", () => {
  test("all of them, with nothing typed, and the one the text says first", () => {
    expect(namesFor("").ids).toHaveLength(4);
    expect(namesFor("", "He married his wife ").ids[0]).toBe("Brown-77");
    expect(namesFor("", "his son ").ids[0]).toBe("McLean-41");
  });
  test("by any part of a name, and either spelling of Mac", () => {
    expect(namesFor("And")).toEqual({ ids: ["McLean-41"], isSure: true });
    expect(namesFor("McLean").ids.sort()).toEqual(["Brown-77", "MacLean-2500", "Macrae-730", "McLean-41"]);
    // Her own last name at birth is the one in her ID
    expect(namesFor("McLean").ids[0]).toBe("McLean-41");
  });
  test("by the start of an ID", () => {
    expect(namesFor("McLean-").ids).toEqual(["McLean-41"]);
    expect(namesFor("McLean-5").ids).toEqual([]);
  });
});

test("someone saved is enough only when the name is whole and the years fit", () => {
  const saved = (BirthDate) => [
    { person: { Name: "Brown-5", FirstName: "Andrew", LastNameAtBirth: "Brown", BirthDate }, from: "saved" },
  ];
  expect(namesFor("Andrew Brown", "", saved("1860-00-00"))).toEqual({ ids: ["Brown-5"], isSure: true });
  expect(namesFor("Andrew Bro", "", saved("1860-00-00"))).toEqual({ ids: ["Brown-5"], isSure: false });
  expect(namesFor("Andrew Brown", "", saved("1960-00-00"))).toEqual({ ids: ["Brown-5"], isSure: false });
  expect(namesFor("", "", saved("1860-00-00")).ids).not.toContain("Brown-5");
});

test("years to look in", () => {
  expect(whereToLook(page(), null)).toMatchObject({
    from: 1811,
    to: 1891,
    regions: ["Ross and Cromarty", "Tennessee"],
    countries: ["Scotland"],
  });
  expect(whereToLook(page(), { relation: "child" })).toMatchObject({ from: 1866, to: 1901 });
  expect(whereToLook(page(), null, "1870")).toMatchObject({ from: 1868, to: 1872 });
});

test.each([
  [1811, 1891],
  [1866, 1901],
  [1868, 1872],
  [1700, 1850],
  [1850, 1850],
  [1800, 1841],
])("%i–%i is covered", (from, to) => {
  const ranges = splitYears(from, to).map(({ BirthDate, dateSpread }) => [
    Number(BirthDate.slice(0, 4)) - dateSpread,
    Number(BirthDate.slice(0, 4)) + dateSpread,
    dateSpread,
  ]);
  for (let year = from; year <= to; year++) expect(ranges.some(([a, b]) => a <= year && year <= b)).toBe(true);
  for (const [, , spread] of ranges) expect(spread).toBeLessThanOrEqual(20);
});

test("a search widens when few are found, and goes on when asked", async () => {
  mockSearch.mockReset();
  const many = (start) =>
    Array.from({ length: 20 }, (_, index) => ({ Name: `Brown-${start + index}`, BirthDate: "1860-00-00" }));
  mockSearch.mockImplementation(async (app, params, fields, { start }) =>
    params.BirthLocation === "Tennessee"
      ? [0, [{ Name: "Brown-1", BirthDate: "1860-00-00" }], 1]
      : [0, many(start + 1), 50]
  );
  const search = createPeopleSearch({ first: "Andrew", last: "Brown" }, [
    { from: 1841, to: 1881, place: "Tennessee" },
    { from: 1841, to: 1881, place: "" },
  ]);
  const first = await search.next();
  expect(first.people).toHaveLength(20);
  expect(first.step.place).toBe("");
  expect(mockSearch).toHaveBeenCalledTimes(2);
  expect((await search.next()).people).toHaveLength(20);
  expect((await search.next()).people).toHaveLength(20);
  expect(search.hasMore()).toBe(false);
});

test("dates after a name", () => {
  expect(datesAfterName({ BirthDate: "1850-01-01", DeathDate: "1910-00-00" })).toBe(" (1850–1910)");
  expect(datesAfterName({ BirthDate: "1850-01-01" })).toBe(" (born 1850)");
  expect(datesAfterName({ DeathDate: "1910-00-00" })).toBe(" (died 1910)");
  expect(datesAfterName({ BirthDate: "1878-00-00", DeathDate: "0000-00-00", DeathDateDecade: "unknown" })).toBe(
    " (born 1878)"
  );
  expect(datesAfterName({})).toBe("");
});
