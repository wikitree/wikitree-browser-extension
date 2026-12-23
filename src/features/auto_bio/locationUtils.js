/**
 * Location helpers for auto_bio.
 * These functions keep state-dependent logic separate from the main generator.
 */

export const appalachiaStates = [
  "Alabama",
  "Georgia",
  "Kentucky",
  "Maryland",
  "Mississippi",
  "New York",
  "North Carolina",
  "Ohio",
  "Pennsylvania",
  "South Carolina",
  "Tennessee",
  "Virginia",
  "West Virginia",
];

export const irishCounties = [
  "Antrim",
  "Armagh",
  "Carlow",
  "Cavan",
  "Clare",
  "Cork",
  "Londonderry",
  "Donegal",
  "Down",
  "Dublin",
  "Fermanagh",
  "Galway",
  "Kerry",
  "Kildare",
  "Kilkenny",
  "Laois",
  "Leitrim",
  "Limerick",
  "Longford",
  "Louth",
  "Mayo",
  "Meath",
  "Monaghan",
  "Offaly",
  "Roscommon",
  "Sligo",
  "Tipperary",
  "Tyrone",
  "Waterford",
  "Westmeath",
  "Wexford",
  "Wicklow",
];

/**
 * A citation names the person before the place ("... : 23 May 2019), William Wood, Lichfield
 * St Mary, Staffordshire, England"), and a place pulled out of one can start with that name.
 * Drop the leading part only when it really is this person: their first name followed by one
 * of their surnames. A place that merely shares a word with the name is left alone.
 *
 * @param {string} place
 * @param {{firstNames?: string[], lastNames?: string[]}} person
 * @returns {string} the place without the name in front of it
 */
export function stripPersonNameFromPlace(place = "", person = {}) {
  if (!place || !place.includes(",")) {
    return place;
  }

  const firstNames = (person.firstNames || []).filter(Boolean).map((name) => name.trim().toLowerCase());
  const lastNames = (person.lastNames || []).filter(Boolean).map((name) => name.trim().toLowerCase());
  if (firstNames.length === 0 || lastNames.length === 0) {
    return place;
  }

  const parts = place.split(",");
  const firstPart = parts[0].trim().toLowerCase();
  const words = firstPart.split(/\s+/);
  if (words.length < 2 || words.length > 4) {
    return place;
  }

  const startsWithTheirName = firstNames.includes(words[0]);
  const endsWithTheirSurname = lastNames.includes(words[words.length - 1]);
  if (startsWithTheirName && endsWithTheirSurname) {
    return parts.slice(1).join(",").trim();
  }

  return place;
}

export function isSameDateOrAfter(dateStr1, dateStr2) {
  const date1 = new Date(dateStr1);
  const date2 = new Date(dateStr2);
  return date1 >= date2;
}

const UNITED_STATES = "United States";

// Ways of writing the country that people have used on WikiTree:
// https://plus.wikitree.com/function/WTShowTable/Table.htm?table=Countries&filter=United%20States
const unitedStatesVariants = [
  "US",
  "USA",
  "United States of America",
  "United States",
  "U.S.A.",
  "U.S.",
  "U S A",
  "U S",
  "Vereinigte Staaten",
  "Vereinigte Staaten von Amerika",
  "États-Unis",
  "États-Unis d'Amérique",
  "Verenigde Staten",
  "Verenigde Staten van Amerika",
];

// Not a state, so it isn't in us_states.json.
const districtOfColumbia = {
  name: "District of Columbia",
  abbreviation: "DC",
  admissionDate: "1790-07-16",
  becameUS: "1790-07-16",
};

const olderAbbreviations = {
  ALA: "AL",
  ARIZ: "AZ",
  ARK: "AR",
  CALIF: "CA",
  COLO: "CO",
  CONN: "CT",
  FLA: "FL",
  ILL: "IL",
  IND: "IN",
  KANS: "KS",
  MASS: "MA",
  MICH: "MI",
  MINN: "MN",
  MISS: "MS",
  MONT: "MT",
  NEBR: "NE",
  OKLA: "OK",
  OREG: "OR",
  PENN: "PA",
  PENNA: "PA",
  TENN: "TN",
  TEX: "TX",
  WASH: "WA",
  WISC: "WI",
};

