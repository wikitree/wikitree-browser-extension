/*
Bio Check (features/bioCheck) for the text in the visual editor. Bio Check reads wikitext and the page's own date and
place boxes; this turns what it reports into issues like those in checks.js, and finds where each one is.
*/
import { Biography } from "../bioCheck/Biography";
import { BioCheckPerson } from "../bioCheck/BioCheckPerson";
import { theSourceRules } from "../bioCheck/SourceRules";
import { readWikitext } from "./converter";
import { readRef } from "./wikitextScan";

const MIN_PART = 8; // letters that have to agree before part of a line counts as the line

// What Bio Check says → what the editor's own checks say about the same thing, usually with a fix
const SAID_ALREADY = [
  [/^Missing Biography heading/, /^There's no Biography heading/],
  [/^Missing Sources heading/, /^There's no Sources heading/],
  [/^Missing <references/, /^There's no Sources heading|^The list of sources is missing/],
  [/no ending <\/ref>/, /^This source is never closed/],
  [/^Inline <ref> tag after/, /comes after the list of sources/],
  [/^Span with no ending/, /^This <span> is never closed/],
  [/^Biography contains HTML tag/, /on WikiTree's list of recommended tags/],
];

const HAS_TAG = /^Biography contains HTML tag that is not recommended\s*/;

const key = (text) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
const shorten = (text, length = 100) => (text.length > length ? `${text.slice(0, length).trim()}…` : text);

const plainCache = new Map();

/** Wikitext as it reads on the page. */
function plain(wikitext) {
  if (!plainCache.has(wikitext)) {
    if (plainCache.size > 3000) plainCache.clear();
    const { doc } = readWikitext(wikitext);
    plainCache.set(wikitext, doc.textBetween(0, doc.content.size, " ", " ").replace(/\s+/g, " ").trim());
  }
  return plainCache.get(wikitext);
}

/** Everything in the document that Bio Check can name. */
function readPlaces(doc) {
  const places = [];
  doc.descendants((node, pos) => {
    const { kind, raw } = node.attrs;
    const whole = { from: pos, to: pos + node.nodeSize };
    if (kind === "ref") {
      const { content, name } = readRef(raw);
      places.push({ type: "source", key: content.trim() ? key(plain(content)) : "", name: name || "", ...whole });
    } else if (raw?.startsWith("{{")) {
      places.push({ type: "template", key: key(raw.slice(2).split(/[|}\n]/)[0]), ...whole });
    } else if (node.isTextblock && node.content.size) {
      const type = node.type.name === "heading" ? "heading" : "text";
      places.push({ type, key: key(node.textBetween(0, node.content.size, " ", " ")), from: pos + 1, to: pos + 1 + node.content.size });
    }
  });
  return places;
}

function findPlace(places, types, text, used = new Set()) {
  const wanted = key(text);
  if (!wanted) return null;
  const isPart = (one, other) => one.length >= MIN_PART && other.startsWith(one);
  const possible = places.filter((place) => types.includes(place.type) && place.key && !used.has(place));
  const found =
    possible.find((place) => place.key === wanted) ||
    possible.find((place) => isPart(place.key, wanted) || isPart(wanted, place.key)) ||
    null;
  if (found) used.add(found);
  return found;
}

function placeOfMessage(places, message) {
  const [, refName] = message.match(/^Inline <ref> (.+?) (?:defined more than once|has no citation)$/) || [];
  if (refName) return places.find((place) => place.name && key(place.name) === key(refName));
  const [, heading] = message.match(/^Wrong level heading == (.*?)(?:\.\.\.)? ==$/) || [];
  if (heading) return findPlace(places, ["heading"], heading);
  const [, line] = message.match(/^Unexpected line before Biography (.+)$/s) || [];
  if (line) return findPlace(places, ["text"], plain(line)) || findPlace(places, ["template"], line.replace(/^\{\{|[|}].*$/gs, ""));
  const [, template] = message.match(/^(?:Navigation Box|Research Note Box|Project|Project Box|Sticker): (.+?) (?:is|should be) /s) || [];
  if (template) return findPlace(places, ["template"], template.replace(/^\{\{|[|}].*$/gs, ""));
  return null;
}

function isSaidAlready(message, others) {
  const [, refName, problem] = message.match(/^Inline <ref> (.+?) (defined more than once|has no citation)$/) || [];
  if (refName) {
    const start = problem === "has no citation" ? /^Source “(.*)” is used/ : /^Two different sources have the name “(.*)”/;
    return others.some((other) => key(other.message.match(start)?.[1] || "") === key(refName));
  }
  return SAID_ALREADY.some(([says, same]) => says.test(message) && others.some((other) => same.test(other.message)));
}

/** Bio Check needs WikiTree's list of templates to know a box from a sticker. Loading it twice does nothing. */
export function prepareBioCheck(templates) {
  if (templates?.length) theSourceRules.loadTemplates(templates);
}

/**
 * Runs Bio Check on the text.
 * @param {string} text the wikitext
 * @param {Node} doc the same text as the editor's document
 * @param {object[]} others the issues already found by the editor's own checks, which aren't repeated
 * @returns {{score: number, issues: object[]}}
 */
export function runBioCheck(text, doc, others = []) {
  const person = new BioCheckPerson();
  person.build();
  const biography = new Biography(theSourceRules);
  biography.parse(text, person, "");
  biography.validate();

  const places = readPlaces(doc);
  const issues = [];
  const add = (message, place) => {
    const { from = null, to = null } = place || {};
    issues.push({ id: `bioCheck|${message}|${from}`, level: "warning", message, from, to, fix: null, isBioCheck: true });
  };
  if (!biography.hasSources()) add("Profile may be unsourced.");
  const used = new Set();
  const problem = person.isPre1700() ? "reliable or clearly identified" : "clearly identified";
  // Sources from a GEDCOM import can all read the same ("Source:"), so those are one item
  const unclear = new Map();
  for (const source of biography.getInvalidSources()) {
    const words = plain(source) || source;
    if (!unclear.has(words)) unclear.set(words, []);
    unclear.get(words).push(findPlace(places, ["source", "text"], words, used));
  }
  for (const [words, found] of unclear) {
    const start = found.length > 1 ? `${found.length} sources aren't` : "This source isn't";
    add(`${start} ${problem}: “${shorten(words)}”`, found.find(Boolean));
  }
  for (const source of biography.getInvalidDnaSources()) {
    const words = plain(source.replace(/\.\.\.$/, ""));
    add(`This DNA source may not be complete: “${shorten(words)}”`, findPlace(places, ["source", "text"], words, used));
  }
  // It has a message for each line with a tag
  const all = [...new Set([...biography.getSectionMessages(), ...biography.getStyleMessages()])].filter((message) => !isSaidAlready(message, others));
  const tags = all.filter((message) => HAS_TAG.test(message));
  const messages = tags.length > 1 ? all.filter((message) => !tags.includes(message)) : all;
  if (tags.length > 1) add(`${tags.length} lines contain an HTML tag that is not recommended, such as: ${tags[0].replace(HAS_TAG, "")}`, null);
  for (const message of messages) add(shorten(message.trim(), 200), placeOfMessage(places, message.trim()));
  return { score: biography.getScore(), issues };
}
