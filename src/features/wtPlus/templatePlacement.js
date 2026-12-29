/*
Where WT+ Edit Helper puts a new box template or sticker on a profile (2026-12-11).

Help:Biographies#Proper_order fixes the order of what comes before the text of a biography:
  [[Categories]]
  {{Easily Confused}}
  {{Research Note Boxes}}
  {{Project Boxes}}
  {{Succession}}
  == Biography ==
  {{Notability}}
  {{Profile Stickers}}
So a box goes in its place there, not wherever the cursor happened to be. A sticker is freer:
Help:Stickers says they usually go directly below the heading, but can go anywhere in the biography,
such as near what they're about, though not in or below Sources. So a sticker goes at the cursor when
that's between the two headings, and below the Biography heading otherwise (2026-12-29). The Biography
heading may be in another language (core/biographyHeadings.js); a profile with none gets one. Other
templates (links, formatting and the like) still go in at the cursor: templateSlot is null for them.

Pure functions only (no page, no extension APIs), so they can be tested on their own.
*/

import { isBiographyHeading, isSourcesHeading } from "../../core/biographyHeadings";

// Each slot's place in the order above. Categories are never inserted here; they only anchor the boxes.
export const SLOT = {
  category: 0,
  easilyConfused: 1,
  researchNote: 2,
  project: 3,
  succession: 4,
  notability: 5,
  sticker: 6,
};

// The slots that come after == Biography ==.
const afterBiography = (slot) => slot >= SLOT.notability;

/**
 * The slot a template belongs in, from its entry in WT+'s template data ({name, type, group}), or null
 * when it has no fixed place. The data's spelling varies ("Profile Box"/"Profile box",
 * "Research note box"/"Research Note Box"), so case doesn't matter.
 */
export function templateSlot(template) {
  if (!template) return null;
  const name = (template.name || "").trim().toLowerCase();
  const type = (template.type || "").trim().toLowerCase();
  const group = (template.group || "").trim().toLowerCase();
  // (Notability is typed as a "Formatting Template" in the data, and missing from older copies of it)
  if (name === "notability") return SLOT.notability;
  if (name === "easily confused") return SLOT.easilyConfused;
  if (group === "succession") return SLOT.succession;
  if (type === "sticker") return SLOT.sticker;
  if (type === "project box") return SLOT.project;
  // Research note boxes, and the other boxes that sit with them (Adopted Child, Closed Account, …)
  if (type === "profile box" || type === "navigation profile box") return SLOT.researchNote;
  return null;
}

/** A template name as WikiTree compares them: spaces and underscores alike, case ignored. */
export function normalizeTemplateName(name) {
  return (name || "").replace(/_/g, " ").replace(/\s+/g, " ").trim().toLowerCase();
}

/** A function from a template's name to its slot (or null), built from WT+'s template data. */
export function slotLookup(templates = []) {
  const slots = new Map();
  for (const template of templates) {
    const slot = templateSlot(template);
    if (slot !== null && template.name) slots.set(normalizeTemplateName(template.name), slot);
  }
  slots.set("notability", SLOT.notability);
  return (name) => (slots.has(normalizeTemplateName(name)) ? slots.get(normalizeTemplateName(name)) : null);
}

// Where the {{…}} starting at i ends (just after its "}}"), allowing for templates and links inside
// it; -1 when it isn't closed.
function templateEnd(text, i) {
  let depth = 0;
  for (let j = i; j < text.length - 1; j++) {
    if (text[j] === "{" && text[j + 1] === "{") {
      depth++;
      j++;
    } else if (text[j] === "}" && text[j + 1] === "}") {
      depth--;
      j++;
      if (depth === 0) return j + 1;
    }
  }
  return -1;
}

/**
 * The run of categories, templates and comments starting at `start` (blank lines between them
 * allowed), up to the first anything else. Each item is {start, end, lineEnd, slot}: `end` is where
 * it stops, `lineEnd` where the line it ends on does (after the line break), when nothing else
 * follows it on that line, else `end`. Returns {items, end}, end being where the run stops.
 */
