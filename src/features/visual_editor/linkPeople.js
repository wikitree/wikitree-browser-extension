/*
 * The people a link is likely to be for, before WikiTree is asked: the family on the page, people already linked in the
 * text, and the ones other features have saved. Also what the page says about when and where to look for anyone else.
 */
import { profileIdOf } from "./checks";
import { describePerson, knownProfiles } from "./profileLookup";

/* ---------- Names ---------- */

export const fold = (text) =>
  String(text || "")
    .normalize("NFD")
    .replace(/[\p{M}'’‘ʼ´`]/gu, "")
    .toLowerCase();
const split = (text) =>
  fold(text)
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
// MacLean and McLean are often the same family
const plain = (word) => word.replace(/^mac(?=.)/, "mc");
const surnameOf = (id) =>
  String(id || "")
    .replace(/-\d+$/, "")
    .replace(/_/g, " ");

const YEAR = /^(?:1\d{3}|20\d\d)$/;
// Words that start a last name: van Beethoven, de la Cruz, St. Clair
const PARTICLES = /^(?:van|von|der|den|de|del|della|di|da|dos|du|la|le|ter|ten|st\.?|mac|mc|o)$/i;
const SUFFIXES = /^(?:jr|sr|junior|senior|i{2,3}|iv|esq)\.?$/i;

/**
 * What was typed: {id: {name, number}} for an ID or the start of one ("Brown-", "Brown-11"), or {words, first, last, year}.
 * surnames are the profile person's, which may have more than one word.
 */
export function readQuery(text, surnames = []) {
  const typed = text.trim();
  const [, name, number] = typed.match(/^(.*[^\s-])-(\d*)$/s) || [];
  if (name && !YEAR.test(number)) return { id: { name, number } };
  if (name) return { id: { name, number }, mayBeYear: true };
  // "Brown, Andrew"
  const [, after, before] = typed.match(/^([^,\d]+),\s*([^,\d]+)$/) || [];
  const all = (after ? `${before} ${after}` : typed).split(/[\s(),–]+/).filter(Boolean);
  const year = all.find((word) => YEAR.test(word)) || "";
  const words = all.filter((word) => /\p{L}/u.test(word) && !SUFFIXES.test(word));
  let from = words.length - 1;
  for (const surname of surnames) {
    const { length } = split(surname);
    if (
      length > 1 &&
      length < words.length &&
      split(words.slice(-length).join(" ")).join(" ") === split(surname).join(" ")
    ) {
      from = Math.min(from, words.length - length);
    }
  }
  while (from > 1 && PARTICLES.test(words[from - 1])) from--;
  return {
    words,
    first: words.slice(0, Math.max(from, 0)).join(" "),
    last: words.slice(Math.max(from, 0)).join(" "),
    year,
  };
}

/* ---------- What the text says ---------- */

const GENERATIONS = {
  parent: [-50, -15],
  child: [15, 50],
  spouse: [-25, 25],
  sibling: [-25, 25],
  grandparent: [-95, -35],
  grandchild: [35, 95],
  uncle: [-50, 15],
  nephew: [-15, 50],
};
const ANYONE = [-40, 40];

// "son of" comes before a parent, and "father of" before a child
const OPPOSITE = {
  parent: "child",
  child: "parent",
  grandparent: "grandchild",
  grandchild: "grandparent",
  uncle: "nephew",
  nephew: "uncle",
};
const RELATIONS = [
  ["grandparent", "", "grandparents?"],
  ["grandparent", "Male", "grandfathers?"],
  ["grandparent", "Female", "grandmothers?"],
  ["grandchild", "", "grandchild(?:ren)?"],
  ["grandchild", "Male", "grandsons?"],
  ["grandchild", "Female", "granddaughters?"],
  ["parent", "", "parents?"],
  ["parent", "Male", "(?:step-?)?father|dad"],
  ["parent", "Female", "(?:step-?)?mother|mum|mom"],
  ["child", "", "child(?:ren)?"],
  ["child", "Male", "(?:step-?)?sons?"],
  ["child", "Female", "(?:step-?)?daughters?"],
  ["spouse", "", "spouses?|married|marr?\\.|marriage|wed|wedding|partner"],
  ["spouse", "Male", "husbands?|widower"],
  ["spouse", "Female", "(?:wife|wives)|widow"],
  ["sibling", "", "siblings?"],
  ["sibling", "Male", "(?:half-?|step-?)?brothers?"],
  ["sibling", "Female", "(?:half-?|step-?)?sisters?"],
  ["uncle", "Male", "uncles?"],
  ["uncle", "Female", "aunts?"],
  ["nephew", "Male", "nephews?"],
  ["nephew", "Female", "nieces?"],
].map(([relation, gender, words]) => ({
  relation,
  gender,
  pattern: new RegExp(`(^|[^\\p{L}-])(?:${words})(?![\\p{L}-])(\\s+of(?!\\p{L}))?`, "giu"),
}));

/** Who the words before a link say it's for: {relation, gender}, from the last one in the sentence. Null when they don't. */
export function readHint(before) {
  const text = String(before || "").slice(-200);
  // (not the full stop in "Mr. Brown" or "J. Brown")
  const ends = [...text.matchAll(/(?:\p{Ll}{3,}|\d)[.!?]\s+/gu)];
  const last = ends[ends.length - 1];
  const sentence = last ? text.slice(last.index + last[0].length) : text;
  let found = null;
  for (const { relation, gender, pattern } of RELATIONS) {
    for (const match of sentence.matchAll(pattern)) {
      // (after the character in front; there is no lookbehind in Safari before 16.4)
      const index = match.index + match[1].length;
      if (found && index < found.index) continue;
      const turned = match[2] && OPPOSITE[relation];
      found = { index, relation: turned || relation, gender: turned ? "" : gender };
    }
  }
  return found && { relation: found.relation, gender: found.gender };
}

/* ---------- Places ---------- */

const UNIONS =
  /^(?:(?:the )?united states(?: of america)?|u\.?\s?s\.?(?:\s?a\.?)?|(?:the )?united kingdom.*|u\.?k\.?|great britain|british .*)$/i;
const COUNTRIES =
  /^(?:england|scotland|wales|(?:northern )?ireland|canada|australia|new zealand|south africa|germany|france|netherlands|sweden|norway|denmark)$/i;
const STATES = new Set(
  (
    "alabama alaska arizona arkansas california colorado connecticut delaware florida georgia hawaii idaho illinois indiana iowa " +
    "kansas kentucky louisiana maine maryland massachusetts michigan minnesota mississippi missouri montana nebraska nevada ohio " +
    "oklahoma oregon pennsylvania tennessee texas utah vermont virginia washington wisconsin wyoming"
  )
    .split(" ")
    .concat(
      "new hampshire",
      "new jersey",
      "new mexico",
      "new york",
      "north carolina",
      "north dakota",
      "rhode island",
      "south carolina",
      "south dakota",
      "west virginia"
    )
);
const partsOf = (place) =>
  String(place || "")
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);

/** {region, country} to search in: the state, county or province, and the country where that isn't far too wide. */
export function readPlace(place) {
  const parts = partsOf(place);
  const inner = parts.filter((part) => !UNIONS.test(part));
  const last = inner[inner.length - 1];
  if (!last) return { region: "", country: parts.pop() || "" };
  if (STATES.has(last.toLowerCase())) return { region: last, country: "" };
  if (COUNTRIES.test(last) || inner.length > 2) return { region: inner[inner.length - 2] || "", country: last };
  return { region: last, country: "" };
}

const unique = (list) => [...new Map(list.filter(Boolean).map((item) => [fold(item), item])).values()];

/* ---------- The page ---------- */

const yearIn = (text) => Number(String(text || "").match(/(?:^|\D)(1\d{3}|20\d\d)(?!\d)/)?.[1]) || 0;

const SECTIONS = {
  Parents: { relation: "parent", Male: "Father", Female: "Mother", "": "Parent" },
  Siblings: { relation: "sibling", Male: "Brother", Female: "Sister", "": "Sibling" },
  Spouses: { relation: "spouse", Male: "Husband", Female: "Wife", "": "Spouse" },
  Children: { relation: "child", Male: "Son", Female: "Daughter", "": "Child" },
};

/** The family in the Edit Family section. Private people there have no link, so they aren't included. */
export function readPageFamily(page) {
  const family = new Map();
  for (const [section, labels] of Object.entries(SECTIONS)) {
    for (const box of page.querySelectorAll(`#${section} .tree--person`)) {
      const anchor = [...box.querySelectorAll('a[href*="/wiki/"]')].find(
        (link) => link.textContent.trim() && /\/wiki\/[^/:#?]+-\d+$/.test(link.getAttribute("href"))
      );
      if (!anchor) continue;
      let id = anchor.getAttribute("href").split("/wiki/")[1];
      try {
        id = decodeURIComponent(id);
      } catch {
        // (as it is)
      }
      id = profileIdOf(id);
      if (!id || family.has(id)) continue;
      const style = `${box.getAttribute("style") || ""} ${box.className}`;
      const gender = /#eef\b|#eeeeff|238, 238, 255|person_m\b/i.test(style)
        ? "Male"
        : /#fee\b|#ffeeee|255, 238, 238|person_f\b/i.test(style)
        ? "Female"
        : "";
      family.set(id, {
        id,
        person: { Name: id, LastNameAtBirth: surnameOf(id), shown: anchor.textContent.replace(/\s+/g, " ").trim() },
        relation: labels.relation,
        label: labels[gender],
        gender,
        from: "family",
      });
    }
  }
  return [...family.values()];
}

/** What the page says about its person. A page without those boxes, such as a space page, gives nothing to narrow by. */
export function readPage(page, ownId = "") {
  const value = (id) => {
    const element = page.getElementById(id);
    return (element?.value ?? element?.textContent ?? "").trim();
  };
  const places = [value("mBirthLocation"), value("mDeathLocation")].filter(Boolean);
  return {
    ownId: profileIdOf(ownId),
    surnames: unique([
      surnameOf(ownId),
      value("birthLastName"),
      value("mLastNameCurrent"),
      ...value("mLastNameOther").split(","),
    ]),
    born: yearIn(value("mBirthDate")),
    died: yearIn(value("mDeathDate")),
    places,
    placeParts: new Set(
      places
        .flatMap(partsOf)
        .filter((part) => !UNIONS.test(part))
        .map(fold)
    ),
    family: readPageFamily(page),
  };
}

/** {from, to, regions, countries} to look in, for someone who is hint to the page's person. Years are 0 when not known. */
export function whereToLook(page, hint, year = "") {
  const places = page.places.map(readPlace);
  const look = {
    from: 0,
    to: 0,
    regions: unique(places.map(({ region }) => region)),
    countries: unique(places.map(({ country }) => country)),
  };
  if (year) return { ...look, from: Number(year) - 2, to: Number(year) + 2 };
  const [before, after] = GENERATIONS[hint?.relation] || ANYONE;
  // With only a year of death, they were born anything up to a long life before it
  if (page.born) return { ...look, from: page.born + before, to: page.born + after };
  if (page.died) return { ...look, from: page.died - 80 + before, to: page.died + after };
  return look;
}

/* ---------- Ranking ---------- */

const START = { family: 100, linked: 60, saved: 40 };
const indexed = new WeakMap();

function namesOf(person) {
  if (!indexed.has(person)) {
    const own = split(surnameOf(person.Name));
    const others = [
      "shown",
      "FirstName",
      "RealName",
      "MiddleName",
      "Nicknames",
      "LastNameAtBirth",
      "LastNameCurrent",
      "LastNameOther",
    ];
    const words = [...new Set([...own, ...others.flatMap((name) => split(person[name]))])];
    indexed.set(person, { own: own.join(" "), words: [...words, ...words.map(plain)] });
  }
  return indexed.get(person);
}

/** Points for a person, or null when the name isn't theirs. isSure: every word is a whole name of theirs, at the right time. */
function score(entry, query, { hint, look, page }) {
  const { person } = entry;
  const names = namesOf(person);
  const number = String(person.Name).match(/\d+$/)?.[0] || "";
  let points = START[entry.from] || 0;
  let isSure = true;
  if (query.id) {
    if (names.own !== split(query.id.name).join(" ") || !number.startsWith(query.id.number)) return null;
    if (number === query.id.number) points += 500;
  } else {
    for (const word of query.words.flatMap(split)) {
      const whole = names.words.includes(word) || names.words.includes(plain(word));
      if (!whole && !names.words.some((name) => name.startsWith(word) || name.startsWith(plain(word)))) return null;
      if (whole) points += 10;
      else isSure = false;
    }
    // The name at birth is the one in the ID, which may be about to be typed
    if (query.last && names.own.startsWith(fold(query.last))) points += 15;
  }
  if (hint && entry.relation) points += entry.relation === hint.relation ? 50 : 0;
  const gender = entry.gender || person.Gender;
  if (hint?.gender && gender) points += gender === hint.gender ? 10 : -30;
  const born = yearIn(person.BirthDate) || yearIn(person.BirthDateDecade);
  if (look.from && born) {
    const isThen = born >= look.from && born <= look.to;
    points += isThen ? 20 : -40;
    isSure = isSure && isThen;
  } else if (look.from && entry.from !== "family") isSure = false;
  for (const part of partsOf(person.BirthLocation)) if (page.placeParts.has(fold(part))) points += 5;
  return { entry, points, isSure: isSure || entry.from === "family" };
}

/**
 * The people of entries who match, best first: {people: [entry], isSure}. With nothing typed, it's the family and anyone
 * linked. isSure: one of them is probably who's wanted, so that WikiTree needn't be searched without being asked.
 */
export function findLocal(entries, query, about) {
  const isEmpty = !query.id && !query.words.length;
  const best = new Map();
  for (const entry of entries) {
    if (isEmpty && entry.from === "saved") continue;
    if (entry.person.Name === about.page.ownId) continue;
    const scored = score(entry, query, about);
    if (!scored) continue;
    const old = best.get(entry.person.Name);
    if (!old || scored.points > old.points) best.set(entry.person.Name, scored);
  }
  const sorted = [...best.values()].sort((a, b) => b.points - a.points);
  return { people: sorted.map(({ entry }) => entry), isSure: !isEmpty && sorted.some(({ isSure }) => isSure) };
}

/** The family with what's been looked up about them, then everyone else known, then the saved ones. */
export function everyoneKnown(page, saved) {
  const family = page.family.map((entry) => {
    const person = knownProfiles.get(entry.id)?.person;
    return person?.Name ? { ...entry, person } : entry;
  });
  const linked = [...knownProfiles.values()]
    .filter(({ person }) => person?.Name)
    .map(({ person }) => ({ person, from: "linked" }));
  return [...family, ...linked, ...saved];
}

/** " (1850–1910)" to go after a name, or "". */
export function datesAfterName(person) {
  const { dates } = describePerson(person);
  if (!dates) return "";
  const [born, died] = dates.split("–");
  if (!died) return ` (born ${born})`;
  return born === "?" ? ` (died ${died})` : ` (${dates})`;
}
