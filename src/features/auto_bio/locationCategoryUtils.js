/**
 * Location categories: turning a place name into a WikiTree category, with the
 * jurisdiction fallbacks and country-specific rules that go with it.
 */
import $ from "jquery";
import { wtAPICatCIBSearch } from "../../core/API/wtPlusAPI";
import { promiseWithTimeout } from "./asyncUtils.js";
import { countries } from "./countries.js";
import {
  appalachiaStates,
  findUSState as findUSStateInStates,
  irishCounties,
  isSameDateOrAfter,
} from "./locationUtils.js";
import { getUSStates, loadUSStates } from "./usStatesStore.js";

const AUSTRALIAN_LOCATION_ALIASES = {
  ACT: "Australian Capital Territory",
  NSW: "New South Wales, Australia",
  "New South Wales": "New South Wales, Australia",
  NT: "Northern Territory of Australia",
  "Northern Territory": "Northern Territory of Australia",
  QLD: "Queensland, Australia",
  Queensland: "Queensland, Australia",
  SA: "South Australia, Australia",
  "South Australia": "South Australia, Australia",
  TAS: "Tasmania, Australia",
  Tasmania: "Tasmania, Australia",
  VIC: "Victoria, Australia",
  Victoria: "Victoria, Australia",
  WA: "Western Australia, Australia",
  "Western Australia": "Western Australia, Australia",
  "Australian Capital Territory": "Australian Capital Territory",
};

export function findUSState(location) {
  return findUSStateInStates(location, getUSStates());
}

function extractCategoryName(categoryText) {
  if (!categoryText) {
    return null;
  }

  const match = categoryText.match(/^\[\[Category:\s*([^\]]+?)\s*\]\]/i);
  return match ? match[1].trim() : null;
}

function hasEquivalentCategory(categoryText, categoryItems = []) {
  const categoryName = extractCategoryName(categoryText);
  if (!categoryName) {
    return false;
  }

  return categoryItems.some((item) => extractCategoryName(item) === categoryName);
}

function textContainsEquivalentCategory(text, categoryText) {
  const categoryName = extractCategoryName(categoryText);
  if (!categoryName || !text) {
    return false;
  }

  return text.split("\n").some((line) => extractCategoryName(line.trim()) === categoryName);
}

export function addUniqueCategoryToStuffBeforeTheBio(categoryText) {
  if (!categoryText) {
    return false;
  }

  const stuffBeforeTheBio = window.sectionsObject?.StuffBeforeTheBio?.text;
  if (!Array.isArray(stuffBeforeTheBio)) {
    return false;
  }

  if (hasEquivalentCategory(categoryText, stuffBeforeTheBio)) {
    return false;
  }

  if (textContainsEquivalentCategory(window.textBeforeTheBio, categoryText)) {
    return false;
  }

  stuffBeforeTheBio.push(categoryText);
  return true;
}

export async function getLocationCategoriesForSourcePlaces() {
  // Check if window.profilePerson.referencePlaces exists and is an array
  if (!Array.isArray(window.profilePerson.referencePlaces)) {
    return [];
  }

  const results = [];

  for (const place of window.profilePerson.referencePlaces) {
    // Assuming "type" is something you know for each place, or it's the same for all places.
    const type = "Source"; // Replace with the appropriate type for each place

    const foundCategory = await getLocationCategory(type, place);
    if (foundCategory) {
      results.push({
        place,
        category: foundCategory,
      });
    }
  }

  return results;
}

export function removeCountryName(location) {
  const usVariants = ["United States", "USA", "U.S.A.", "US", "U.S.", "United States of America", "U S A", "U S"];
  const ukVariants = ["UK", "United Kingdom", "England", "Scotland", "Wales"];

  let locationSplit = location.split(", ").reverse();

  // Remove country name for US
  if (usVariants?.includes(locationSplit[0])) {
    locationSplit.shift();
  }
  // Remove country name for UK
  else if (ukVariants?.includes(locationSplit[0])) {
    locationSplit.shift();

    // Remove additional country name if it's also a UK variant (e.g., "England, United Kingdom")
    if (ukVariants?.includes(locationSplit[0])) {
      locationSplit.shift();
    }
  }

  // Remove country name for other countries
  else {
    countries.forEach((country) => {
      if (country.name == locationSplit[0] || country.nativeName == locationSplit[0]) {
        locationSplit.shift();
      }
    });
  }

  // Reconstruct the location string without the country name(s)
  return locationSplit.reverse().join(", ");
}