function findStateByName(name, date, USstatesObjArray) {
  if (!name) {
    return undefined;
  }
  const byCode = (code) => USstatesObjArray.find((state) => state.abbreviation == code);
  const exactMatch = USstatesObjArray.find((state) => state.abbreviation == name || state.name == name);
  if (exactMatch) {
    return exactMatch;
  }
  if (/^(VA|Virginia),? \(?now (WV|West Virginia)\)?$/.test(name)) {
    return byCode("WV");
  }
  if (["New York State", "Washington State"].includes(name)) {
    return byCode(name == "New York State" ? "NY" : "WA");
  }
  const letters = name.replace(/[.\s]/g, "");
  if ((letters == "DC" || name == districtOfColumbia.name) && isSameDateOrAfter(date, districtOfColumbia.becameUS)) {
    return districtOfColumbia;
  }
  // "N.Y." and "N Y", but "W.A." is more likely to be Western Australia.
  return (letters != "WA" && byCode(letters)) || byCode(olderAbbreviations[letters.toUpperCase()]);
}

// Some former_names in us_states.json belong to other countries (or to nobody) and run past the day the state
// became part of the United States, because only part of the state had changed hands by then.
const notInUnitedStates =
  /Spain|Spanish|España|Mexic|México|Primera República|française|Republic of Texas|Sabine|Columbia D|Indian Reserve/;

// Most names were used once, but some have a list of date ranges: the Dakotas were unorganized territory twice.
function getFormerNamesOnDate(date, state) {
  const isDuring = ({ start, end }) => isSameDateOrAfter(date, start) && (!end || !isSameDateOrAfter(date, end));
  return Object.entries(state.former_names || {})
    .filter(([, dates]) => [dates].flat().some(isDuring))
    .map(([name]) => name.trim());
}

/**
 * Write a place in a US state as it was on the date of the event: "Honolulu, Hawaii" is "Honolulu, Hawaii Territory,
 * United States" in 1900 and "Honolulu, Republic of Hawai'i" in 1895.
 *
 * state.becameUS is the day the place became part of the United States; state.admissionDate is the day it became a state.
 *
 * @param {{Date: string, Event: string}} event
 * @param {string[]} placeBits the parts of the location before the state
 * @param {object} state an entry in us_states.json
 * @param {string} stateName the state as it should be written (its name, or the abbreviation the user keeps)
 * @param {string} country what to call the United States
 * @param {boolean} useFormerNames whether the state may be given the name it had at the time
 * @param {string[]} autoBioNotes
 * @returns {string}
 */
function getLocationOnDate(event, placeBits, state, stateName, country, useFormerNames, autoBioNotes) {
  const isState = isSameDateOrAfter(event.Date, state.admissionDate);
  const inUS = isState || isSameDateOrAfter(event.Date, state.becameUS);
  // The original states went by the names they have now from the Declaration of Independence, except for Rhode Island,
  // which was "Rhode Island and Providence Plantations" until it joined the Union.
  const hasModernName = isState || (inUS && state.postRevolutionName && state.name != "Rhode Island");
  let nameThen = stateName;

  if (useFormerNames && !hasModernName) {
    const formerNames = getFormerNamesOnDate(event.Date, state);
    if (formerNames.length == 1 && !(inUS && notInUnitedStates.test(formerNames[0]))) {
      nameThen = formerNames[0];
    } else if (formerNames.length > 0) {
      const possibleNames = formerNames.map((name) =>
        inUS && !notInUnitedStates.test(name) ? addCountry(name, country) : name
      );
      autoBioNotes?.push("Possible correct locations for " + event.Event + " are: " + possibleNames.join("; "));
    }
  }

  const location = placeBits.join(", ") + ", " + nameThen;
  return inUS ? addCountry(location, country) : location;
}

/**
 * Whether a name the user typed is an old name for part of the United States ("Hawaii Territory", "Territory of
 * Hawaii", "District of Alaska", "Commonwealth of Virginia") and at least one of the states it covered was part of the
 * United States on that date.
 */