export function scanBlock(text, start, slotOf) {
  const items = [];
  let i = start;
  let regionEnd = start;
  for (;;) {
    // (blank lines and spaces between items)
    let j = i;
    while (j < text.length && /\s/.test(text[j])) j++;
    if (j >= text.length) break;
    let end = -1;
    let slot = null;
    const rest = text.slice(j, j + 12);
    if (/^\[\[\s*category\s*:/i.test(rest)) {
      end = text.indexOf("]]", j);
      if (end !== -1) end += 2;
      slot = SLOT.category;
    } else if (rest.startsWith("{{")) {
      end = templateEnd(text, j);
      if (end !== -1) {
        const name = text.slice(j + 2, end - 2).split("|")[0];
        slot = slotOf(name);
      }
    } else if (rest.startsWith("<!--")) {
      end = text.indexOf("-->", j);
      if (end !== -1) end += 3;
    } else if (/^__[A-Z]+__/.test(rest)) {
      end = j + rest.match(/^__[A-Z]+__/)[0].length;
    }
    if (end === -1) break;
    // (a comment after it on the same line goes with it: "[[Category:X]]<!--Fathers-->")
    for (;;) {
      let k = end;
      while (k < text.length && (text[k] === " " || text[k] === "\t")) k++;
      const close = text.startsWith("<!--", k) ? text.indexOf("-->", k) : -1;
      if (close === -1) break;
      end = close + 3;
    }
    // (to the end of its line, when nothing else is on it)
    let lineEnd = end;
    while (lineEnd < text.length && (text[lineEnd] === " " || text[lineEnd] === "\t")) lineEnd++;
    if (lineEnd >= text.length) lineEnd = text.length;
    else if (text[lineEnd] === "\n") lineEnd++;
    else lineEnd = end;
    items.push({ start: j, end, lineEnd, slot });
    i = lineEnd;
    regionEnd = lineEnd;
  }
  return { items, end: regionEnd };
}

// The Biography heading, in any of those languages: {start, end} (end after its line break), or null.
export function findBiographyHeading(text) {
  const headings = /^[ \t]*(={2,})\s*([^=\n]+?)\s*\1[ \t]*(\n|$)/gm;
  let match;
  while ((match = headings.exec(text))) {
    if (isBiographyHeading(match[2])) {
      return { start: match.index, end: match.index + match[0].length };
    }
  }
  return null;
}

// Where in a block a template for this slot goes: after the last item of its slot or an earlier one;
// failing that, before the first of a later slot; failing that, at the end of the block.
function placeInBlock(block, slot) {
  const ranked = block.items.filter((item) => item.slot !== null);
  const before = ranked.filter((item) => item.slot <= slot).pop();
  if (before) return before.lineEnd;
  const after = ranked.find((item) => item.slot > slot);
  if (after) return after.start;
  return block.end;
}

// The text with its comments blanked out (same length), so that nothing inside them counts.
function blankComments(text) {
  return text.replace(/<!--[\s\S]*?-->/g, (comment) => comment.replace(/[^\n]/g, " "));
}

// Where the biography stops: at the Sources heading or <references />, whichever is first, or null.
function findSourcesStart(text, from) {
  const lines = /^[ \t]*(?:(={2,})\s*([^=\n]+?)\s*\1[ \t]*$|.*<references\b)/gim;
  lines.lastIndex = from;
  let match;
  while ((match = lines.exec(text))) {
    if (!match[1] || isSourcesHeading(match[2])) return match.index;
  }
  return null;
}

// Everything from `from` on that a sticker mustn't be put inside, as {start, end}: comments, templates,
// tables, references and other paired tags. Anything not closed is left out.
function findEnclosures(text, from) {
  const spans = [];
  for (const match of text.matchAll(/<!--[\s\S]*?-->/g)) {
    spans.push({ start: match.index, end: match.index + match[0].length });
  }
  const clean = blankComments(text);
  for (let i = clean.indexOf("{{", from); i !== -1; ) {
    const end = templateEnd(clean, i);
    if (end !== -1) spans.push({ start: i, end });
    i = clean.indexOf("{{", end === -1 ? i + 2 : end);
  }
  const pairs = [/^[ \t]*(?:(\{\|)|\|\}(?!\}))/gm];
  for (const tag of ["ref", "blockquote", "gallery", "table", "div", "center", "pre", "nowiki", "ul", "ol"]) {
    // (group 1 is an opening tag. No lookbehind here: older Safaris can't load it, see check-legacy-safari.mjs)
    pairs.push(new RegExp("(<" + tag + "(?:\\s[^>]*)?>)|</" + tag + "\\s*>", "gi"));
  }
  for (const pair of pairs) {
    const open = [];
    pair.lastIndex = from;
    let match;
    while ((match = pair.exec(clean))) {
      if (match[0].endsWith("/>")) continue; // (it closes itself: <ref name="x" />)
      if (match[1]) open.push(match.index);
      else if (open.length) spans.push({ start: open.pop(), end: match.index + match[0].length });
    }
  }
  return spans;
}

const HEADING_LINE = /^\s*(={2,})[^=].*\1\s*$/;
const LIST_LINE = /^[*#:;]/;

// Whether a sticker between these two lines would break up a list or a sentence.
function belongTogether(line, next) {
  if (!line.trim() || !next.trim()) return false;
  if (LIST_LINE.test(line) || LIST_LINE.test(next)) return LIST_LINE.test(line) && LIST_LINE.test(next);
  if (HEADING_LINE.test(line) || HEADING_LINE.test(next)) return false;
  if (/^\s*<ref\b/i.test(next)) return true;
  if (/^\s*(\{[{|]|<|__|----)/.test(next)) return false;
  return !/([.!?:…}>]["”’')\]]*|-{4,})\s*$/.test(line);
}

/**
 * Where a sticker goes for a cursor in the biography: the start of a line, as near the cursor as it can be
 * without breaking up a sentence, list, template, table or reference. Null when the cursor isn't between
 * the Biography and Sources headings, or looks as though it was never put anywhere.
 *
 * @param {string} text - The whole biography.
 * @param {{start: number, end: number}} selection - The cursor (start and end the same) or selection.
 * @param {(name: string) => number|null} slotOf - The slot of a template already in the text, by name.
 */
export function stickerSpotAtCursor(text, selection, slotOf = () => null) {
  const heading = findBiographyHeading(text);
  if (!heading || !selection) return null;
  // The template just added is left selected, so the next one goes after it.
  const selected = text.slice(selection.start, selection.end);
  const wholeTemplate = selected.startsWith("{{") && templateEnd(selected, 0) === selected.length;
  const cursor = wholeTemplate ? selection.end : selection.start;
  const sources = findSourcesStart(blankComments(text), heading.end);
  if (cursor < heading.end || (sources !== null && cursor >= sources)) return null;
  // (with no Sources, the very end is where a cursor nobody placed can be)
  if (sources === null && cursor >= text.length && !wholeTemplate) return null;

  const lineStart = (i) => text.lastIndexOf("\n", i - 1) + 1;
  const lineEnd = (i) => (text.indexOf("\n", i) === -1 ? text.length : text.indexOf("\n", i));
  const lineAt = (i) => text.slice(i, lineEnd(i));
  const enclosures = findEnclosures(text, heading.end);

  // Before the cursor's line; but after it from the end of the line, or from anywhere in a heading.
  let at = lineStart(cursor);
  const atLineEnd = !text.slice(cursor, lineEnd(cursor)).trim();
  if (cursor > at && (atLineEnd || HEADING_LINE.test(lineAt(at)))) {
    at = Math.min(lineEnd(cursor) + 1, text.length);
  }
  // Back out of anything it would break up. (Each step goes back, so this ends.)
  while (at > heading.end) {
    const inside = enclosures.filter((span) => span.start < at && at < span.end);
    if (inside.length) at = lineStart(Math.min(...inside.map((span) => span.start)));
    else if (at < text.length && belongTogether(lineAt(lineStart(at - 1)), lineAt(at))) at = lineStart(at - 1);
    else break;
  }
  at = Math.max(at, heading.end);
  // Notability stays first.
  const notability = scanBlock(text, heading.end, slotOf).items.filter((item) => item.slot === SLOT.notability).pop();
  return notability && at < notability.lineEnd ? null : at;
}

/**
 * Puts a box template or sticker in its place in a profile's wiki text.
 *
 * @param {string} text - The whole biography.
 * @param {string} templateText - The template to put in, "{{…}}" (no line breaks around it).
 * @param {number} slot - Its slot (from templateSlot).
 * @param {(name: string) => number|null} slotOf - The slot of a template already in the text, by name.
 * @param {{start: number, end: number}|null} selection - The cursor or selection, which a sticker follows
 *   when it's in the biography.
 * @returns {{text: string, start: number, end: number}} The new text, and where the template is in it.
 */
export function placeTemplate(text, templateText, slot, slotOf = () => null, selection = null) {
  const spot = slot === SLOT.sticker ? stickerSpotAtCursor(text, selection, slotOf) : null;
  if (spot !== null) return insertLine(text, spot, templateText);
  const heading = findBiographyHeading(text);
  if (heading && afterBiography(slot)) {
    return insertLine(text, placeInBlock(scanBlock(text, heading.end, slotOf), slot), templateText);
  }
  // Above the heading (or, with none, at the top of the text): the boxes there end at the heading.
  const top = scanBlock(text, 0, slotOf);
  if (heading && top.end > heading.start) top.end = heading.start;
  if (heading) return insertLine(text, placeInBlock(top, slot), templateText);
  // No Biography heading at all: one goes in below the boxes (above any stickers there), and then the
  // template goes in its place around it.
  const firstAfter = top.items.find((item) => item.slot !== null && afterBiography(item.slot));
  const withHeading = insertLine(text, firstAfter ? firstAfter.start : top.end, BIOGRAPHY_HEADING_LINE);
  return placeTemplate(withHeading.text, templateText, slot, slotOf);
}

// The heading put in when a profile has none.
export const BIOGRAPHY_HEADING_LINE = "== Biography ==";

// Puts a line in at a line break (`at` is where the line goes): the new text, and where the line is in it.
function insertLine(text, at, line) {
  const lead = at > 0 && text[at - 1] !== "\n" ? "\n" : "";
  return {
    text: text.slice(0, at) + lead + line + "\n" + text.slice(at),
    start: at + lead.length,
    end: at + lead.length + line.length,
  };
}

/*
Categories (2026-12-11). They go at the top of the biography. Many people order location categories
by the event they belong to: the birth place's category before the death place's, and a cemetery's
after both. So a new one goes after the categories already there for its event or an earlier one
(failing that, before the first for a later event), and a category that isn't for any of those
places goes at the very top.
*/

export const CATEGORY_RANK = { birth: 1, death: 2, cemetery: 3 };

// The parts of a place name, as compared: "Boston, Suffolk County, Massachusetts" → boston, suffolk, massachusetts.
// Notes in brackets go: WikiTree's "Bromley, Kent (London)" is for "Down House, Bromley, Kent, England".
function placeParts(place) {
  return String(place || "")
    .replace(/\([^)]*\)/g, " ")
    .split(",")
    .map((part) =>
      part
        .normalize("NFD")
        .replace(/[̀-ͯ]/g, "")
        .trim()
        .toLowerCase()
        .replace(/\s+/g, " ")
        .replace(/ (county|parish|shire county)$/, "")
    )
    .filter(Boolean);
}

// Whether a location category ("Shrewsbury, Shropshire") is for this place ("Shrewsbury, Shropshire,
// England"): every part of its name is a part of the place. ("England, Geologists" isn't: geologists isn't.)
export function categoryIsForPlace(categoryName, place) {
  const category = placeParts(categoryName);
  const parts = placeParts(place);
  return category.length > 0 && parts.length > 0 && category.every((part) => parts.includes(part));
}

const CEMETERY_WORDS = /\b(cemetery|cemeteries|churchyard|graveyard|burial ground|burying ground|memorial park|memorial gardens|mausoleum|necropolis)\b/i;

/**
 * Which event a category is for (a CATEGORY_RANK), or null.
 * @param {string} name - The category's name, without "Category:".
 * @param {{birth?: string, death?: string}} places - The profile's birth and death places.
 * @param {string} [kind] - What the picker searched for: "Cemetery" and "CemeteryGroup" are cemeteries.
 */
export function categoryRank(name, places = {}, kind = "") {
  if (/^cemetery/i.test(kind) || CEMETERY_WORDS.test(name)) return CATEGORY_RANK.cemetery;
  if (categoryIsForPlace(name, places.birth)) return CATEGORY_RANK.birth;
  if (categoryIsForPlace(name, places.death)) return CATEGORY_RANK.death;
  return null;
}

/**
 * Puts a category line in among the categories at the top of a biography.
 * @param {string} text - The whole biography.
 * @param {string} categoryText - "[[Category:…]]" (no line breaks around it).
 * @param {number|null} rank - Its rank (categoryRank), or null to go at the very top.
 * @param {{birth?: string, death?: string}} places - For the ranks of the categories already there.
 * @returns {{text: string, start: number, end: number}}
 */
export function placeCategory(text, categoryText, rank, places = {}) {
  let at = 0;
  if (rank !== null && rank !== undefined) {
    const top = scanBlock(text, 0, () => null);
    const ranked = top.items
      .filter((item) => item.slot === SLOT.category)
      .map((item) => {
        const name = (text.slice(item.start, item.end).match(/^\[\[\s*category\s*:\s*([^\]|]*)/i) || [])[1] || "";
        return { ...item, rank: categoryRank(name.trim(), places) };
      })
      .filter((item) => item.rank !== null);
    const before = ranked.filter((item) => item.rank <= rank).pop();
    const after = ranked.find((item) => item.rank > rank);
    if (before) at = before.lineEnd;
    else if (after) at = after.start;
  }
  return insertLine(text, at, categoryText);
}

/*
Already there? (2026-12-11) A box, sticker or category is only wanted once on a profile, so before one is
added, look for it. WikiTree names ignore spaces versus underscores and the case of the first letter;
these ignore case altogether.
*/

/** Where the first {{name…}} in the text is ({start, end}), or null. Nested templates count too. */
export function findTemplateInText(text, name) {
  const wanted = normalizeTemplateName(name);
  for (let i = text.indexOf("{{"); i !== -1; i = text.indexOf("{{", i + 2)) {
    const end = templateEnd(text, i);
    if (end === -1) break;
    if (normalizeTemplateName(text.slice(i + 2, end - 2).split("|")[0]) === wanted) return { start: i, end };
  }
  return null;
}

/** Where [[Category:name]] is in the text ({start, end}), or null. */
export function findCategoryInText(text, name) {
  const wanted = normalizeTemplateName(name);
  const categories = /\[\[\s*category\s*:\s*([^\]|]*?)\s*(\|[^\]]*)?\]\]/gi;
  let match;
  while ((match = categories.exec(text))) {
    if (normalizeTemplateName(match[1]) === wanted) return { start: match.index, end: match.index + match[0].length };
  }
  return null;
}

/*
Stickers a person can have more than one of (2026-12-12): someone can have been a blacksmith and an
innkeeper, or hold two medals. Adding one of these when there's one already adds another.
*/
const REPEATABLE = new Set([
  "occupation",
  "religion",
  "medal",
  "military decorations war of 1812",
  "veteran recognition",
  "roll of honor",
  "descendant",
]);

/** Whether a profile can sensibly have this sticker twice. */
export function isRepeatable(name) {
  return REPEATABLE.has(normalizeTemplateName(name));
}

// The named parameters of a template's text ("{{…}}"), names in lower case. (Only a | outside any link
// or template inside it separates them.)
function templateParams(templateText) {
  const params = {};
  let depth = 0;
  let part = "";
  const add = () => {
    const at = part.indexOf("=");
    if (at !== -1) params[part.slice(0, at).trim().toLowerCase()] = part.slice(at + 1).trim();
    part = "";
  };
  const inner = templateText.slice(2, -2);
  for (let i = 0; i < inner.length; i++) {
    const two = inner.slice(i, i + 2);
    if (two === "[[" || two === "{{" || two === "]]" || two === "}}") {
      depth += two === "[[" || two === "{{" ? 1 : -1;
      part += two;
      i++;
    } else if (inner[i] === "|" && depth === 0) add();
    else part += inner[i];
  }
  add();
  return params;
}

// What tells one sticker of a template from another: its picture, or its medal.
const IDENTIFYING = ["image", "badge-image", "file", "medal"];

/**
 * Where a sticker with the same picture (or the same medal) is in the text ({start, end}), or null.
 * @param {string} text - The whole biography.
 * @param {string} name - The template's name.
 * @param {Object<string, string>} params - The parameters of the one being added.
 */
export function findSameSticker(text, name, params) {
  const wanted = normalizeTemplateName(name);
  for (let i = text.indexOf("{{"); i !== -1; i = text.indexOf("{{", i + 2)) {
    const end = templateEnd(text, i);
    if (end === -1) break;
    const found = text.slice(i, end);
    if (normalizeTemplateName(found.slice(2, -2).split("|")[0]) !== wanted) continue;
    const there = templateParams(found);
    if (
      IDENTIFYING.some(
        (key) => params[key] && there[key] && normalizeTemplateName(params[key]) === normalizeTemplateName(there[key])
      )
    ) {
      return { start: i, end };
    }
  }
  return null;
}