function generateCombinations(location) {
  location = location.split(". Born")[0].trim(); // Remove "Born" part if present

  const replacements = [
    { full: "Saint", abbr: "St." },
    { full: "Fort", abbr: "Ft." },
    { full: "Mount", abbr: "Mt." },
    { full: "County", abbr: "Co." },
    { full: "Heights", abbr: "Hts." },
    { full: "Township", abbr: "Twp." },
    { full: "Lakes", abbr: "Lks." },
    { full: "Falls", abbr: "Fls." },
    { full: "Springs", abbr: "Spgs." },
  ];

  const resultSet = new Set([location]);
  const locationSplit = location.split(/, /);
  if (locationSplit.length > 1) {
    resultSet.add(locationSplit[0] + ", " + locationSplit[1]);
  }

  function replaceAndAdd(str, find, replace) {
    let index = str.indexOf(find);
    while (index !== -1) {
      const before = str.substring(0, index);
      const after = str.substring(index + find.length);
      const newStr = before + replace + after;

      resultSet.add(newStr);

      index = str.indexOf(find, index + find.length);
    }
  }

  let somethingChanged = true;

  while (somethingChanged) {
    somethingChanged = false;

    for (const loc of Array.from(resultSet)) {
      for (const { full, abbr } of replacements) {
        const initialSize = resultSet.size;

        replaceAndAdd(loc, full, abbr);
        replaceAndAdd(loc, abbr, full);

        if (resultSet.size > initialSize) {
          somethingChanged = true;
        }
      }
    }
  }

  const array = Array.from(resultSet);
  return array;
}

// Generate fallback place strings by dropping interior jurisdictions.
// Example: "Drachten, Smallingerland, Friesland, Nederland" ->
// "Drachten, Friesland, Nederland" and "Drachten, Friesland"
function generateJurisdictionFallbacks(location) {
  if (!location || typeof location !== "string") {
    return [];
  }

  const parts = location
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);

  const fallbacks = new Set();

  function addWithOptionalNoCountry(variant) {
    if (!variant) {
      return;
    }
    fallbacks.add(variant);

    // Also try a no-country form because many categories omit the country.
    const variantParts = variant
      .split(",")
      .map((part) => part.trim())
      .filter(Boolean);
    if (variantParts.length >= 3) {
      fallbacks.add(variantParts.slice(0, -1).join(", "));
    }
  }

  // Remove one interior segment at a time, preserving first and last.
  // This must run for 3+ parts because countries are often removed earlier,
  // leaving strings like "Town, District, County".
  if (parts.length >= 3) {
    for (let i = 1; i < parts.length - 1; i++) {
      const variant = parts.filter((_, index) => index !== i).join(", ");
      addWithOptionalNoCountry(variant);
    }
  }

  // Common fallback: first place + penultimate + country.
  // Useful when a municipality is present in the profile but absent in category names.
  if (parts.length >= 3) {
    const compactVariant = [parts[0], parts[parts.length - 2], parts[parts.length - 1]].join(", ");
    addWithOptionalNoCountry(compactVariant);
  }

  return Array.from(fallbacks);
}

// Function to check and replace the county name before 'Ireland'
function addCountyForIreland(locations) {
  return locations.map((location) => {
    const parts = location.split(",").map((part) => part.trim()); // Split by commas and trim parts

    // Check if the last part is "Ireland" and there are at least 2 parts
    if (parts.length >= 2 && parts[parts.length - 1] === "Ireland") {
      let county = parts[parts.length - 2]; // Get the part before "Ireland"

      // Check if this part is a known county and doesn't start with "County"
      if (irishCounties.includes(county) && !county.startsWith("County")) {
        county = `County ${county}`; // Prepend "County"
        parts[parts.length - 2] = county; // Update the location part
      }
    }

    return parts.join(", "); // Reassemble the location
  });
}

/**
 * If a profile’s county is within ARC-defined Appalachia for the given state,
 * add  [[Category: {State} Appalachians]]  to StuffBeforeTheBio.
 *
 * @param {string} location  – full place string (e.g. “Jefferson Co., Tennessee, USA”)
 * @param {string} thisState – plain-text state name (e.g. “Tennessee”)
 */
