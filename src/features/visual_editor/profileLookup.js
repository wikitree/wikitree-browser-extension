/* Looks up whether linked profiles exist. Answers are kept, so each profile is asked for once while the page is open. */
import { WikiTreeAPI } from "../../core/API/WikiTreeAPI";

const APP_ID = "WBE_visual_editor";
const FIELDS =
  "Id,Name,FirstName,RealName,MiddleName,Nicknames,LastNameAtBirth,LastNameCurrent,LastNameOther,Suffix,Gender,BirthDate,DeathDate,BirthDateDecade,DeathDateDecade,BirthLocation";
const BATCH = 100;

export const knownProfiles = new Map(); // WikiTree ID → {status: "found" | "missing" | "moved", name, person}

/** Asks about the IDs that aren't known yet. Resolves to whether anything new was learned. */
export async function lookUpProfiles(ids) {
  const unknown = ids.filter((id) => !knownProfiles.has(id)).slice(0, BATCH);
  if (!unknown.length) return false;
  const [, results, people] = await WikiTreeAPI.getPeople(APP_ID, unknown, FIELDS);
  let learned = false;
  for (const id of unknown) {
    const result = results?.[id] || results?.[id.replace(/ /g, "_")];
    // No answer about an ID says nothing about the profile
    if (!result) continue;
    const status = String(result.status || "");
    const person = WikiTreeAPI.lookupProfile(id, results, people || {});
    if (/redirect/i.test(status)) knownProfiles.set(id, { status: "moved", name: person?.Name || "", person });
    else if (/invalid/i.test(status) || (!result.Id && status)) knownProfiles.set(id, { status: "missing" });
    else knownProfiles.set(id, { status: "found", name: person?.Name || id, person });
    learned = true;
  }
  return learned;
}

const yearOf = (person, name) => {
  const year = (person[name] || "").slice(0, 4);
  if (year && year !== "0000") return year;
  const decade = person[`${name}Decade`] || "";
  return /\d/.test(decade) ? decade : ""; // (it can be "unknown")
};

/** "John Henry (Smith) Jones (1850–1910)", from an API person. */
export function describePerson(person) {
  const { LastNameAtBirth: birth, LastNameCurrent: current } = person;
  // (someone on the page who hasn't been looked up yet has only the name shown there)
  const last = person.shown ? "" : current && birth && current !== birth ? `(${birth}) ${current}` : birth || current;
  const name = [person.FirstName || person.RealName, person.MiddleName, last, person.Suffix].filter(Boolean).join(" ");
  const [born, died] = [yearOf(person, "BirthDate"), yearOf(person, "DeathDate")];
  return { name: name || person.shown || person.Name || "", dates: born || died ? `${born || "?"}–${died}` : "", place: person.BirthLocation || "" };
}

/* ---------- Searching ---------- */

const PAGE_SIZE = 20;
const WIDEST = 20; // the most years either side of a date that the API takes
const ENOUGH = 3;

/** The dates to ask for to cover a range of years: [{BirthDate, dateSpread}]. Null when it's open-ended or very long. */
export function splitYears(from, to) {
  if (!from && !to) return [{}];
  const length = to - from + 1;
  if (!from || !to || length < 1 || length > 4 * (2 * WIDEST + 1)) return null;
  const count = Math.ceil(length / (2 * WIDEST + 1));
  const spread = Math.min(WIDEST, Math.ceil((length / count - 1) / 2));
  return Array.from({ length: count }, (_, index) => ({
    BirthDate: `${Math.round(from + spread + (count > 1 ? (index * (length - 1 - 2 * spread)) / (count - 1) : 0))}-00-00`,
    dateSpread: spread,
  }));
}

const isThen = (person, { from, to }) => {
  const born = Number(yearOf(person, "BirthDate").slice(0, 4));
  return !born || ((!from || born >= from) && (!to || born <= to));
};

/**
 * A search of WikiTree that goes on as far as it's asked to. Each step is {from, to, place}, the narrowest first. A step
 * that finds very few goes straight on to the next one.
 * next() resolves to {people, step}; hasMore() says whether there's any point in calling it again.
 */
export function createPeopleSearch({ first, last }, steps) {
  const seen = new Set();
  const waiting = [...steps];
  let current = null;
  const startStep = () => {
    const step = waiting.shift();
    const dates = splitYears(step.from, step.to);
    current = { step, parts: (dates || [{}]).map((date) => ({ date, start: 0, total: Infinity })) };
  };
  const open = () => (current?.parts || []).filter(({ start, total }) => start < total);
  const hasMore = () => open().length > 0 || waiting.length > 0;
  const next = async () => {
    const people = [];
    for (let asked = 0; asked < 4 && people.length < ENOUGH && hasMore(); asked++) {
      if (!open().length) startStep();
      const { step } = current;
      const answers = await Promise.all(
        open().map(async (part) => {
          const { BirthDate, dateSpread } = part.date;
          const params = { FirstName: first, LastName: last, BirthDate, BirthLocation: step.place };
          const options = { limit: PAGE_SIZE, start: part.start, ...(BirthDate ? { dateSpread } : {}) };
          const [, matches, total] = await WikiTreeAPI.searchPerson(APP_ID, params, FIELDS, options);
          return { part, matches, total };
        })
      );
      for (const { part, matches, total } of answers) {
        part.start += PAGE_SIZE;
        part.total = matches.length ? Number(total) || 0 : 0;
        for (const person of matches) {
          if (!person.Name || seen.has(person.Name) || !isThen(person, step)) continue;
          seen.add(person.Name);
          people.push(person);
        }
      }
    }
    return { people, step: current?.step };
  };
  return { next, hasMore };
}
