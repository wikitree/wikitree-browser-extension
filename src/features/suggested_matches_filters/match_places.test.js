import { countriesConflict, isCountryName, isSamePlacePart, placeCountry, sharedPlaceParts } from "./match_places";

const conflict = (a, b) => countriesConflict(placeCountry(a), placeCountry(b));

describe("countries", () => {
  test.each([
    ["Kirkcowan, Wigtownshire, Scotland, United Kingdom", "Scotland"],
    ["Saint John, New Brunswick", "Canada"],
    ["Lambton, Canada West", "Canada"],
    ["Hobart Tasmania Australia", "Australia"],
    ["Sydney, New South Wales", "Australia"],
    ["Missouri", "United States"],
    ["Boston, New England", "United States"],
    ["Godfrey Bourbon County Kansas", "United States"],
    ["Sydney New South Wales", "Australia"],
    ["Oklahoma Territory", "United States"],
    ["Darwin, Northern Territory", "Australia"],
    ["Hopefield, Malmesbury, Cape Colony", "South Africa"],
    ["Jacobsdal, Orange Free State Republic, Southern Africa, Africa", "South Africa"],
    ["Santo Domingo, Dominican Republic", "Dominican Republic"],
    ["Kraków, Polska", "Poland"],
    ["Москва, Россия", "Russia"],
    ["Breslau, Prussia", "Germany"],
    ["Boston, MA", "United States"],
    ["Boston MA 02134", "United States"],
    ["Boston, Mass.", "United States"],
    ["Washington D.C.", "United States"],
    ["Philadelphia, Province of Pennsylvania", "United States"],
    ["Boston, Massachusetts, U.S.A.", "United States"],
    ["Chicago, Estados Unidos", "United States"],
    ["Toronto, Ont.", "Canada"],
    ["Sydney, N.S.W.", "Australia"],
  ])("%s is in %s", (place, label) => expect(placeCountry(place).label).toBe(label));
  test.each(["", "Wigtown", "Nowhere, New Ireland", "South America"])("doesn't know %j", (place) =>
    expect(placeCountry(place)).toBeNull()
  );

  test.each([
    ["Wigtownshire, Scotland", "England, United Kingdom", true],
    ["Wigtownshire, Scotland", "Cardiff, Wales", true],
    ["Wigtownshire, Scotland", "United Kingdom", false],
    ["Wigtownshire, Scotland", "Scotland, UK", false],
    ["Wigtownshire, Scotland", "Indiana, USA", true],
    ["Wigtownshire, Scotland", "", false],
    ["Wigtownshire", "Indiana, USA", false],
    ["Ohio, USA", "Ohio, United States of America", false],
    ["County Antrim, Ireland", "Belfast, Northern Ireland", false],
    ["Atlanta, Georgia", "Georgia, United States", false],
    ["Breslau, Germany", "Wrocław, Poland", false],
    ["Breslau, Germany", "Ohio, United States", true],
    ["Toronto, CA", "Ontario, Canada", false],
    ["Berlin, DE", "Berlin, Germany", false],
    ["London, England", "Boston, MA", true],
    ["Boston, British America", "Boston, Massachusetts", false],
  ])("%s and %s conflict: %s", (a, b, result) => {
    expect(conflict(a, b)).toBe(result);
    expect(conflict(b, a)).toBe(result);
  });
});

test.each([
  ["West Hartlepool, Durham, England, United Kingdom", ["England"], 3],
  ["Liverpool, Lancashire, England, United Kingdom", ["Lancashire", "England"], 3],
  ["Manchester, Lancashire, England", ["Manchester", "Lancashire", "England"], 3],
  ["Ancoats, Manchester, Lancashire, England", ["Manchester", "Lancashire", "England"], 4],
  ["Ayr, Scotland", [], 3],
  ["", [], 3],
])("Manchester and %j share %j", (place, shared, total) =>
  expect(sharedPlaceParts("Manchester, Lancashire, England", place)).toEqual({ shared, total })
);
test("countries match in their own language", () =>
  expect(sharedPlaceParts("Kraków, Poland", "Gdańsk, Polska").shared).toEqual(["Polska"]));

test.each([
  ["Boston, Suffolk, Massachusetts, United States", "Salem, Essex, Massachusetts, USA", ["Massachusetts", "USA"]],
  ["Boston, Massachusetts, United States", "Boston, MA, U.S.A.", ["Boston", "MA", "U.S.A."]],
  ["Boston, Massachusetts, United States", "Boston, Mass.", ["Boston", "Mass.", "United States"]],
  ["Boston, MA", "Salem, Massachusetts, United States of America", ["Massachusetts", "United States of America"]],
  ["Toronto, Ontario, Canada", "London, Canada West", ["Canada West", "Canada"]],
  ["Skibbereen, County Cork, Ireland", "Bantry, Co. Cork, Ireland", ["Co. Cork", "Ireland"]],
  ["Columbus, Ohio, USA", "Atlanta, Georgia, United States", ["United States"]],
])("%s and %s share %j", (a, b, shared) => expect(sharedPlaceParts(a, b).shared).toEqual(shared));

test("tells countries from states", () => {
  expect(["USA", "U.S.", "England", "Deutschland"].every(isCountryName)).toBe(true);
  expect(["MA", "Massachusetts", "Ontario", "Georgia", "Lancashire"].some(isCountryName)).toBe(false);
  expect(isSamePlacePart("MA", "Massachusetts")).toBe(true);
  expect(isSamePlacePart("MA", "ME")).toBe(false);
});
