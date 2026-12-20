/*
Created By: Ian Beacall (Beacall-6)

Reading places for Suggested Matches Filters: which country a place is in, and which parts two places share.
The names come from the lists that Find Matches Scores and Auto Bio use. Unlike Find Matches Scores, this only reads
the country from the end of the place, and returns nothing when that isn't clear.
*/

import { countries } from "../auto_bio/countries";
import {
  ALIASES,
  AUSTRALIA_REGIONS,
  AUSTRALIA_REGION_LABELS,
  CANADA_REGIONS,
  CANADA_REGION_LABELS,
  MODERN_COUNTRY_NAMES,
  SOUTH_AFRICA_REGIONS,
  US_STATE_ABBREVIATION_TO_NAME,
  US_STATE_ALIAS_TO_NAME,
  US_STATE_CODE_TO_NAME,
  US_STATE_NAMES,
  US_TERRITORY_REGIONS,
} from "../find_matches_scores/match_location_data";
import { foldText, guessHistoricalUsStateLabel } from "../find_matches_scores/match_locations";

const US = "United States";
const ISLE_NATIONS = ["England", "Scotland", "Wales", "Ireland", "Northern Ireland"];
const CONTINENTS = ["africa", "southern africa", "asia", "europe", "north america", "south america", "oceania"];

/** "U.S.A." → "usa", "Québec" → "quebec". Names in other scripts, which foldText empties, are just lowercased. */
function placeKey(name) {
  const text = String(name || "").trim();
  return (foldText(text) || text.toLowerCase()).replace(/\b(\w) (?=\w\b)/g, "$1").replace(/^the /, "");
}

// key → { label, possible }: the country, and every country that the name could mean.
const PLACES = new Map();
const addPlaces = (names, label, possible = [label]) =>
  [...names].forEach((name) => PLACES.set(placeKey(name), { label, possible }));

MODERN_COUNTRY_NAMES.forEach((name) => addPlaces([name], name));
Object.entries(ALIASES).forEach(([alias, label]) => addPlaces([alias], label));
countries.forEach(({ name, nativeName }) => {
  const label = PLACES.get(placeKey(name))?.label || name;
  addPlaces([name, nativeName], label);
});
addPlaces(["America"], US);
addPlaces(["England"], "England");
addPlaces(["Scotland"], "Scotland");
addPlaces(["Wales", "Cymru"], "Wales");
// Ireland was one country until 1922.
addPlaces(["Ireland", "Éire", "Republic of Ireland"], "Ireland", ["Ireland", "Northern Ireland"]);
addPlaces(["Northern Ireland"], "Northern Ireland", ["Ireland", "Northern Ireland"]);
Object.entries(ALIASES)
  .filter(([alias, label]) => label === "United Kingdom" && !ISLE_NATIONS.some((nation) => placeKey(nation) === alias))
  .forEach(([alias]) => addPlaces([alias], "United Kingdom", ISLE_NATIONS));
addPlaces(["GB"], "United Kingdom", ISLE_NATIONS);
addPlaces(["British America", "British Colonial America", "Colonial America"], "British America", [US, "Canada"]);

// States, provinces and the like: key → the usual name's key, so that "MA" is the same as "Massachusetts".
const REGIONS = new Map();
const addRegions = (entries, country, possible) =>
  entries.forEach(([name, usualName]) => {
    REGIONS.set(placeKey(name), placeKey(usualName));
    addPlaces([name], country, possible);
  });
const asEntries = (names) => names.map((name) => [name, name]);

addPlaces(CANADA_REGIONS, "Canada");
addPlaces(AUSTRALIA_REGIONS, "Australia");
addPlaces(SOUTH_AFRICA_REGIONS, "South Africa");
addRegions([...asEntries([...US_STATE_NAMES, ...US_TERRITORY_REGIONS])], US);
addRegions(asEntries(["New England", "Dakota Territory", "Indian Territory"]), US);
addRegions(Object.entries(CANADA_REGION_LABELS), "Canada");
addRegions(Object.entries(AUSTRALIA_REGION_LABELS), "Australia");
addRegions(
  asEntries(
    ["Cape Province", "Kaapprovinsie", "Natal"].concat([...SOUTH_AFRICA_REGIONS].filter((name) => !/^south afr/.test(name)))
  ),
  "South Africa"
);
addRegions([["Georgia", "Georgia"]], "Georgia", [US, "Georgia"]);
addRegions([["Victoria", "Victoria"]], "Victoria", ["Australia", "Canada"]);

// For places typed without commas, e.g. "Hobart Tasmania Australia" or "Godfrey Bourbon County Kansas".
// Built before the abbreviations are added, as those could be the end of any name.
const TRAILING_LABELS = [US, "Canada", "Australia", "New Zealand", "South Africa", "Georgia", "Victoria", ...ISLE_NATIONS];
const TRAILING_PLACE = new RegExp(
  `(?:^|\\s)(${[...PLACES.keys()]
    .filter((key) => TRAILING_LABELS.includes(PLACES.get(key).label) || PLACES.get(key).label === "United Kingdom")
    // Not "South America"
    .filter((key) => (key.length > 2 || key === "uk" || key === "us") && key !== "america")
    .sort((a, b) => b.length - a.length)
    .join("|")})$`
);

