/*
Created By: Ian Beacall (Beacall-6)
*/

/*
Finds private facts in page text.

Some facts are specific enough to look for everywhere: a full name with a private part ("Ian Christopher
Beacall"), a full date ("14 Apr 1969"), the ID of an unlisted profile. Others would hide far too much if hidden
everywhere ("Christopher", "1969", "Birkenhead"), so they are hidden only in that person's context: on their own
pages, or in a row or list item that links to them.

Even full names and dates are shared, though. A living Jeremiah Cahir is often named after an ancestor who is on
public profiles all over the site, and with thousands of private profiles on a watchlist, a good share of all dates
are somebody's private birth or death date. So outside the person's own context, the text around a match (its
"card": the name and dates in a tree box, say) has to fit them:
- a name isn't hidden when the card's years are all someone else's (Jeremiah Cahir 1864-1932, not the one born in
  1955), and
- a date is hidden only when the card has one of their surnames in it.

Text inside a link to a profile belongs to that profile: "Philip Beacall" linking to a public ancestor isn't the
private Philip Beacall, so there only the linked person's own facts count.

Matching: thousands of names and dates make one huge regular expression slow, so each pattern is filed under the
first word it can start with. A text is split into words, and only the patterns filed under each word are tried
there, as sticky regular expressions.
*/

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];
const WORD = /[\p{L}\p{N}]+/gu;
const WORDS_IN_MATCH = /[\p{L}\p{N}]+/gu;
const END = "(?![\\p{L}\\p{N}])";
const SEP = "(?:\\s*[-./,]\\s*|\\s+)";
const EMAIL = /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+/gu;

const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** A phrase as a pattern source: any run of spaces matches any whitespace, and a full stop is optional. */
function phraseSource(phrase) {
  return phrase
    .trim()
    .split(/\s+/)
    .map((part) => escapeRegExp(part).replace(/\\\./g, "\\.?"))
    .join("\\s+");
}

function firstWord(text) {
  const match = text.match(/[\p{L}\p{N}]+/u);
  return match ? match[0].toLowerCase() : "";
}

/**
 * Patterns filed under the word they start with. Each pattern remembers whose it is (owners: profile Ids) and what
 * kind of fact it is ("name", "date" or "id"), so it can be left alone where it is someone else's. A name can also
 * say which of its words are private (privateWords, lowercase): then only those are hidden, so "Alan Christopher
 * Example" shows the "Alan" and "Example" the public can see anyway. Without privateWords, the whole match is hidden.
 */
class AnchorIndex {
  constructor() {
    this.map = new Map();
    this.entries = new Map();
  }

  add(source, anchors, { owner = null, kind = null, privateWords = null } = {}) {
    const words = privateWords ? new Set([...privateWords].map((word) => word.toLowerCase())) : null;
    let entry = this.entries.get(source);
    if (entry) {
      // The same name for two people: hide the words private for either (all of it if either hides all).
      entry.privateWords = entry.privateWords && words ? new Set([...entry.privateWords, ...words]) : null;
    } else {
      entry = { regex: new RegExp(source + END, "iuy"), owners: new Set(), kind, privateWords: words };
      this.entries.set(source, entry);
      for (const anchor of new Set(anchors.map((a) => a.toLowerCase()).filter(Boolean))) {
        if (!this.map.has(anchor)) this.map.set(anchor, []);
        this.map.get(anchor).push(entry);
      }
    }
    if (owner !== null) entry.owners.add(owner);
  }

  addPhrase(phrase, options) {
    const trimmed = phrase.replace(/^[^\p{L}\p{N}]+/u, "");
    if (trimmed) this.add(phraseSource(trimmed), [firstWord(trimmed)], options);
  }

  get size() {
    return this.entries.size;
  }
}

const dayAnchors = (d) => {
  const days = [`${d}`, `0${d}`];
  return days.flatMap((day) => [day, `${day}st`, `${day}nd`, `${day}rd`, `${day}th`]);
};

function monthSource(m) {
  const full = MONTHS[m - 1];
  const extra = m === 9 ? "|Sept\\.?" : "";
  return `(?:${full}|${full.slice(0, 3)}\\.?${extra})`;
}

function monthAnchors(m) {
  const full = MONTHS[m - 1];
  return [full, full.slice(0, 3), ...(m === 9 ? ["Sept"] : [])];
}