async function appalachiaCategory(location, thisState) {
  /* ------------------------------------------------------------------
   * 1. Load the county list exactly once, even with overlapping calls
   * ----------------------------------------------------------------*/
  if (!window.__appalachiaCountiesPromise) {
    window.__appalachiaCountiesPromise = import("./appalachia_counties.json").then((m) => m.default); // keep only the default export
  }

  /** @type {{[state:string]: string[]}} */
  const countiesObj = await window.__appalachiaCountiesPromise;

  /* ------------------------------------------------------------------
   * 2. Pull the county that immediately precedes the state in the place string
   * ----------------------------------------------------------------*/
  const parts = location.split(", ").map((p) => p.trim());
  const stateIndex = parts.findIndex((p) => p.toLowerCase() === thisState.toLowerCase());
  if (stateIndex <= 0) {
    return;
  }

  const county = parts[stateIndex - 1] // raw piece
    .replace(/\s+(County|Co\.?)$/i, "") // strip “County”, “Co”, “Co.”
    .trim();

  /* ------------------------------------------------------------------
   * 3. Is that county in the Appalachian list for this state?
   * ----------------------------------------------------------------*/
  const countyList = countiesObj[thisState] ?? [];
  const isAppalachian = countyList.some((c) => c.toLowerCase() === county.toLowerCase());
  if (!isAppalachian) {
    return;
  }

  /* ------------------------------------------------------------------
   * 4. Add the category if it isn’t already present
   * ----------------------------------------------------------------*/
  const stuff = window.sectionsObject?.StuffBeforeTheBio?.text;
  if (!Array.isArray(stuff)) {
    return;
  }

  const tag = `[[Category: ${thisState} Appalachians]]`;
  addUniqueCategoryToStuffBeforeTheBio(tag);
}

function getAustralianCategoryDate(type) {
  if (type === "Birth") {
    return $("#mBirthDate").val() || "";
  }
  if (type === "Death" || type === "Cemetery") {
    return $("#mDeathDate").val() || "";
  }
  if (type === "Marriage") {
    const spouseList = Array.isArray(window.profilePerson?.Spouses)
      ? window.profilePerson.Spouses.filter(Boolean)
      : Object.values(window.profilePerson?.Spouses || {}).filter(Boolean);
    const spouse = spouseList.find((entry) => entry?.marriage_date) || spouseList[0];
    return spouse?.marriage_date || "";
  }
  return "";
}

export function resolveAustralianCategoryLocation(location, type, australianLocations) {
  if (!location) {
    return { location, note: "" };
  }

  const originalLocation = location
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean)
    .join(", ");

  // Strip the country name to isolate the state/territory portion for lookup.
  // We deliberately do NOT check the original last part (e.g. "Australia") as a
  // canonical key — that would match the country itself and corrupt the location.
  const searchLocation = removeCountryName(originalLocation);
  const locationParts = searchLocation.split(/, /);
  const lastPart = locationParts[locationParts.length - 1];

  const aliasLocation = AUSTRALIAN_LOCATION_ALIASES[lastPart];
  const canonicalLocation = australianLocations[lastPart] ? lastPart : aliasLocation;

  if (!canonicalLocation || !australianLocations[canonicalLocation]) {
    // Not an Australian state/territory — return the original location unchanged
    // so we don't inadvertently strip country names from UK or other places.
    return { location: originalLocation, note: "" };
  }

  const dateValue = getAustralianCategoryDate(type);
  const locationRecord = australianLocations[canonicalLocation];
  let resolvedLocation = canonicalLocation;

  if (dateValue && locationRecord?.startDate && !isSameDateOrAfter(dateValue, locationRecord.startDate)) {
    resolvedLocation = locationRecord.previousName || canonicalLocation;
  } else if (locationRecord?.modernName) {
    resolvedLocation = locationRecord.modernName;
  }

  // If the state name hasn't actually changed, return the full original location
  // unchanged so the country suffix (e.g. ", Australia") is preserved.
  if (resolvedLocation === lastPart) {
    return { location: originalLocation, note: "" };
  }

  locationParts[locationParts.length - 1] = resolvedLocation;

  const note =
    aliasLocation && !window.autoBioOptions?.checkAustralia ? `Australian location should be ${resolvedLocation}.` : "";

  return { location: locationParts.join(", "), note };
}

