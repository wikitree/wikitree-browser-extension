/*
Bio Check (features/bioCheck) for the text in the visual editor. Bio Check reads wikitext and the page's own date and
place boxes; this turns what it reports into issues like those in checks.js, and finds where each one is.
*/
import { Biography } from "../bioCheck/Biography";
import { BioCheckPerson } from "../bioCheck/BioCheckPerson";
import { theSourceRules } from "../bioCheck/SourceRules";
import { isBiographyHeading, isSourcesHeading } from "../../core/biographyHeadings";
import { readWikitext, writeInline } from "./converter";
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
      const name = raw.slice(2).split(/[|}\n]/)[0].trim().toLowerCase();
      places.push({ type: "template", key: key(name), name, ...whole });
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

/** The first of the tags in some of a line to the last. */
function placeOfTags(nodes) {
  const tags = nodes.filter(({ node }) => node.attrs.kind === "tag" || node.marks.some((mark) => mark.type.name === "html"));
  if (!tags.length) return null;
  const last = tags[tags.length - 1];
  return { from: tags[0].pos, to: last.pos + last.node.nodeSize };
}

/** The lines with only tags that aren't recommended, which are those that Bio Check has a message for. */
function readTagLines(doc) {
  const lines = [];
  const add = (wikitext, place) => {
    const text = wikitext.replace(/<!--[^]*?-->/g, "");
    if (text.includes("<") && !theSourceRules.isRecommendedTag(text.toLowerCase())) lines.push({ key: key(text), ...place });
  };
  doc.descendants((node, pos) => {
    if (node.type.name === "wiki_block") node.attrs.raw.split("\n").forEach((line) => add(line, { from: pos, to: pos + node.nodeSize }));
    if (!node.isTextblock) return !node.isAtom;
    let line = [];
    const finish = () => {
      if (!line.length) return;
      const last = line[line.length - 1];
      add(writeInline(line.map((one) => one.node)), placeOfTags(line) || { from: line[0].pos, to: last.pos + last.node.nodeSize });
      line = [];
    };
    node.forEach((child, offset) => {
      if (child.type.name === "soft_break") finish();
      else line.push({ node: child, pos: pos + 1 + offset });
    });
    finish();
    return false;
  });
  return lines;
}

/** Bio Check gives the start of each line with a tag. */
function findTagLine(lines, message, used) {
  const wanted = key(message.replace(HAS_TAG, ""));
  const possible = lines.filter((line) => !used.has(line));
  const found = possible.find((line) => line.key.startsWith(wanted)) || possible.find((line) => line.key.includes(wanted) || (line.key && wanted.includes(line.key)));
  if (found) used.add(found);
  return found;
}

/** The headings that a message is about. The first of several is the one to keep. */
function headingsOf(doc, message) {
  const [, name] = message.match(/^(?:Multiple |Empty )?(Biography|Sources|Acknowledgements|Advance Directive) (?:headings$|section$|subsection|before|is not|on a)/) || [];
  if (!name) return [];
  const isIt = { Biography: isBiographyHeading, Sources: isSourcesHeading }[name] || ((text) => key(text).startsWith(key(name).slice(0, 8)));
  const found = [];
  doc.descendants((node, pos) => {
    if (node.type.name === "heading" && node.content.size && isIt(node.textContent)) found.push({ from: pos + 1, to: pos + 1 + node.content.size });
  });
  return message.startsWith("Multiple") ? found.slice(1) : found.slice(0, 1);
}

/** What's between the Sources heading and the list of sources. */
function linesBeforeList(doc) {
  let found = null;
  let isDone = false;
  doc.forEach((node, pos) => {
    if (isDone) return;
    if (node.type.name === "heading" && isSourcesHeading(node.textContent)) found = [];
    else if (/^<references\b/i.test(node.attrs.raw || "")) isDone = true;
    else if (found && node.isTextblock && node.content.size) found.push({ from: pos + 1, to: pos + 1 + node.content.size });
    else if (found && node.isAtom) found.push({ from: pos, to: pos + node.nodeSize });
  });
  return (isDone && found) || [];
}