/** The ways a full date or a month and year gets written. */
export function addDatePatterns(index, { y, m, d }, { owner = null } = {}) {
  if (!y || !m) return;
  const month = monthSource(m);
  const options = { owner, kind: "date" };
  if (d) {
    const day = `0?${d}(?:st|nd|rd|th)?`;
    index.add(`${day}${SEP}(?:of\\s+)?${month}${SEP}${y}`, dayAnchors(d), options); // 14 Apr 1969, 14th of April, 1969
    index.add(`${month}${SEP}${day}${SEP}${y}`, monthAnchors(m), options); // April 14, 1969
    index.add(`${y}${SEP}0?${m}${SEP}0?${d}`, [`${y}`], options); // 1969-04-14
    index.add(`0?${d}${SEP}0?${m}${SEP}${y}`, [`${d}`, `0${d}`], options); // 14/04/1969
    index.add(`0?${m}${SEP}0?${d}${SEP}${y}`, [`${m}`, `0${m}`], options); // 04/14/1969
  } else {
    index.add(`${month}${SEP}${y}`, monthAnchors(m), options); // Apr 1969
  }
}

/** "Example-7" or "Van der Byl-59" as it appears in text, with spaces or underscores. */
function profileIdSource(name) {
  return name
    .split(/[\s_]+/)
    .map(escapeRegExp)
    .join("[\\s_]+");
}

/** Lowercase, with spaces for underscores, for looking a WikiTree ID up. */
export const normaliseProfileId = (name) => decodeSafely(name).replace(/_/g, " ").trim().toLowerCase();

function decodeSafely(text) {
  try {
    return decodeURIComponent(text);
  } catch (error) {
    return text;
  }
}

/**
 * Turns the private facts into the indexes the page code uses.
 * @param {Object[]} facts From privateFactsFromPeople()
 * @param {Object} [options]
 * @param {boolean} [options.emails] Also hide email addresses
 */
export function compileFacts(facts, { emails = true } = {}) {
  const global = new AnchorIndex();
  const context = new Map();
  const byId = new Map();
  const idByName = new Map();

  for (const fact of facts || []) {
    byId.set(fact.id, fact);
    if (fact.name) idByName.set(normaliseProfileId(fact.name), fact.id);

    // privateWords is missing from lists built by older versions: then whole names are hidden.
    const privateWords = fact.hidden ? null : fact.privateWords || null;
    fact.phrases.forEach((phrase) => global.addPhrase(phrase, { owner: fact.id, kind: "name", privateWords }));
    fact.dates.forEach((date) => addDatePatterns(global, date, { owner: fact.id }));
    if (fact.hidden && fact.name) {
      global.add(profileIdSource(fact.name), [firstWord(fact.name)], { owner: fact.id, kind: "id" });
    }

    const own = new AnchorIndex();
    fact.tokens.forEach((token) => own.addPhrase(token, { kind: "name" }));
    fact.dates.forEach((date) => own.add(`${date.y}`, [`${date.y}`], { kind: "year" }));
    for (const place of fact.places) {
      own.addPhrase(place);
      const first = place.split(",")[0].trim();
      if (first.length > 2 && first !== place) own.addPhrase(first);
    }
    if (own.size) context.set(fact.id, own);
  }

  return { global, context, byId, idByName, emails };
}

// Its own expression: WORD's lastIndex is in use while a card is read.
const CARD_WORD = /[\p{L}\p{N}]+/gu;
// A year is a whole word ("1864", not the "1864" in "A1864"); taken from the words, as Safari before 16.4 can't
// parse a lookbehind.
const YEAR_WORD = /^(1\d{3}|20\d{2})$/;

/** The words and years of a card (see the file comment), worked out only when a match needs them. */
function cardReader(card, text) {
  let read = null;
  return () => {
    if (!read) {
      const value = (typeof card === "function" ? card() : card) ?? text;
      const all = value.toLowerCase().match(CARD_WORD) || [];
      const words = new Set(all.filter((w) => w.length > 1));
      const years = new Set(all.filter((w) => YEAR_WORD.test(w)).map(Number));
      read = { words, years };
    }
    return read;
  };
}

/** A name match is someone else's when the card has years and none of them is (within a year) one of theirs. */
function isNamesake(fact, card) {
  const { years } = card();
  if (!years.size || !fact?.years?.length) return false;
  return ![...years].some((year) => fact.years.some((own) => Math.abs(own - year) <= 1));
}

/** A date match is theirs only when the card names them: all the words of one of their surnames are in it. */
function cardNames(fact, card) {
  // Lists from older versions don't have surnames: hide the date, as before.
  if (!fact?.lastNames?.length) return true;
  const { words } = card();
  return fact.lastNames.some((surname) => surname.every((word) => words.has(word)));
}