/* One WT+ search per place string per page. Auto Bio, Auto Categories and the wiki-link resolver
look up the same places (the birthplace is usually a source place too), and every lookup sends
several searches, so without this the same queries went to WT+ again and again.
A failed search is forgotten so a later lookup can try again. */
const categorySearchCache = new Map();

function searchCategories(categoryType, query) {
  const key = categoryType + "|" + query;
  if (!categorySearchCache.has(key)) {
    const search = promiseWithTimeout(
      wtAPICatCIBSearch("AutoBio_" + categoryType, categoryType, query),
      5000,
      `wtAPICatCIBSearch("AutoBio_${categoryType}, ${categoryType}, ${query})`
    ).catch((error) => {
      categorySearchCache.delete(key);
      throw error;
    });
    categorySearchCache.set(key, search);
  }
  return categorySearchCache.get(key);
}

export function clearCategorySearchCache() {
  categorySearchCache.clear();
}

function getYearFromDateString(dateStr) {
  // WT+ timeframe dates come in many formats ("1 February 1841", "Jan 1, 2016", "1241");
  // the year is the only 3-4 digit number in all of them.
  const match = String(dateStr || "").match(/\b\d{3,4}\b/);
  const year = match ? parseInt(match[0], 10) : null;
  return year || null;
}

function isWithinCategoryTimeframe(aCat, eventYear) {
  if (!eventYear) {
    return true;
  }
  const start = getYearFromDateString(aCat?.startDate);
  const end = getYearFromDateString(aCat?.endDate);
  if (start && eventYear < start) {
    return false;
  }
  if (end && eventYear > end) {
    return false;
  }
  return true;
}

/**
 * @param {string} type Birth, Death, Marriage, Cemetery, or anything else for a place found elsewhere
 * @param {string|null} location the place, for the types that do not read it from the form
 * @param {{sideEffects?: boolean, modernAustralianName?: boolean}} [options] with sideEffects false the
 *   place is only looked up: no Appalachia category is added to the bio and no note is added to the
 *   Auto Bio notes. modernAustralianName searches the modern state name whatever the event date; it is
 *   the fallback when a colonial-era name finds nothing.
 */
