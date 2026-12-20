/*
Created By: Ian Beacall (Beacall-6)

The rules behind Suggested Matches Filters: how well a suggestion's dates fit, and whether it is unlikely,
given the new person's birth date and place, unless the user has marked them as uncertain. No DOM here.
Unlikely matches are collapsed, not hidden.
*/

import { countriesConflict, placeCountry } from "./match_places";

const YEAR_MARGIN = 10;
const VAGUE_YEAR_MARGIN = 20;

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

const QUALIFIERS = [
  [/^(?:abt|about|circa|ca|c|est|guess|uncertain)\b\.?\s*/i, "about"],
  [/^(?:bef|before|by)\b\.?\s*/i, "before"],
  [/^(?:aft|after)\b\.?\s*/i, "after"],
];

const STATUS_QUALIFIERS = { guess: "about", before: "before", after: "after" };

/**
 * Reads a date as WikiTree shows it or as a user types it: "abt 1850", "07 Sep 1849", "Sep 1849",
 * "September 7, 1849", "1849-09-07", "1850s". Doesn't use Date, whose reading of these depends on the time zone.
 * `status` is the form's radio button value for the date, if there is one.
 * Returns null if there is no year; month and day are 0 when unknown.
 */
export function parseMatchDate(text, status = "") {
  let rest = String(text || "")
    .replace(/\s+/g, " ")
    .trim();
  let qualifier = STATUS_QUALIFIERS[status] || "";
  for (const [pattern, name] of QUALIFIERS) {
    if (pattern.test(rest)) {
      rest = rest.replace(pattern, "");
      qualifier = name;
      break;
    }
  }

  const iso = rest.match(/^(\d{4})-(\d{1,2})(?:-(\d{1,2}))?$/);
  if (iso) return { year: Number(iso[1]), month: Number(iso[2]), day: Number(iso[3] || 0), qualifier };

  const yearMatch = rest.match(/\b(\d{4})(s?)\b/);
  if (!yearMatch || Number(yearMatch[1]) === 0) return null;
  if (yearMatch[2]) qualifier = "decade";

  const monthMatch = rest.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*/i);
  const month = monthMatch ? MONTHS.indexOf(monthMatch[1].toLowerCase()) + 1 : 0;
  const dayMatch = month ? rest.replace(yearMatch[0], " ").match(/\b(\d{1,2})(?:st|nd|rd|th)?\b/i) : null;
  return { year: Number(yearMatch[1]), month, day: dayMatch ? Number(dayMatch[1]) : 0, qualifier };
}

/** "date" for the same exact day, "year" for the same year, "partial" if either is only "about", "before"..., or "". */
export function compareMatchDates(a, b) {
  if (!a || !b || a.year !== b.year || a.qualifier === "decade" || b.qualifier === "decade") return "";
  if (a.qualifier || b.qualifier) return "partial";
  return a.month && a.day && a.month === b.month && a.day === b.day ? "date" : "year";
}

/** Whether a suggestion's birth date is too far from one the user is sure of. */
export function datesConflict(sure, other) {
  if (!sure || !other || sure.qualifier) return false;
  const difference = sure.year - other.year;
  switch (other.qualifier) {
    case "before":
      return difference > YEAR_MARGIN;
    case "after":
      return difference < -YEAR_MARGIN;
    case "about":
    case "decade":
      return Math.abs(difference) > VAGUE_YEAR_MARGIN;
    default:
      return Math.abs(difference) > YEAR_MARGIN;
  }
}

function editDistance(a, b) {
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(previous[j] + 1, row[j - 1] + 1, previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    previous = row;
  }
  return previous[b.length];
}

const nameWords = (name) =>
  String(name || "")
    .toLowerCase()
    .split(/[\s()]+/)
    .filter(Boolean);

/** For sorting only: 0.5 for the same surname, 0.25 for a close spelling (Aitken/Aitkin), otherwise 0. */
export function surnameScore(surnames, fullName) {
  const candidates = nameWords(fullName).slice(1);
  let best = 0;
  surnames.flatMap(nameWords).forEach((surname) => {
    candidates.forEach((candidate) => {
      const distance = editDistance(surname, candidate);
      if (distance === 0) best = 0.5;
      else if (distance <= (surname.length >= 7 ? 2 : 1) && surname.length >= 4) best = Math.max(best, 0.25);
    });
  });
  return best;
}

/** How the dates compare if the first name and a surname are the same, otherwise null. */
function sameNameDates(person, match) {
  const firstName = nameWords(person.FirstName)[0];
  const words = nameWords(match.fullName);
  const surnames = [person.LastNameAtBirth, person.LastNameCurrent].flatMap(nameWords);
  if (!firstName || words[0] !== firstName || !words.slice(1).some((word) => surnames.includes(word))) return null;
  const compare = (key) => compareMatchDates(parseMatchDate(person[key]), parseMatchDate(match[key]));
  return { birth: compare("BirthDate"), death: compare("DeathDate") };
}

/**
 * Why a suggestion is unlikely to be the new person, as { type: "country" | "noPlace" | "date", text }, or null if
 * it may be. `statuses` has the form's radio button values: { date, place }. The user is taken to be sure of
 * anything not marked as uncertain (or, for a date, as before or after).
 */
export function unlikelyReason(person, match, statuses = {}) {
  const sameName = sameNameDates(person, match);
  // The same name and the same exact day: never unlikely.
  if (sameName?.birth === "date" || sameName?.death === "date") return null;

  const country = statuses.place === "guess" ? null : placeCountry(person.BirthLocation);
  if (country) {
    const matchCountry = placeCountry(match.BirthLocation);
    if (countriesConflict(country, matchCountry)) {
      const label = `${/^United/.test(matchCountry.label) ? "the " : ""}${matchCountry.label}`;
      return { type: "country", text: `born in ${label}` };
    }
  }
  if (datesConflict(parseMatchDate(person.BirthDate, statuses.date), parseMatchDate(match.BirthDate))) {
    return { type: "date", text: `born more than ${YEAR_MARGIN} years apart` };
  }
  // With no birthplace, it needs something else in its favour: the same name and birth year, or a death in the country.
  if (country && !String(match.BirthLocation || "").trim() && !sameName?.birth) {
    const deathCountry = placeCountry(match.DeathLocation);
    if (!deathCountry || countriesConflict(country, deathCountry)) return { type: "noPlace", text: "no birthplace given" };
  }
  return null;
}