/** The places of things and text that match. */
function findRaw(doc, pattern) {
  const found = [];
  doc.descendants((node, pos) => {
    if (node.attrs.raw && pattern.test(node.attrs.raw)) found.push({ from: pos, to: pos + node.nodeSize });
    const match = node.isText && node.text.match(pattern);
    if (match) found.push({ from: pos + match.index, to: pos + match.index + match[0].length });
  });
  return found;
}

const exactly = (text) => new RegExp(text.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");

/** Where to look for what a message is about: nothing for what isn't in the text, such as the dates. */
function placesOfMessage(doc, places, message) {
  const place = placeOfMessage(places, message);
  if (place) return [place];
  const [, category] = message.match(/ before (\[\[.+)$/) || [];
  if (category) return findRaw(doc, exactly(category)).slice(0, 1);
  if (/^Profile is marked unsourced|^Unsourced (?:category|research note box)/.test(message)) return findRaw(doc, /^(?:\{\{|\[\[).*unsourced/is);
  if (/^Too many Stickers/.test(message)) return places.filter(({ type, name }) => type === "template" && theSourceRules.isSticker(name));
  if (/ lines? between Sources and <references/.test(message)) return linesBeforeList(doc);
  if (/^Multiple <references/.test(message)) return findRaw(doc, /<references\b/i).slice(1);
  if (/^Notability Statement/.test(message)) return findRaw(doc, /^\{\{\s*notability\b/i).slice(0, 1);
  if (/email address/.test(message)) return findRaw(doc, /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/);
  if (/^Comment with no ending/.test(message)) return findRaw(doc, /<!--(?![^]*-->)/);
  if (/<BR without/.test(message)) return findRaw(doc, /<br\b(?![^<]*>)/i);
  return headingsOf(doc, message);
}

function placeOfMessage(places, message) {
  const [, refName] = message.match(/^Inline <ref> (.+?) (?:defined more than once|has no citation)$/) || [];
  if (refName) return places.find((place) => place.type === "source" && place.name && key(place.name) === key(refName));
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
  const add = (message, ...found) => {
    const all = found.filter(Boolean).map(({ from, to }) => ({ from, to }));
    all.sort((one, other) => one.from - other.from);
    const { from, to } = all[0] || { from: null, to: null };
    const issue = { id: `bioCheck|${message}|${from}`, level: "warning", message, from, to, fix: null, isBioCheck: true };
    issues.push(all.length > 1 ? { ...issue, places: all } : issue);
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
    add(`${start} ${problem}: “${shorten(words)}”`, ...found);
  }
  for (const source of biography.getInvalidDnaSources()) {
    const words = plain(source.replace(/\.\.\.$/, ""));
    add(`This DNA source may not be complete: “${shorten(words)}”`, findPlace(places, ["source", "text"], words, used));
  }
  const all = [...biography.getSectionMessages(), ...biography.getStyleMessages()].filter((message) => !isSaidAlready(message, others));
  // It has a message for each line with a tag
  const tags = all.filter((message) => HAS_TAG.test(message));
  if (tags.length) {
    const lines = readTagLines(doc);
    const usedLines = new Set();
    const found = tags.map((message) => findTagLine(lines, message, usedLines));
    const start = tags.length > 1 ? `${tags.length} lines contain an HTML tag that is not recommended, such as: ${tags[0].replace(HAS_TAG, "")}` : shorten(tags[0].trim(), 200);
    add(start, ...found);
  }
  const messages = new Set(all.filter((message) => !tags.includes(message)));
  for (const message of messages) add(shorten(message.trim(), 200), ...placesOfMessage(doc, places, message.trim()));
  return { score: biography.getScore(), issues };
}