export async function getLocationCategory(type, location = null, options = {}) {
  const sideEffects = options.sideEffects !== false;
  await loadUSStates();

  let categoryType = "location";

  if (["Birth", "Death"].includes(type)) {
    const inputVal = $("#m" + type + "Location").val();
    if (inputVal != "") {
      location = inputVal;
    } else {
      return;
    }
  }

  let marriageDate = null;
  if ("Marriage" === type) {
    if (window.profilePerson.Spouses) {
      const spouseList = Array.isArray(window.profilePerson.Spouses)
        ? window.profilePerson.Spouses.filter(Boolean)
        : Object.values(window.profilePerson.Spouses).filter(Boolean);
      const spouse = spouseList.find((s) => s?.marriage_location) || spouseList[0];
      if (spouse?.marriage_location) {
        location = spouse.marriage_location;
        marriageDate = spouse.marriage_date;
      } else {
        return;
      }
    } else {
      return;
    }
  }
  let cemeteryVariants = [];
  if (type === "Cemetery") {
    if (window.profilePerson.Cemetery || window.profilePerson.CemeteryFull) {
      location = window.profilePerson.CemeteryFull || window.profilePerson.Cemetery;
      categoryType = "cemetery";
      cemeteryVariants = generateCombinations(location);
      // Remove any that matches 'undefined' anywhere in the text
      cemeteryVariants = cemeteryVariants.filter((variant) => !variant.match(/undefined/i));

      console.log("Cemetery variants:", cemeteryVariants);
    } else {
      return;
    }
  }

  function isFirstWordInText(type, category) {
    const firstWord = category.split(/[, ]/)[0];
    const string = $("#m" + type + "Location").val();
    if (!string) {
      return false;
    }
    return string.match(new RegExp("\\b" + firstWord + "\\b", "i"));
  }

  function sameState(location1, location2) {
    const state1 = findUSState(location1);
    if (!state1) {
      return "notUS";
    }
    const state2 = findUSState(location2);
    if (state1 && state2 && state1 == state2) {
      return "same";
    }
    return false;
  }

  // The place with its country, for categories that keep it ("Amsterdam, Noord-Holland, Nederland").
  const fullLocation = String(location || "");
  let searchLocation = options.searchLocationOverride || removeCountryName(location);

  let australianLocations;
  if (!window.australianLocations) {
    australianLocations = await import("./australian_locations.json");
    window.australianLocations = australianLocations.default;
  } else {
    australianLocations = window.australianLocations;
  }

  // With modernAustralianName the event date is ignored, so a colonial name
  // ("Colony of New South Wales") resolves to the modern one ("New South Wales, Australia").
  const resolvedAustralianLocation = resolveAustralianCategoryLocation(
    searchLocation,
    options.modernAustralianName ? "" : type,
    australianLocations
  );
  const usedColonialName =
    !options.modernAustralianName &&
    resolvedAustralianLocation.location !==
      resolveAustralianCategoryLocation(searchLocation, "", australianLocations).location;
  searchLocation = resolvedAustralianLocation.location;
  if (
    sideEffects &&
    resolvedAustralianLocation.note &&
    !window.autoBioNotes?.includes(resolvedAustralianLocation.note)
  ) {
    if (!Array.isArray(window.autoBioNotes)) {
      window.autoBioNotes = [];
    }
    window.autoBioNotes.push(resolvedAustralianLocation.note);
  }

  let searchLocationsSet = new Set(generateCombinations(searchLocation));
  const jurisdictionFallbacks = generateJurisdictionFallbacks(searchLocation);
  jurisdictionFallbacks.forEach((fallbackLocation) => {
    generateCombinations(fallbackLocation).forEach((combination) => searchLocationsSet.add(combination));
  });
  const searchLocationsArray = addCountyForIreland(Array.from(searchLocationsSet));
  if (cemeteryVariants.length > 0) {
    searchLocationsArray.push(...cemeteryVariants);
  }
  const apiPromises = searchLocationsArray.map((searchLocation) => searchCategories(categoryType, searchLocation));

  const apiResponses = await Promise.allSettled(apiPromises);

  const thisState = findUSState(location);
  if (sideEffects && thisState && appalachiaStates.includes(thisState)) {
    appalachiaCategory(location, thisState);
  }

  let eventDate = null;
  if (type === "Birth") {
    eventDate = $("#mBirthDate").val() || window.profilePerson?.BirthDate;
  } else if (["Death", "Cemetery", "Burial"].includes(type)) {
    eventDate = $("#mDeathDate").val() || window.profilePerson?.DeathDate;
  } else if (type === "Marriage") {
    eventDate = marriageDate;
  }
  const eventYear = getYearFromDateString(eventDate);

  let foundCategory = null;
  let foundCategoryHasEnded = false;
  // A category that matches only once "Parish", "Province" or a bracketed note is ignored
  // ("Edinburgh Parish, Midlothian", "Kensington, Middlesex (London)"); used if nothing matches exactly.
  let looseCategory = null;
  let searchWasCapped = false;

  // With no event date there is no way to tell whether a category for a past era
  // ("Launceston, Van Diemen's Land", to 1855) applies, so one that is still current wins.
  const currentYear = new Date().getFullYear();
  const hasEnded = (aCat) => {
    const end = getYearFromDateString(aCat?.endDate);
    return !eventYear && !!end && end < currentYear;
  };
  const chooseCategory = (aCat) => {
    if (foundCategory && !foundCategoryHasEnded && hasEnded(aCat)) {
      return;
    }
    foundCategory = aCat.category;
    foundCategoryHasEnded = hasEnded(aCat);
  };

  const fullParts = fullLocation
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
  const withCountry = new Set();
  if (fullParts.length > 1 && fullParts.join(", ") !== searchLocation) {
    withCountry.add(fullParts.join(", "));
    withCountry.add(`${fullParts[0]}, ${fullParts[fullParts.length - 1]}`);
  }

  for (const location of searchLocationsArray) {
    for (const api of apiResponses) {
      if (api.status === "fulfilled") {
        const response = api.value.response;

        /* Narrow a local list instead of assigning back onto the fetched response.
        In Firefox the response belongs to the page compartment, so storing our own array
        on it throws "Not allowed to define cross-origin object as property ... XrayWrapper".
        It also leaked: these filters depend on `location`, but the responses are re-read for
        every location in the outer loop, so a mutation here narrowed later locations too. */
        let categories = Array.isArray(response?.categories) ? response.categories : [];
        // WT+ returns at most 100 categories, sorted by name, so the place's own category can be cut off.
        if (categories.length >= 100) {
          searchWasCapped = true;
        }

        // Skip categories with a timeframe (e.g. "Swartland District, Dutch Cape Colony", 1703-1806)
        // that doesn't include the profile's event year.
        if (eventYear && categories.length > 0) {
          categories = categories.filter((aCat) => isWithinCategoryTimeframe(aCat, eventYear));
        }

        // If location includes United States, find the state.

        if (location.match(/United States|USA|U\.S\.A\.|U\.S\./i)) {
          const thisState = findUSState(location);
          if (thisState && categories.length > 0) {
            categories = categories.filter((category) => {
              const categoryState = findUSState(category.category);
              if (!categoryState) return true; // Keep categories not tied to a specific state
              return categoryState === thisState; // Keep only if state matches
            });
          }
        }

        // Drop unusable categories (clubs, churches, things inside the place) before choosing,
        // so they can neither be picked nor overwrite a good category picked from another response.
        categories = categories.filter((aCat) =>
          isUsableLocationCategory(aCat?.category, categoryType === "cemetery" ? [] : searchLocationsArray)
        );

        if (categories.length === 1) {
          const category = categories[0];
          // WT+ matches words anywhere in a category, so a lone result can be unrelated
          // ("Ballarat, Australia" finds only "Eureka Stockade").
          const namedAfterPlace = categoryType === "cemetery" || isNamedAfterPlace(category.category, searchLocationsArray);
          if (!category.topLevel && namedAfterPlace) {
            chooseCategory(category);
          }
        } else if (categories.length > 1) {
          const locationSplit = location.split(", ");
          let thisState = findUSState(location);
          categories.forEach(function (aCat) {
            if (["Birth", "Death", "Marriage"].includes(type)) {
              if (!isFirstWordInText(type, aCat?.category)) {
                return;
              }
            }
            if (type == "Death" || type == "Burial" || type == "Cemetery") {
              console.log("Checking category:", aCat.category, "for location:", location);
            }
            if (!aCat.topLevel) {
              let category = aCat.category;
              if (type !== "Cemetery" || sameState(window.profilePerson.DeathLocation, aCat.location)) {
                const parts = locationSplit.map((part) => part.trim()).filter(Boolean);
                const part0 = parts[0];
                const part1 = parts[1];
                const penultimate = parts[parts.length - 2];
                const last = parts[parts.length - 1];

                const basePatterns = new Set();

                // Adjacent pairs (e.g. Town, District and District, County)
                for (let i = 0; i < parts.length - 1; i++) {
                  basePatterns.add(`${parts[i]}, ${parts[i + 1]}`);
                }

                // Common direct fallbacks used by categories.
                if (part0 && penultimate) {
                  basePatterns.add(`${part0}, ${penultimate}`);
                }
                if (part0 && last) {
                  basePatterns.add(`${part0}, ${last}`);
                }
                if (penultimate && last) {
                  basePatterns.add(`${penultimate}, ${last}`);
                }

                const suffixes = Array.from(new Set([thisState, penultimate, last].filter(Boolean)));
                const combinations = new Set();

                basePatterns.forEach((pattern) => {
                  combinations.add(pattern);
                  combinations.add(`${pattern} County`);
                  suffixes.forEach((suffix) => {
                    combinations.add(`${pattern}, ${suffix}`);
                    combinations.add(`${pattern} County, ${suffix}`);
                  });
                });

                // Cases like "Houston, Georgia" -> "Houston County, Georgia"
                if (part0 && part1) {
                  combinations.add(`${part0} County, ${part1}`);
                }

                withCountry.forEach((name) => combinations.add(name));

                if (combinations.has(category)) {
                  chooseCategory(aCat);
                } else if (!looseCategory || (looseCategory.includes("(") && !category.includes("("))) {
                  // Of two loose matches, the one without a bracketed note is the plainer
                  // ("Kingston, New York" rather than "Kingston (town), New York").
                  const looseName = looseCategoryName(category);
                  if (Array.from(combinations).some((name) => looseCategoryName(name) === looseName)) {
                    looseCategory = category;
                  }
                }
              }
            }
          });
        }
      } else if (api.status === "rejected") {
        console.error(api.reason);
      }
    }
  }

  if (!foundCategory && looseCategory) {
    foundCategory = looseCategory;
  }

  // A search that hit WT+'s 100-category limit may have cut off the place's own category
  // ("Manchester, Lancashire"), so ask WikiTree whether "Town, County" exists.
  if (!foundCategory && searchWasCapped && categoryType === "location") {
    foundCategory = await findExistingTownCategory(searchLocationsArray);
  }

  // Most Australian place categories use the modern state name even for colonial-era events
  // (there is no "Parramatta, Colony of New South Wales"), so try that before giving up.
  if (!foundCategory && usedColonialName) {
    return getLocationCategory(type, location, { ...options, sideEffects: false, modernAustralianName: true });
  }

  // English place categories use the counties from before 1974 ("Bristol, Gloucestershire",
  // not "Bristol, Avon"), so try those for a place given in a newer county.
  if (!foundCategory && !options.searchLocationOverride && categoryType === "location") {
    for (const olderPlace of olderEnglishCountyPlaces(searchLocation)) {
      const olderCategory = await getLocationCategory(type, location, {
        ...options,
        sideEffects: false,
        searchLocationOverride: olderPlace,
      });
      if (olderCategory) {
        return olderCategory;
      }
    }
  }

  if (!foundCategory) {
    console.log("No category found.");
  }

  return foundCategory;
}

