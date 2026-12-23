import { fixUSLocation, stripPersonNameFromPlace } from "./locationUtils.js";
import usStates from "./us_states.json";

describe("stripPersonNameFromPlace", () => {
  // Wood-24677: "In 1841, William (54) was living in William Wood, Lichfield St Mary, Staffordshire."
  const william = { firstNames: ["William"], lastNames: ["Wood"] };

  test("drops the person's name from the front of a place", () => {
    expect(stripPersonNameFromPlace("William Wood, Lichfield St Mary, Staffordshire", william)).toBe(
      "Lichfield St Mary, Staffordshire"
    );
  });

  test("drops a name that includes a middle name", () => {
    expect(
      stripPersonNameFromPlace("William Waight Wood, Stafford, Staffordshire", {
        firstNames: ["William"],
        lastNames: ["Wood"],
      })
    ).toBe("Stafford, Staffordshire");
  });

  test("leaves a place that only shares the surname", () => {
    expect(stripPersonNameFromPlace("Wood Green, Middlesex", william)).toBe("Wood Green, Middlesex");
  });

  test("leaves a place that only shares the first name", () => {
    expect(
      stripPersonNameFromPlace("Charles City County, Virginia", { firstNames: ["Charles"], lastNames: ["Byrd"] })
    ).toBe("Charles City County, Virginia");
  });

  test("leaves an ordinary place alone", () => {
    expect(stripPersonNameFromPlace("Stafford, Staffordshire, England", william)).toBe(
      "Stafford, Staffordshire, England"
    );
    expect(stripPersonNameFromPlace("Beverly Hills, Los Angeles, California", william)).toBe(
      "Beverly Hills, Los Angeles, California"
    );
  });

  test("does nothing without names to go on", () => {
    expect(stripPersonNameFromPlace("William Wood, Lichfield St Mary", {})).toBe("William Wood, Lichfield St Mary");
    expect(stripPersonNameFromPlace("William Wood, Lichfield St Mary", { firstNames: ["William"] })).toBe(
      "William Wood, Lichfield St Mary"
    );
  });

  test("does nothing to a place with no comma", () => {
    expect(stripPersonNameFromPlace("William Wood", william)).toBe("William Wood");
    expect(stripPersonNameFromPlace("", william)).toBe("");
  });
});

