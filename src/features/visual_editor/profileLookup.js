/* Looks up whether linked profiles exist. Answers are kept, so each profile is asked for once while the page is open. */
import { WikiTreeAPI } from "../../core/API/WikiTreeAPI";

const APP_ID = "WBE_visual_editor";
const FIELDS = "Id,Name,FirstName,MiddleName,LastNameAtBirth,LastNameCurrent,Suffix,BirthDate,DeathDate,BirthDateDecade,DeathDateDecade,BirthLocation";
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
  return year && year !== "0000" ? year : person[`${name}Decade`] || "";
};

/** "John Henry (Smith) Jones (1850–1910)", from an API person. */
export function describePerson(person) {
  const { LastNameAtBirth: birth, LastNameCurrent: current } = person;
  const last = current && birth && current !== birth ? `(${birth}) ${current}` : birth || current;
  const name = [person.FirstName || person.RealName, person.MiddleName, last, person.Suffix].filter(Boolean).join(" ");
  const [born, died] = [yearOf(person, "BirthDate"), yearOf(person, "DeathDate")];
  return { name: name || person.Name || "", dates: born || died ? `${born || "?"}–${died}` : "", place: person.BirthLocation || "" };
}

/** Searches by name ("John Smith") or by WikiTree ID, with an optional year of birth ("John Smith 1850"). */
export async function searchPeople(text) {
  const words = text.trim().split(/\s+/);
  const year = words.length > 1 && /^1\d{3}$|^20\d\d$/.test(words[words.length - 1]) ? words.pop() : "";
  if (!words.length) return [];
  const params = { LastName: words[words.length - 1] };
  if (words.length > 1) params.FirstName = words.slice(0, -1).join(" ");
  if (year) params.BirthDate = `${year}-00-00`;
  const [, matches] = await WikiTreeAPI.searchPerson(APP_ID, params, FIELDS, { limit: 20, ...(year ? { dateSpread: 2 } : {}) });
  return matches.filter((person) => person.Name);
}