/* Counties created in 1974 (and later) that WikiTree's English place categories don't use,
with the older counties their towns are categorised under. */
const OLDER_ENGLISH_COUNTIES = {
  Avon: ["Gloucestershire", "Somerset"],
  Cleveland: ["Yorkshire", "County Durham"],
  Cumbria: ["Cumberland", "Westmorland", "Lancashire"],
  "Greater London": ["Middlesex", "Surrey", "Kent", "Essex"],
  "Greater Manchester": ["Lancashire", "Cheshire", "Yorkshire"],
  "Hereford and Worcester": ["Herefordshire", "Worcestershire"],
  Humberside: ["Yorkshire", "Lincolnshire"],
  Merseyside: ["Lancashire", "Cheshire"],
  "North Yorkshire": ["Yorkshire"],
  "South Yorkshire": ["Yorkshire"],
  "Tyne and Wear": ["Northumberland", "County Durham"],
  "West Midlands": ["Warwickshire", "Staffordshire", "Worcestershire"],
  "West Yorkshire": ["Yorkshire"],
  "East Riding of Yorkshire": ["Yorkshire"],
};

/**
 * The place with a post-1974 English county swapped for each older county it may have been in:
 * "Bristol, Avon" -> ["Bristol, Gloucestershire", "Bristol, Somerset"].
 * @param {string} place the place without its country
 * @returns {string[]}
 */
