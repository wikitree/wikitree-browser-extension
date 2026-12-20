import {
  compareMatchDates,
  datesConflict,
  parseMatchDate,
  surnameScore,
  unlikelyReason,
} from "./match_likelihood";

const compare = (a, b, status) => compareMatchDates(parseMatchDate(a, status), parseMatchDate(b));

describe("dates", () => {
  test.each([
    ["07 Sep 1849", 1849, 9, 7, ""],
    ["September 7, 1849", 1849, 9, 7, ""],
    ["1849-09-07", 1849, 9, 7, ""],
    ["Sep 1849", 1849, 9, 0, ""],
    ["1849", 1849, 0, 0, ""],
    ["abt\n\t\t1851\n", 1851, 0, 0, "about"],
    ["bef 1848", 1848, 0, 0, "before"],
    ["1850s", 1850, 0, 0, "decade"],
  ])("reads %j", (text, year, month, day, qualifier) => {
    expect(parseMatchDate(text)).toEqual({ year, month, day, qualifier });
  });
  test.each(["", undefined, "unknown"])("no year in %j", (text) => expect(parseMatchDate(text)).toBeNull());

  test.each([
    ["1850", "1850", "year"],
    ["1850", "abt 1850", "partial"],
    ["1850", "abt 1851", ""],
    ["1850", "05 Jul 1850", "year"],
    ["5 Jul 1850", "05 Jul 1850", "date"],
    ["1850-07-05", "05 Jul 1850", "date"],
    ["5 Jul 1850", "abt 5 Jul 1850", "partial"],
    ["5 Jul 1850", "06 Jul 1850", "year"],
    ["1850", "1850s", ""],
  ])("%s and %s: %j", (a, b, result) => expect(compare(a, b)).toBe(result));
  test("an uncertain new date is partial too", () => expect(compare("1850", "1850", "guess")).toBe("partial"));

  test.each([
    ["1850", "1860", false],
    ["1850", "1861", true],
    ["1850", "abt 1870", false],
    ["1850", "abt 1871", true],
    ["1850", "bef 1900", false],
    ["1850", "bef 1830", true],
    ["1850", "aft 1800", false],
    ["1850", "aft 1870", true],
    ["1850", "", false],
  ])("%s and %s conflict: %s", (a, b, result) =>
    expect(datesConflict(parseMatchDate(a), parseMatchDate(b))).toBe(result)
  );
});

test.each([
  [["Aitken"], "Thomas Aitken", 0.5],
  [["Aitken"], "Thomas Aitkin", 0.25],
  [["Aitken"], "Thomas Adams", 0],
  [["Smith", "Jones"], "Mary Ann (Smith) Brown", 0.5],
  [["Li"], "Wei Lo", 0],
])("surname %j in %s scores %d", (surnames, name, score) => expect(surnameScore(surnames, name)).toBe(score));

describe("unlikelyReason", () => {
  const person = { FirstName: "Thomas", LastNameAtBirth: "Aitken", BirthDate: "5 Jul 1850", BirthLocation: "Wigtownshire, Scotland" };
  const match = (BirthDate, BirthLocation, fullName = "Thomas Adams") => ({ fullName, BirthDate, BirthLocation });

  test("another country", () =>
    expect(unlikelyReason(person, match("1850", "Ohio, USA"))).toEqual({
      type: "country",
      text: "born in the United States",
    }));
  test("too far apart", () => expect(unlikelyReason(person, match("1870", "")).type).toBe("date"));
  test.each(["certain", "blank", undefined])("counts when the status is %s", (status) => {
    const statuses = { date: status, place: status };
    expect(unlikelyReason(person, match("1850", "Ohio, USA"), statuses).type).toBe("country");
    expect(unlikelyReason(person, match("1870", "Ayr, Scotland"), statuses).type).toBe("date");
  });
  test("an uncertain place doesn't count", () => {
    expect(unlikelyReason(person, match("1850", "Ohio, USA"), { place: "guess" })).toBeNull();
    expect(unlikelyReason(person, match("1850", ""), { place: "guess" })).toBeNull();
  });
  test.each(["guess", "before", "after"])("a date marked %s doesn't count", (date) =>
    expect(unlikelyReason(person, match("1870", "Ayr, Scotland"), { date })).toBeNull());
  test("nor does one typed with abt", () =>
    expect(unlikelyReason({ ...person, BirthDate: "abt 1850" }, match("1870", "Ayr, Scotland"))).toBeNull());
  test("an unrecognised birthplace is no conflict", () =>
    expect(unlikelyReason(person, match("1850", "At Sea"))).toBeNull());
  test("no birthplace needs the same name and year, or a death in the country", () => {
    expect(unlikelyReason(person, match("1850", "")).type).toBe("noPlace");
    expect(unlikelyReason(person, match("abt 1851", "", "Thomas John Aitken")).type).toBe("noPlace");
    expect(unlikelyReason(person, match("abt 1850", "", "Thomas John Aitken"))).toBeNull();
    const died = (DeathLocation) => ({ ...match("1851", ""), DeathLocation });
    expect(unlikelyReason(person, died("Ayr, Scotland"))).toBeNull();
    expect(unlikelyReason(person, died("Queensland, Australia")).type).toBe("noPlace");
  });
  test("the same name and exact birth day is kept, wherever the birth", () => {
    expect(unlikelyReason(person, match("05 Jul 1850", "Ohio, USA", "Thomas Aitken"))).toBeNull();
    expect(unlikelyReason(person, match("1850", "Ohio, USA", "Thomas Aitken"))).not.toBeNull();
  });
});