function isOldUSNameOnDate(typedName, date, USstatesObjArray) {
  const name = typedName == "Orleans Territory" ? "Territory of Orleans" : typedName;
  const commonwealth = name.match(/^Commonwealth of (.+)$/)?.[1];
  if (commonwealth) {
    const state = USstatesObjArray.find((aState) => aState.name == commonwealth);
    return Boolean(state) && isSameDateOrAfter(date, state.becameUS);
  }
  if (!/Territory|^Louisiana Purchase$|^District of Louisiana$|^(District|Department) of Alaska$|^Rhode Island and Providence Plantations$/.test(name)) {
    return false;
  }
  return USstatesObjArray.some((state) => {
    const names = [state.former_name || "", ...Object.keys(state.former_names || {})];
    return (
      names.some((formerName) => formerName.trim().replace(/, United States$/, "") == name) &&
      isSameDateOrAfter(date, state.becameUS)
    );
  });
}

function addCountry(location, country) {
  // One of Michigan's former names is "Northwest Territory, United States".
  return location.replace(/, United States$/, "") + ", " + country;
}

export function fixUSLocation(event, USstatesObjArray, autoBioOptions, autoBioNotes = []) {
  if (!event.Location) {
    console.log("No location found in event.");
    return;
  }

  if (!Array.isArray(USstatesObjArray)) {
    return event;
  }

  let locationBits = event.Location.split(",");
  locationBits = locationBits.map((str) => str.trim());
  const lastLocationBit = locationBits[locationBits.length - 1];
  if (
    locationBits.length == 1 &&
    unitedStatesVariants.includes(lastLocationBit)
  ) {
    if (autoBioOptions?.changeUS) {
      event.Location = "United States";
    }
  } else if (locationBits.length == 1 && ["UK"].includes(lastLocationBit)) {
    if (autoBioOptions?.checkUK) {
      event.Location = "United Kingdom";
    }
  } else {
    const useFormerNames = Boolean(autoBioOptions?.changeUS);
    const endsWithUS = unitedStatesVariants.includes(lastLocationBit);
    // "Washington D.C.", with no comma
    locationBits = locationBits.flatMap((bit) => (/^Washington D\.? ?C\.?$/.test(bit) ? ["Washington", "DC"] : bit));
    const statePosition = locationBits.length - (endsWithUS ? 2 : 1);
    const stateBit = locationBits[statePosition];
    const state = findStateByName(stateBit, event.Date, USstatesObjArray);
    if (state) {
      event.Location = getLocationOnDate(
        event,
        locationBits.slice(0, statePosition),
        state,
        endsWithUS && !autoBioOptions?.expandStates ? stateBit : state.name,
        endsWithUS && !autoBioOptions?.changeUS ? lastLocationBit : UNITED_STATES,
        useFormerNames,
        autoBioNotes
      );
    } else {
      const country = endsWithUS && !autoBioOptions?.changeUS ? lastLocationBit : UNITED_STATES;
      const placeBits = locationBits.slice(0, statePosition + 1);
      const inMaineDistrict =
        ["District of Maine", "Maine District"].includes(stateBit) &&
        isSameDateOrAfter(event.Date, "1776-07-04") &&
        !isSameDateOrAfter(event.Date, "1820-03-15");
      if (inMaineDistrict) {
        event.Location = addCountry([...placeBits, "Massachusetts"].join(", "), country);
      } else if (isOldUSNameOnDate(stateBit, event.Date, USstatesObjArray)) {
        event.Location = addCountry(placeBits.join(", "), country);
      }
    }
  }

  if (event.Location.includes("Massachusetts") && isSameDateOrAfter(event.Date, "1776-07-04")) {
    event.Location = event.Location.replace(/(Province of |Colony of )?Massachusetts.*/, "Massachusetts, United States");
  }

  return event;
}

export function findUSState(location, USstatesObjArray) {
  if (!location || !Array.isArray(USstatesObjArray)) return null;

  const parts = location.split(",").map((p) => p.trim().toLowerCase());
  const usCountryNames = new Set(["united states", "united states of america", "usa", "u.s.a.", "u.s.", "us"]);

  for (let i = parts.length - 1; i >= 0 && i >= parts.length - 2; i--) {
    const token = parts[i];
    if (usCountryNames.has(token)) continue;

    const match = USstatesObjArray.find((state) => {
      return state.name.toLowerCase() === token || state.abbreviation.toLowerCase() === token;
    });

    if (match) return match.name;
  }

  return null;
}