export function olderEnglishCountyPlaces(place) {
  const parts = String(place || "")
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
  const countyIndex = parts.findIndex((part, index) => index > 0 && OLDER_ENGLISH_COUNTIES[part]);
  if (countyIndex === -1) {
    return [];
  }
  return OLDER_ENGLISH_COUNTIES[parts[countyIndex]].map((county) =>
    [...parts.slice(0, countyIndex), county].join(", ")
  );
}

/* A category name with the parts that vary between WikiTree categories and the places people
type taken out: accents, a bracketed note, "Parish", "Province", "Province of" / "Colony of",
letter case. ("Montréal, Québec" for "Montreal, Quebec"; "Kingston, New York" for
"Kingston, Province of New York".) */
function looseCategoryName(name) {
  return String(name || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .split(",")
    .map((part) =>
      part
        .trim()
        .toLowerCase()
        .replace(/\s*\([^)]*\)$/, "")
        .replace(/\s+(parish|province)$/, "")
        .replace(/^(province|colony) of /, "")
    )
    .filter(Boolean)
    .join(", ");
}

const categoryExistsCache = new Map();

/* Whether a WikiTree category page exists. Asked of the WikiTree site the user is on (so it
works on staging too); false if the check fails. */
function categoryExists(name) {
  if (!categoryExistsCache.has(name)) {
    const host = window.location?.hostname || "";
    const origin = /(^|\.)wikitree\.com$/.test(host) ? window.location.origin : "https://www.wikitree.com";
    const url = `${origin}/wiki/Category:${encodeURIComponent(name.replace(/ /g, "_"))}`;
    const check =
      typeof fetch === "function"
        ? promiseWithTimeout(fetch(url, { method: "HEAD" }), 5000, `category check ${name}`)
            .then((response) => response.ok)
            .catch(() => false)
        : Promise.resolve(false);
    categoryExistsCache.set(name, check);
  }
  return categoryExistsCache.get(name);
}