describe("fixUSLocation", () => {
  const allOn = { changeUS: true, expandStates: true };
  const fix = (Location, date, options = allOn, notes = []) =>
    fixUSLocation({ Location, Date: date, Event: "birth" }, usStates, options, notes).Location;

  test("every state became part of the United States no later than it became a state", () => {
    expect(usStates).toHaveLength(50);
    usStates.forEach((state) => {
      expect(state.becameUS).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(state.becameUS <= state.admissionDate).toBe(true);
    });
  });

  test.each([
    ["1895-06-01", "Honolulu, Republic of Hawai'i"],
    ["1898-08-11", "Honolulu, Republic of Hawai'i"],
    ["1898-08-12", "Honolulu, Hawaii Territory, United States"],
    ["1903-01-01", "Honolulu, Hawaii Territory, United States"],
    ["1959-08-21", "Honolulu, Hawaii, United States"],
  ])("writes Hawaii as it was on %s", (date, expected) => {
    ["Honolulu, Hawaii", "Honolulu, HI", "Honolulu, Hawaii, United States", "Honolulu, HI, USA"].forEach((place) => {
      expect(fix(place, date)).toBe(expected);
    });
  });

  test("leaves a territory that is already right", () => {
    const place = "Honolulu, Hawaii Territory, United States";
    expect(fix(place, "1900-01-01")).toBe(place);
  });

  test.each([
    ["Honolulu, Hawaii Territory", "1900-01-01", "Honolulu, Hawaii Territory, United States"],
    ["Honolulu, Territory of Hawaii", "1900-01-01", "Honolulu, Territory of Hawaii, United States"],
    ["Honolulu, Hawaii Territory, USA", "1900-01-01", "Honolulu, Hawaii Territory, United States"],
    ["Hawaii Territory", "1900-01-01", "Hawaii Territory, United States"],
    ["Yankton, Dakota Territory", "1880-01-01", "Yankton, Dakota Territory, United States"],
    ["Little Rock, Arkansas Territory", "1825-01-01", "Little Rock, Arkansas Territory, United States"],
    ["Marietta, Northwest Territory", "1795-01-01", "Marietta, Northwest Territory, United States"],
    ["St. Louis, District of Louisiana", "1805-01-01", "St. Louis, District of Louisiana, United States"],
    ["Provo, Utah Territory", "1870-01-01", "Provo, Utah Territory, United States"],
    ["Sitka, District of Alaska", "1890-01-01", "Sitka, District of Alaska, United States"],
  ])("adds United States to a typed territory: %s", (place, date, expected) => {
    expect(fix(place, date)).toBe(expected);
  });

  // Names people have put on WikiTree, from the WikiTree+ Countries table
  test.each([
    ["Washington, D.C.", "1900-01-01", "Washington, District of Columbia, United States"],
    ["Washington D.C., United States", "1900-01-01", "Washington, District of Columbia, United States"],
    ["Washington, DC, USA", "1900-01-01", "Washington, District of Columbia, United States"],
    ["Washington, District of Columbia", "1900-01-01", "Washington, District of Columbia, United States"],
    ["Seattle, Washington", "1900-01-01", "Seattle, Washington, United States"],
    ["Richmond, Commonwealth of Virginia", "1780-01-01", "Richmond, Commonwealth of Virginia, United States"],
    ["New Orleans, Orleans Territory", "1808-01-01", "New Orleans, Orleans Territory, United States"],
    ["Tahlequah, Indian Territory", "1880-01-01", "Tahlequah, Indian Territory, United States"],
    ["Newport, Rhode Island", "1780-01-01", "Newport, Rhode Island and Providence Plantations, United States"],
    [
      "Newport, Rhode Island and Providence Plantations",
      "1780-01-01",
      "Newport, Rhode Island and Providence Plantations, United States",
    ],
    ["York, District of Maine", "1800-01-01", "York, District of Maine, Massachusetts, United States"],
    ["York, Maine District, United States", "1800-01-01", "York, Maine District, Massachusetts, United States"],
    ["Salem, Province of Massachusetts Bay", "1780-01-01", "Salem, Massachusetts, United States"],
    ["Boston, Mass", "1900-01-01", "Boston, Massachusetts, United States"],
    ["Peoria, ill", "1900-01-01", "Peoria, Illinois, United States"],
    ["Memphis, Tenn.", "1900-01-01", "Memphis, Tennessee, United States"],
    ["Albany, N Y", "1900-01-01", "Albany, New York, United States"],
    ["Raleigh, N.C.", "1900-01-01", "Raleigh, North Carolina, United States"],
    ["Albany, New York State", "1900-01-01", "Albany, New York, United States"],
    ["Seattle, Washington State", "1900-01-01", "Seattle, Washington, United States"],
    ["Wheeling, VA (now WV)", "1850-01-01", "Wheeling, Virginia, United States"],
    ["Wheeling, VA (now WV)", "1870-01-01", "Wheeling, West Virginia, United States"],
    ["Toledo, Ohio, U.S.", "1900-01-01", "Toledo, Ohio, United States"],
    ["Toledo, Ohio, U S A", "1900-01-01", "Toledo, Ohio, United States"],
    ["Toledo, Ohio, Vereinigte Staaten von Amerika", "1900-01-01", "Toledo, Ohio, United States"],
    ["Toledo, Ohio, États-Unis d'Amérique", "1900-01-01", "Toledo, Ohio, United States"],
  ])("corrects a name in use on WikiTree: %s in %s", (place, date, expected) => {
    expect(fix(place, date)).toBe(expected);
  });

  test.each([
    ["Washington, D.C.", "1780-01-01"],
    ["Perth, W.A.", "1900-01-01"],
    ["Richmond, Commonwealth of Virginia", "1776-07-01"],
    ["Honolulu, Hawaii Territory", "1890-01-01"],
    ["Darwin, Northern Territory", "1950-01-01"],
    ["Dawson, Yukon Territory", "1900-01-01"],
    ["Natchez, West Florida (Spain)", "1796-01-01"],
    ["Honolulu, Republic of Hawai'i", "1895-01-01"],
  ])("does not add United States to %s in %s", (place, date) => {
    expect(fix(place, date)).toBe(place);
  });

  test("keeps USA after a territory when variants are not being changed", () => {
    expect(fix("Honolulu, Hawaii Territory, USA", "1900-01-01", {})).toBe("Honolulu, Hawaii Territory, USA");
  });

  test("keeps the names of the original states from 1776", () => {
    expect(fix("Philadelphia, Pennsylvania, USA", "1780-01-01")).toBe("Philadelphia, Pennsylvania, United States");
    expect(fix("Savannah, Georgia", "1780-01-01")).toBe("Savannah, Georgia, United States");
    expect(fix("Boston, Massachusetts", "1780-01-01")).toBe("Boston, Massachusetts, United States");
    expect(fix("Philadelphia, Pennsylvania, United States", "1770-01-01")).toBe(
      "Philadelphia, Province of Pennsylvania"
    );
  });

  // Dates from the Newberry Library's Atlas of Historical County Boundaries and the acts of Congress
  test.each([
    ["Kansas", "1804-01-01", "Louisiana Purchase"],
    ["Kansas", "1805-01-01", "District of Louisiana"],
    ["Kansas", "1810-01-01", "Louisiana Territory"],
    ["Kansas", "1812-12-06", "Louisiana Territory"],
    ["Kansas", "1812-12-07", "Missouri Territory"],
    ["Kansas", "1840-01-01", "Unorganized US Territory"],
    ["Kansas", "1854-05-30", "Kansas Territory"],
    ["Illinois", "1785-01-01", "Unorganized US Territory"],
    ["Ohio", "1787-07-13", "Northwest Territory"],
    ["Wisconsin", "1801-01-01", "Indiana Territory"],
    ["Alabama", "1817-08-14", "Mississippi Territory"],
    ["Alabama", "1817-08-15", "Alabama Territory"],
    ["Arkansas", "1819-07-03", "Missouri Territory"],
    ["Arkansas", "1819-07-04", "Arkansaw Territory"],
    ["Iowa", "1834-06-27", "Unorganized US Territory"],
    ["Iowa", "1834-06-28", "Michigan Territory"],
    ["Iowa", "1838-07-03", "Iowa Territory"],
    ["Montana", "1864-05-26", "Montana Territory"],
    ["South Dakota", "1825-01-01", "Unorganized US Territory"],
    ["South Dakota", "1860-01-01", ["Unorganized US Territory", "Nebraska Territory"]],
    ["Kentucky", "1778-01-01", "Kentucky County, Virginia"],
    ["Kentucky", "1781-01-01", "Virginia"],
    ["Kentucky", "1785-01-01", "District of Kentucky, Virginia"],
    ["Tennessee", "1780-01-01", "North Carolina"],
    ["Tennessee", "1786-01-01", ["North Carolina", "Republic of Franklin"]],
    ["Tennessee", "1789-01-01", "North Carolina"],
    ["Wyoming", "1866-01-01", ["Dakota Territory", "Idaho Territory", "Utah Territory"]],
    ["Oklahoma", "1900-01-01", ["Oklahoma Territory", "Indian Territory"]],
  ])("knows what %s was called on %s", (state, date, names) => {
    const notes = [];
    const location = fix("Town, " + state, date, allOn, notes);
    if (typeof names == "string") {
      expect(location).toBe("Town, " + names + ", United States");
      expect(notes).toEqual([]);
    } else {
      expect(location).toBe("Town, " + state + ", United States");
      const listed = notes[0].replace("Possible correct locations for birth are: ", "").split("; ");
      expect(listed.sort()).toEqual(names.map((name) => name + ", United States").sort());
    }
  });

  test("every old name from the US period has dates in the right order", () => {
    usStates.forEach((state) => {
      Object.entries(state.former_names || {}).forEach(([name, dates]) => {
        [dates].flat().forEach(({ start, end }) => {
          if (/^\d/.test(start) && start >= state.becameUS) {
            expect([state.name, name, start < end]).toEqual([state.name, name, true]);
          }
        });
      });
    });
  });

  test("changes only the state when a town shares its name", () => {
    expect(fix("Kansas City, Kansas, Kansas", "1860-01-01")).toBe(
      "Kansas City, Kansas, Kansas Territory, United States"
    );
    expect(fix("New York, New York", "1750-01-01")).toBe("New York, Province of New York");
  });

  test("does not say United States twice or leave stray spaces", () => {
    expect(fix("Detroit, Michigan", "1795-01-01")).toBe("Detroit, Northwest Territory, United States");
    expect(fix("Provo, Utah", "1870-01-01")).toBe("Provo, Utah Territory, United States");
  });

  test("notes the possible names when there are several", () => {
    const notes = [];
    expect(fix("Pensacola, Florida", "1821-08-01", allOn, notes)).toBe("Pensacola, Florida, United States");
    expect(notes).toEqual([
      "Possible correct locations for birth are: Florida Territory, United States; Spanish West Florida",
    ]);
  });

  test("never puts a foreign name in the United States", () => {
    const notes = [];
    expect(fix("Natchez, Mississippi", "1796-01-01", allOn, notes)).toBe("Natchez, Mississippi, United States");
    expect(notes).toEqual(["Possible correct locations for birth are: West Florida (Spain); Georgia, United States"]);
  });

  test("respects the options", () => {
    expect(fix("Honolulu, HI, USA", "1900-01-01", {})).toBe("Honolulu, HI, USA");
    expect(fix("Honolulu, HI, USA", "1890-01-01", {})).toBe("Honolulu, HI");
  });

  test("leaves places outside the United States alone", () => {
    expect(fix("Stafford, Staffordshire, England", "1850-01-01")).toBe("Stafford, Staffordshire, England");
  });
});
