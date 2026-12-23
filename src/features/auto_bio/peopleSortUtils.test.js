import { sortPeopleByBirthDate } from "./peopleSortUtils.js";

const person = (name, OrderBirthDate, status = "") => ({ name, OrderBirthDate, DataStatus: { BirthDate: status } });

const sortedNames = (people) => {
  sortPeopleByBirthDate(people);
  return people.map((p) => p.name);
};

describe("sortPeopleByBirthDate", () => {
  test("sorts by year, month and day, with a bare year before fuller dates in that year", () => {
    expect(
      sortedNames([
        person("d", "1911-05-02"),
        person("c", "1911-05-01"),
        person("b", "1911-00-00"),
        person("a", "1908-10-04"),
      ])
    ).toEqual(["a", "b", "c", "d"]);
  });

  test("puts a person with no birth date or decade last instead of throwing", () => {
    expect(
      sortedNames([
        person("missing", undefined),
        person("b", "1884-00-00"),
        { name: "bare" },
        person("a", "1875-00-00"),
      ])
    ).toEqual(["a", "b", "missing", "bare"]);
  });

  test("treats all-zero and unreadable dates as unknown, whatever their status", () => {
    expect(
      sortedNames([
        person("zero", "0000-00-00", "after"),
        person("unreadable", "unk5-07-02"),
        person("a", "1875-00-00"),
      ])
    ).toEqual(["a", "unreadable", "zero"]);
  });

  test("sorts an 'after' date after the date itself", () => {
    expect(sortedNames([person("after", "1880-00-00", "after"), person("in", "1880-06-01")])).toEqual(["in", "after"]);
  });
});