/* The first "Town, County" form of the searched places that is a WikiTree category, or null. */
async function findExistingTownCategory(searchLocations) {
  const candidates = new Set();
  for (const place of searchLocations) {
    const parts = String(place)
      .split(",")
      .map((part) => part.trim())
      .filter(Boolean);
    if (parts.length >= 2) {
      candidates.add(`${parts[0]}, ${parts[1]}`);
    }
  }
  for (const candidate of candidates) {
    if (isUsableLocationCategory(candidate, searchLocations) && (await categoryExists(candidate))) {
      return candidate;
    }
  }
  return null;
}

/**
 * Whether a WT+ search result can stand as the category for a place.
 * @param {string} category the category name
 * @param {string[]} searchLocations the place strings that were searched; a category named
 *   "<something>, <one of these>" is a thing inside the place (e.g. "Parramatta Rifle Club,
 *   Parramatta, New South Wales"), not the place itself
 */
export function isUsableLocationCategory(category, searchLocations = []) {
  if (!category || /Co\..*County/.test(category)) {
    return false;
  }
  // The word list is for institutions; a place whose own name has one of the words
  // ("Chapel Hill, North Carolina", "Temple, Texas") is still the place, but not
  // "Cape Town, Primary Schools", where the word comes after the place's name.
  if (!locationCategoryFilter(category)) {
    const afterName = category.split(",").slice(1).join(",");
    if (!isNamedAfterPlace(category, searchLocations) || (afterName && !locationCategoryFilter(afterName))) {
      return false;
    }
  }
  const lowerCategory = category.toLowerCase();
  return !searchLocations.some((place) => place && lowerCategory.endsWith(", " + place.toLowerCase()));
}

/**
 * Whether a category's own name (before the first comma) is the place's name, allowing for
 * "County", "Parish", "Town" and similar ("Houston County, Georgia" for "Houston, Georgia",
 * "Hobart Town, Van Diemen's Land" for "Hobart, Van Diemen's Land").
 * @param {string} category the category name
 * @param {string[]} searchLocations the place strings that were searched
 */
export function isNamedAfterPlace(category, searchLocations = []) {
  const simplify = (name) =>
    String(name || "")
      .split(",")[0]
      .trim()
      .toLowerCase()
      .replace(/\s*\((town|city|village|township|borough)\)$/, "")
      .replace(/\s+(county|co\.|parish|township|borough|town)$/, "");
  const categoryName = simplify(category);
  return !!categoryName && searchLocations.some((place) => simplify(place) === categoryName);
}

function locationCategoryFilter(category) {
  if (category.match(/Co\..*County/)) {
    return "";
  }
  // Exclude institutional buildings and organizations - they are not geographic locations
  // These include: lodges, temples, churches, religious buildings, schools, hospitals, etc.
  const institutionalPatterns = [
    /\blodges?\b/i,
    /\btemples?\b/i,
    /\bsynagogues?\b/i,
    /\bmosques?\b/i,
    /\bmonaster(y|ies)\b/i,
    /\bconvents?\b/i,
    /\babbeys?\b/i,
    /\bprior(y|ies)\b/i,
    /\bchapels?\b/i,
    /\bchurch(es)?\b/i,
    /\bschools?\b/i,
    /\buniversit(y|ies)\b/i,
    /\bcolleges?\b/i,
    /\bhospitals?\b/i,
    /\bhotels?\b/i,
    /\binns?\b/i,
    /\bpubs?\b/i,
    /\btaverns?\b/i,
    /\brifles?\b/i,
    /\bclubs?\b/i,
  ];

  for (const pattern of institutionalPatterns) {
    if (category.match(pattern)) {
      return "";
    }
  }

  return category;
}