const MONTH_NAME = `(?:${MONTHS.map((m) => `${m}|${m.slice(0, 3)}`).join("|")}|Sept)\\.?`;
const ORDINAL_DAY = "\\d{1,2}(?:st|nd|rd|th)?";
// The day and month written before a year: "Jul 4, ", "4 July ", "4th of July, ", "04/07/".
const DAY_MONTH_BEFORE = new RegExp(
  `(?:^|[^\\p{L}\\p{N}])(?:${MONTH_NAME}\\s*${ORDINAL_DAY},?\\s*|${ORDINAL_DAY}\\s+(?:of\\s+)?${MONTH_NAME},?\\s*|\\d{1,2}[-./]\\d{1,2}[-./])$`,
  "iu"
);
// The month and day written after a year: "-07-04".
const MONTH_DAY_AFTER = /^[-./]\d{1,2}[-./]\d{1,2}(?!\d)/;
// What follows a surname in a WikiTree ID: "-8356" in "Adkins-8356", "-Smith-12" in "Adkins-Smith-12".
const REST_OF_ID = /^(?:[-_'][\p{L}]+)*-\d+(?![\p{L}\p{N}])/u;

/**
 * Whether a match of a fact looked for only in its person's context (see the file comment) is to be hidden here.
 * Not a year that is part of a full date: their own full dates are looked for everywhere, so a full date that
 * isn't one of them (the day an edit was made, the birth date of their husband) is someone else's. Not a name that
 * is part of a WikiTree ID: an unlisted profile's ID is looked for everywhere, so this is someone else's ID (their
 * husband's, with the surname she took from him).
 */
function contextApplies({ kind }, text, start, end) {
  if (kind === "year") {
    return !DAY_MONTH_BEFORE.test(text.slice(Math.max(0, start - 30), start)) && !MONTH_DAY_AFTER.test(text.slice(end));
  }
  if (kind === "name") return !REST_OF_ID.test(text.slice(end, end + 60));
  return true;
}

/** Whether a match of a fact looked for everywhere (see the file comment) is to be hidden here. */
function globalApplies({ owners, kind }, compiled, context, linkedId, card) {
  if (!owners.size) return true;
  // In a link, only the linked person's own facts.
  if (linkedId !== null && linkedId !== undefined) return owners.has(linkedId);
  for (const owner of owners) if (context.has(owner)) return true;
  const people = [...owners].map((owner) => compiled.byId.get(owner));
  if (kind === "name") return !people.every((fact) => isNamesake(fact, card));
  if (kind === "date") return people.some((fact) => cardNames(fact, card));
  return true;
}

/**
 * Where the private facts are in a text.
 * @param {string} text
 * @param {Object} compiled From compileFacts()
 * @param {Iterable<number>} [contextIds] The people this text belongs to (see the file comment)
 * @param {number|null} [linkedId] For text that belongs to one profile (in a link to it, see personInLink, or the
 *   heading of its page): that profile's Id, or 0 when nothing about them is private. Then only that person's
 *   facts count, and contextIds are ignored.
 * @param {Object} [options]
 * @param {string|Function} [options.card] The text around this one (see the file comment), or a function that
 *   returns it; without one, the text itself
 * @param {boolean} [options.people] False for text the public can read anyway (a public biography): then only
 *   email addresses are hidden
 * @returns {Array<[number, number]>} Start and end offsets, sorted and merged
 */
export function findPrivateRanges(
  text,
  compiled,
  contextIds = [],
  linkedId = null,
  { card = null, people = true } = {}
) {
  if (!text || !compiled) return [];
  const inLink = linkedId !== null && linkedId !== undefined;
  const context = new Set(inLink ? [linkedId] : contextIds);
  const indexes = people ? [compiled.global] : [];
  for (const id of people ? context : []) {
    const own = compiled.context.get(id);
    if (own) indexes.push(own);
  }
  const readCard = cardReader(card, text);

  const ranges = [];
  WORD.lastIndex = 0;
  let word;
  while (indexes.length && (word = WORD.exec(text))) {
    const key = word[0].toLowerCase();
    for (const index of indexes) {
      const patterns = index.map.get(key);
      if (!patterns) continue;
      for (const entry of patterns) {
        const { regex, privateWords } = entry;
        regex.lastIndex = word.index;
        const match = regex.exec(text);
        if (!match) continue;
        const end = word.index + match[0].length;
        if (index === compiled.global) {
          if (!globalApplies(entry, compiled, context, linkedId, readCard)) continue;
        } else if (!contextApplies(entry, text, word.index, end)) {
          continue;
        }
        if (!privateWords) {
          ranges.push([word.index, end]);
          continue;
        }
        for (const part of match[0].matchAll(WORDS_IN_MATCH)) {
          if (privateWords.has(part[0].toLowerCase())) {
            ranges.push([word.index + part.index, word.index + part.index + part[0].length]);
          }
        }
      }
    }
  }

  if (compiled.emails && text.includes("@")) {
    EMAIL.lastIndex = 0;
    let email;
    while ((email = EMAIL.exec(text))) ranges.push([email.index, email.index + email[0].length]);
  }

  return mergeRanges(ranges);
}

export function mergeRanges(ranges) {
  const sorted = ranges.filter(([start, end]) => end > start).sort((a, b) => a[0] - b[0] || b[1] - a[1]);
  const merged = [];
  for (const range of sorted) {
    const last = merged[merged.length - 1];
    if (last && range[0] <= last[1]) {
      last[1] = Math.max(last[1], range[1]);
    } else {
      merged.push([range[0], range[1]]);
    }
  }
  return merged;
}

/**
 * The private person a link points to, if any: /wiki/Example-7, ?u=102, #name=Example-7 and so on.
 * @returns {number|null}
 */
export function personIdFromHref(href, compiled) {
  if (!href || !compiled) return null;
  const decoded = decodeSafely(href);
  for (const match of decoded.matchAll(/(?:^|[/=#])([^/?&#=]+?-\d+)(?=$|[/?&#])/gu)) {
    const id = compiled.idByName.get(normaliseProfileId(match[1]));
    if (id) return id;
  }
  const numeric = decoded.match(/[?&](?:u|id|user_id|userid)=(\d+)(?=$|[&#])/i);
  if (numeric && compiled.byId.has(Number(numeric[1]))) return Number(numeric[1]);
  return null;
}

/**
 * The profile a page is about, for asking the API: "Example-7" from /wiki/Example-7 (or the tree widget), or from an
 * edit page the numeric Id (u=) or WikiTree ID (w=) it was opened with. Null for any other page, and in the apps.
 */
export function pageProfileKey(href) {
  let url;
  try {
    url = new URL(href);
  } catch (error) {
    return null;
  }
  if (/^apps\./i.test(url.hostname)) return null;
  const path = decodeSafely(url.pathname).match(/^\/(?:wiki|treewidget)\/(\p{L}[^/?#:]*?-\d+)(?:\/|$)/u);
  if (path) return path[1].replace(/ /g, "_");
  if (/^Special:EditPerson$/i.test(url.searchParams.get("title") || "")) {
    const id = url.searchParams.get("u") || "";
    if (/^\d+$/.test(id)) return id;
    // WikiTree also opens it by WikiTree ID: ...&w=Example-7.
    const name = (url.searchParams.get("w") || "").match(/^\p{L}[^/?#:]*?-\d+$/u);
    if (name) return name[0].replace(/ /g, "_");
  }
  return null;
}

/**
 * Who a link points to, from its href or (in the Tree Apps) its data-id.
 * @returns {number|null} The Id of a person with private facts; 0 for a link to anyone else's profile; null when it
 *   isn't a link to a profile.
 */
export function personInLink(href, dataId, compiled) {
  if (!compiled) return null;
  const id = personIdFromHref(href, compiled);
  if (id) return id;
  if (dataId && /^\d+$/.test(String(dataId).trim())) {
    const numeric = Number(dataId);
    return compiled.byId.has(numeric) ? numeric : 0;
  }
  return isProfileHref(href) ? 0 : null;
}

/**
 * Whether a link goes to a profile itself (the profile, its tree widget, its edit page, or a person in the Tree
 * Apps), not to some other page about them (their Trusted List, their FamilySearch IDs, their changes).
 */
export function linksToProfile(href, dataId) {
  if (dataId && /^\d+$/.test(String(dataId).trim())) return true;
  return isProfileHref(href);
}

function isProfileHref(href) {
  if (!href) return false;
  const decoded = decodeSafely(href);
  return (
    /\/(?:wiki|treewidget)\/\p{L}[^/?&#=:]*?-\d+(?=$|[/?#])/u.test(decoded) ||
    /[?&]title=Special:EditPerson\b/i.test(decoded)
  );
}