addRegions(Object.entries(US_STATE_ABBREVIATION_TO_NAME), US);
addRegions(Object.entries(US_STATE_ALIAS_TO_NAME), US);
addRegions(Object.entries(US_STATE_CODE_TO_NAME), US);
// Codes that could also be a country or another state.
addRegions([["CA", "California"]], US, [US, "Canada"]);
addRegions([["DE", "Delaware"]], US, [US, "Germany"]);
addRegions([["IN", "Indiana"]], US, [US, "India"]);
addRegions([["WA", "Washington"]], US, [US, "Australia"]);
addRegions(
  Object.entries({
    AB: "Alberta",
    BC: "British Columbia",
    MB: "Manitoba",
    NB: "New Brunswick",
    NS: "Nova Scotia",
    ON: "Ontario",
    Ont: "Ontario",
    PEI: "Prince Edward Island",
    QC: "Quebec",
    Que: "Quebec",
    SK: "Saskatchewan",
  }),
  "Canada"
);
addRegions(
  Object.entries({ NSW: "New South Wales", QLD: "Queensland", TAS: "Tasmania", VIC: "Victoria" }),
  "Australia"
);

// Countries whose borders moved so much that one birthplace may be recorded under any of them.
const SHIFTING_BORDERS = [
  (
    "Albania,Armenia,Austria,Azerbaijan,Belarus,Belgium,Bosnia and Herzegovina,Bulgaria,Croatia,Cyprus,Czech Republic," +
    "Denmark,Estonia,Finland,France,Georgia,Germany,Greece,Hungary,Iceland,Israel,Italy,Jordan,Kosovo,Latvia,Lebanon," +
    "Liechtenstein,Lithuania,Luxembourg,Moldova,Montenegro,Netherlands,North Macedonia,Norway,Palestine,Poland,Romania," +
    "Russia,Serbia,Slovakia,Slovenia,Sweden,Switzerland,Syria,Turkey,Ukraine,Yugoslavia"
  ).split(","),
  ["India", "Pakistan", "Bangladesh", "Myanmar"],
  ["North Korea", "South Korea"],
  ["Sudan", "South Sudan"],
  ["Spain", "Portugal"],
  [US, "Mexico"],
];

const splitPlace = (place) =>
  String(place || "")
    .split(",")
    .map((part) => part.trim())
    .filter((part) => part && !CONTINENTS.includes(placeKey(part)));

/** The key in PLACES for the last part of a place, or undefined. */
function lastPartKey(part) {
  const key = placeKey(part);
  if (PLACES.has(key)) return key;
  // "Orange Free State Republic"
  const shorter = key.replace(/ (territory|republic)$/, "");
  if (PLACES.has(shorter)) return shorter;
  // "Province of Pennsylvania", "Virginia Colony"
  const historicalState = guessHistoricalUsStateLabel(part);
  if (historicalState) return placeKey(historicalState);
  // "Boston MA" or "Boston MA 02134", but not "born in"
  const code = part.replace(/\./g, "").match(/\s([A-Z]{2})(?:\s+\d{5}(?:-\d{4})?)?$/)?.[1];
  if (code && US_STATE_CODE_TO_NAME[code]) return placeKey(code);
  // "New Ireland" isn't Ireland
  return /\bnew (ireland|scotland)$/.test(key) ? undefined : key.match(TRAILING_PLACE)?.[1];
}

/**
 * The country of a place, as { label, possible }, where `possible` lists every country it could mean
 * ("UK" may be Scotland). Null if it isn't recognised, e.g. a lone town.
 */
export function placeCountry(location) {
  const parts = splitPlace(location);
  if (!parts.length) return null;
  const country = PLACES.get(lastPartKey(parts[parts.length - 1]));
  // "Wigtownshire, Scotland, United Kingdom" → Scotland
  if (country?.label === "United Kingdom" && parts.length > 1) {
    const nation = PLACES.get(placeKey(parts[parts.length - 2]));
    if (ISLE_NATIONS.includes(nation?.label)) return nation;
  }
  return country || null;
}

/** True only if both places have a recognised country and they can't be the same one. */
export function countriesConflict(a, b) {
  if (!a || !b) return false;
  return !a.possible.some(
    (one) =>
      b.possible.includes(one) ||
      SHIFTING_BORDERS.some((group) => group.includes(one) && b.possible.some((other) => group.includes(other)))
  );
}

/** Whether one part of a place is a country, in any of its names, and not a state or province. */
export function isCountryName(part) {
  const key = placeKey(part);
  return PLACES.has(key) && !REGIONS.has(key);
}

/** One form for every way of writing a part: "USA" and "United States", "MA" and "Massachusetts", "Co. Cork" and "Cork". */
function partKey(part) {
  const key = placeKey(part);
  if (REGIONS.has(key)) return REGIONS.get(key);
  if (PLACES.has(key)) return placeKey(PLACES.get(key).label);
  const historicalState = guessHistoricalUsStateLabel(part);
  if (historicalState) return placeKey(historicalState);
  return key.replace(/^(county|co) /, "").replace(/ (county|co)$/, "");
}

export const isSamePlacePart = (one, other) => partKey(one) === partKey(other);

/** A place's parts from the country down, adding the country after a state or province, and leaving out the UK. */
function partsFromCountry(place) {
  const parts = splitPlace(place);
  const last = parts[parts.length - 1];
  if (parts.length > 1 && PLACES.get(placeKey(last))?.label === "United Kingdom") {
    parts.pop();
  } else if (REGIONS.has(partKey(last))) {
    const { label, possible } = PLACES.get(partKey(last));
    if (possible.length === 1) parts.push(label);
  }
  return parts.reverse();
}

/**
 * The parts two places have in common, counting back from the country, as they're written in the second:
 * "Manchester, Lancashire, England" and "Liverpool, Lancashire, England, United Kingdom" share ["Lancashire", "England"].
 * `total` is how many parts the longer place has (leaving out the United Kingdom).
 */
export function sharedPlaceParts(a, b) {
  const [partsA, partsB] = [a, b].map(partsFromCountry);
  const shared = partsB.filter((part, i) => partsA[i] && isSamePlacePart(partsA[i], part));
  return { shared: shared.reverse(), total: Math.max(partsA.length, partsB.length) };
}
