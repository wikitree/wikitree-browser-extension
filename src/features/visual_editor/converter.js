/*
Turns wikitext into the visual editor's document and back.

What nobody touches goes back exactly as it was. Each block remembers the wikitext it was read from; when the
block is unchanged, that wikitext is used, and only changed blocks are written again. A block is also written
once as it's read: if that doesn't give the same wikitext, the editor doesn't take it apart, but keeps it whole
as "raw" wikitext. So changing a word can't alter anything else in its paragraph.
*/
import { Fragment } from "prosemirror-model";
import { EditorState } from "prosemirror-state";
import { TableMap } from "prosemirror-tables";
import { getAttribute, removeAttributes } from "../wikitable_wizard/wikiAttributes";
import { FORMATTING_TAGS, schema } from "./schema";
import { eachPiece, onlyConstruct, readConstruct, splitLines, splitOutside } from "./wikitextScan";

const { nodes, marks } = schema;
const LIST_LINE = /^([*#:;]+)([ \t]*)/;
const HEADING = /^(={1,6})([^=][\s\S]*?)?([^=])?\1$/;
const ONLY_ATTRIBUTES = /^(?:\s*(?:[\w:-]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'[\]{}<>|]+)|nowrap)(?=\s|$))*\s*$/i;

/** What a document was read from: the wikitext of each block, and what was between them. */
export class Origins {
  constructor() {
    this.nextId = 1;
    this.blocks = new Map(); // id → {node, raw, …}
    this.gaps = new Map(); // id → {gap, after}: the text before a block, and the type of the block before that
    this.ends = new Map(); // container → {start, end}: the text before the first block in it and after the last
    this.readings = []; // {first, ends}: for each text read, its first id, and the document's own ends
  }

  /** The ends of the text that most likely became this document: the one its first known block was read from. */
  endsOf(doc) {
    let id = null;
    doc.forEach((node) => (id = id ?? node.attrs.id ?? null));
    return [...this.readings].reverse().find(({ first }) => id === null || first <= id)?.ends;
  }

  add(node, raw, more = {}) {
    this.blocks.set(node.attrs.id, { node, raw, ...more });
    return node;
  }

  /** The original of a block that is still exactly as it was read, or null. */
  unchanged(node) {
    const origin = this.blocks.get(node.attrs.id);
    return origin && origin.node.eq(node) ? origin : null;
  }
}

/* ---------- Text within a block ---------- */

const quotes = (text) => (text.match(/^'{2,}/) || [""])[0].length;

function tokenize(text, options) {
  const tokens = [];
  eachPiece(text, (construct, from, to) => {
    const raw = text.slice(from, to);
    if (construct) {
      if (construct.kind === "tag" && FORMATTING_TAGS.has(construct.name) && !construct.selfClosing && options.tags) {
        tokens.push({ type: construct.closing ? "close" : "open", name: construct.name, raw });
      } else if ((construct.kind === "link" || construct.kind === "external") && options.links) {
        tokens.push({ type: "link", raw, external: construct.kind === "external" });
      } else tokens.push({ type: "atom", kind: construct.kind, raw });
      return;
    }
    for (let at = 0; at < raw.length; ) {
      const run = quotes(raw.slice(at, at + 200));
      if (raw[at] === "\n") {
        tokens.push({ type: "newline" });
        at++;
      } else if (run) {
        // Four apostrophes are one and bold; more than five are the rest and bold italics
        const extra = run === 4 ? 1 : Math.max(0, run - 5);
        if (extra) tokens.push({ type: "text", text: "'".repeat(extra) });
        tokens.push({ type: "quote", length: run - extra });
        at += run;
      } else {
        let end = at + 1;
        while (end < raw.length && raw[end] !== "\n" && !(raw[end] === "'" && raw[end + 1] === "'")) end++;
        tokens.push({ type: "text", text: raw.slice(at, end) });
        at = end;
      }
    }
  });
  return tokens;
}

/** Bold or italics that a line doesn't close: its apostrophes are shown as they are. */
function markUnclosedQuotes(tokens, options) {
  let line = [];
  const finish = () => {
    let em = false;
    let strong = false;
    for (const { length } of line) {
      if (length !== 3) em = !em;
      if (length !== 2) strong = !strong;
    }
    if (em || strong || !options.quotes) {
      line.forEach((token) => Object.assign(token, { type: "atom", kind: "quote", raw: "'".repeat(token.length) }));
    }
    line = [];
  };
  for (const token of tokens) {
    if (token.type === "quote") line.push(token);
    if (token.type === "newline") finish();
  }
  finish();
}

/** Pairs each opening tag with its closing one. Tags without a partner, or with nothing between them, are shown as they are. */
function markUnpairedTags(tokens) {
  const open = [];
  for (const token of tokens) {
    if (token.type === "open") open.push(token);
    if (token.type !== "close") continue;
    let at = open.length - 1;
    while (at >= 0 && open[at].name !== token.name) at--;
    if (at === -1) continue;
    open.splice(at + 1);
    const opening = open.pop();
    opening.partner = token;
    token.partner = opening;
  }
  // (such as <span id="S1"></span>, which GEDCOM imports use as a place to link to)
  tokens.forEach((token, at) => {
    if (token.type === "open" && token.partner && tokens[at + 1] === token.partner) token.partner = tokens[at + 1].partner = null;
    if ((token.type === "open" || token.type === "close") && !token.partner) Object.assign(token, { type: "atom", kind: "tag" });
  });
}

// In [[ ]], which is for WikiTree pages. WikiTree reads [[https://example.com 1888]] as a web link with [ ] around it.
const WEB_ADDRESS = /^\s*(?:https?:)?\/\/\S/i;

/** A web address in [[ ]] whose words were changed: the address, and how much of the words is only the address again. */
function readWebAddress(target, text) {
  const [, address] = target.match(/^\s*(\S+)/);
  const [again] = target.match(/^\s*\S+\s+/) || [""];
  return { address, again: again && text?.startsWith(again) && text.length > again.length ? again.length : 0 };
}

function readLinkToken(token, options) {
  if (token.external) {
    const [, target, space, label] = token.raw.match(/^\[(\S+?)(?:(\s+)([\s\S]*))?\]$/) || [];
    if (!label || space !== " ") return null;
    return { target, label, piped: true };
  }
  const inside = token.raw.slice(2, -2);
  const pipe = inside.indexOf("|");
  if (pipe === -1) return { target: inside, label: inside, piped: false };
  const label = inside.slice(pipe + 1);
  // A line break in a link's text, or no text at all, isn't something the editor writes itself
  if (!label.trim() || label.includes("\n") || !options) return null;
  return { target: inside.slice(0, pipe), label, piped: true };
}

/** What this many apostrophes switch on or off. */
export const stylesOfQuotes = (length) => [length !== 3 && "em", length !== 2 && "strong"].filter(Boolean);

function parseInline(text, options) {
  const tokens = tokenize(text, options);
  markUnclosedQuotes(tokens, options);
  markUnpairedTags(tokens);
  const result = [];
  const html = [];
  let em = false;
  let strong = false;
  const currentMarks = () => {
    let set = html.reduce((all, mark) => mark.addToSet(all), []);
    if (em) set = marks.em.create().addToSet(set);
    if (strong) set = marks.strong.create().addToSet(set);
    return set;
  };
  const atom = (token) => nodes.wiki_inline.create({ kind: token.kind, raw: token.raw }, null, currentMarks());

  for (const token of tokens) {
    if (token.type === "text") result.push(schema.text(token.text, currentMarks()));
    else if (token.type === "atom") result.push(atom(token));
    else if (token.type === "quote") {
      if (token.length !== 3) em = !em;
      if (token.length !== 2) strong = !strong;
    } else if (token.type === "newline") {
      em = strong = false;
      result.push(nodes.soft_break.create(null, null, currentMarks()));
    } else if (token.type === "open") {
      html.push(marks.html.create({ tag: token.name, open: token.raw, close: token.partner.raw }));
    } else if (token.type === "close") html.pop();
    else {
      const link = readLinkToken(token, options);
      if (!link) {
        result.push(atom({ kind: token.external ? "external" : "link", raw: token.raw }));
        continue;
      }
      const label = link.piped ? parseInline(link.label, { ...options, links: false }) : [schema.text(link.label)];
      const inside = ["em", "strong"].filter(
        (name) => label.length && label.every((node) => node.marks.some((mark) => mark.type.name === name))
      );
      const insideTags = label.length ? htmlOf(label[0]).filter((mark) => label.every((node) => mark.isInSet(node.marks))) : [];
      const linkMark = marks.link.create({
        target: link.target,
        external: Boolean(token.external),
        piped: token.external || (link.piped && (link.label === link.target || WEB_ADDRESS.test(link.target))),
        inside: inside.join(" "),
        insideTags: insideTags.map((mark) => mark.attrs.open).join("\n"),
      });
      for (const node of label) {
        const all = node.marks.reduce((set, mark) => mark.addToSet(set), currentMarks());
        result.push(node.mark(linkMark.addToSet(all)));
      }
    }
  }
  return result;
}

const hasMark = (node, name) => node.marks.some((mark) => mark.type.name === name);
const linkOf = (node) => node.marks.find((mark) => mark.type.name === "link");
const htmlOf = (node) => node.marks.filter((mark) => mark.type.name === "html");

function styleOf(node) {
  const isBreak = node.type === nodes.soft_break;
  return { em: !isBreak && hasMark(node, "em"), strong: !isBreak && hasMark(node, "strong"), html: htmlOf(node) };
}

const PLAIN = { em: false, strong: false, html: [] };

/* ---------- Apostrophes and tags that are still open ---------- */

const CLOSED_AS = { ref: "</ref>", nowiki: "</nowiki>", "!--": "-->" };

/** The end of a tag: </ref>, and --> for <!--. */
export const closingOf = (name) => CLOSED_AS[name] || `</${name}>`;

/**
 * What typed apostrophes or an opening tag start, as [{name, tag, mark}]. <ref>, <nowiki> and <!-- hold text of their own
 * instead of changing how it looks, so they have isHolder and no mark.
 */
export function openedBy(raw) {
  if (raw.startsWith("'")) return stylesOfQuotes(raw.length).map((name) => ({ name, tag: "'", mark: marks[name].create() }));
  const tag = raw.match(/^<(!--|\w+)/)[1].toLowerCase();
  if (CLOSED_AS[tag]) return [{ name: tag, tag, isHolder: true }];
  const style = /^<\w+\s*>$/.test(raw) && APOSTROPHES[tag];
  if (style) return [{ name: style.name, tag, mark: style.create() }];
  return [{ name: tag, tag, mark: marks.html.create({ tag, open: raw, close: closingOf(tag) }) }];
}

const isUnclosed = (node) => node.attrs.kind === "unclosed";
const HOLDER_OF = { comment: "!--", "!--": "!--", nowiki: "nowiki" };

/**
 * What's open along some text: apostrophes and tags that were typed and not closed yet (see typedApostrophes.js and
 * typedTags.js). They all end with the line, and a source also ends where the next one is, as there can't be one in another.
 * @returns {{before: Array[], on: Array[], end: Array}} what's open just before each node, on it, and after them all,
 *   outermost first
 */
export function readOpen(children) {
  let open = [];
  const [before, on] = [[], []];
  children.forEach((node, index) => {
    before.push(open);
    const opened = isUnclosed(node) ? openedBy(node.attrs.raw).map((one) => ({ ...one, index })) : [];
    const holder = open.findIndex(({ isHolder }) => isHolder);
    if (node.type === nodes.soft_break) open = [];
    else if (holder !== -1 && [node.attrs.kind, opened[0]?.name].some((name) => name === "ref" || (name && HOLDER_OF[name] === open[holder].name))) {
      open = open.slice(0, holder);
    }
    on.push(open);
    open = [...open, ...opened];
  });
  return { before, on, end: open };
}

/** Only what's inside the innermost <ref> or other holder counts there: bold around a source isn't in it. */
export const stylesIn = (open) => open.slice(open.map(({ isHolder }) => Boolean(isHolder)).lastIndexOf(true) + 1);

/** The marks that all of these have. */
export const sharedMarks = (children) => (children.length ? children[0].marks.filter((mark) => children.every((node) => mark.isInSet(node.marks))) : []);

export const withoutMarks = (children, set) => children.map((node) => node.mark(node.marks.filter((mark) => !mark.isInSet(set))));

/** A source, hidden note or <nowiki> from its opening tag and what's in it, or null when that's nothing. */
export function closeHolder(raw, outside, children) {
  const [{ name }] = openedBy(raw);
  const around = sharedMarks(children).filter((mark) => mark.isInSet(outside));
  const text = writeInline(withoutMarks(children, around));
  if (!text.trim()) return null;
  return nodes.wiki_inline.create({ kind: name === "!--" ? "comment" : name, raw: raw + text + closingOf(name) }, null, outside);
}

/** Whatever was typed and never closed is written closed, where it's shown to end. */
function closeAtLineEnd(children) {
  if (!children.some(isUnclosed)) return children;
  const { on } = readOpen(children);
  const closed = [];
  for (let at = 0; at < children.length; at++) {
    let node = children[at];
    const styles = on[at];
    if (isUnclosed(node)) {
      if (!openedBy(node.attrs.raw)[0].isHolder) continue;
      const from = at;
      while (on[at + 1]?.some(({ index }) => index === from)) at++;
      node = closeHolder(node.attrs.raw, node.marks, children.slice(from + 1, at + 1));
      if (!node) continue;
    }
    const outer = styles.reduce((set, { mark }) => mark.addToSet(set), []);
    closed.push(node.mark(node.marks.reduce((set, mark) => mark.addToSet(set), outer)));
  }
  return closed;
}

/** Writes text, bold, italics, links and tags as wikitext. */
export function writeInline(content, { quotesOutside = false, escapePipes = false, oneLine = false } = {}) {
  let children = [];
  content.forEach((node) => children.push(node));
  children = closeAtLineEnd(children);
  let out = "";
  let state = PLAIN;

  const addQuotes = (to, following) => {
    const length = (state.em === to.em ? 0 : 2) + (state.strong === to.strong ? 0 : 3);
    if (!length) return;
    // An apostrophe next to these would be counted with them: l''amour'' written after l' and so on
    const before = out.endsWith("'") && !out.endsWith("''");
    if (before && length === 2) out = `${out.slice(0, -1)}&#39;`;
    out += "'".repeat(length);
    if (following?.startsWith("'") && !following.startsWith("''")) out += "<nowiki/>";
  };
  const changeTo = (to, following = "") => {
    let same = 0;
    while (same < state.html.length && same < to.html.length && state.html[same].eq(to.html[same])) same++;
    const closing = state.html
      .slice(same)
      .reverse()
      .map((mark) => mark.attrs.close)
      .join("");
    const opening = to.html
      .slice(same)
      .map((mark) => mark.attrs.open)
      .join("");
    const starts = (to.em && !state.em) || (to.strong && !state.strong);
    if (quotesOutside) {
      out += closing;
      addQuotes(to, opening || following);
      out += opening;
    } else if (starts) {
      out += closing + opening;
      addQuotes(to, following);
    } else {
      addQuotes(to, closing || opening || following);
      out += closing + opening;
    }
    state = to;
  };
  const write = (node, next) => {
    if (node.isText) out += escapePipes ? node.text.replace(/\|/g, "&#124;") : node.text;
    else if (node.type === nodes.soft_break) out += oneLine ? " " : "\n";
    else out += node.attrs.raw;
    return next;
  };
  const startOf = (node) => (node.isText ? node.text : "");

  for (let i = 0; i < children.length; ) {
    const link = linkOf(children[i]);
    if (!link) {
      changeTo(styleOf(children[i]), startOf(children[i]));
      write(children[i]);
      i++;
      continue;
    }
    const run = [];
    while (i < children.length && linkOf(children[i])?.eq(link)) run.push(children[i++]);
    const inside = link.attrs.inside.split(" ");
    const insideTags = link.attrs.insideTags.split("\n");
    const styles = run.map(styleOf);
    const outer = {
      em: !inside.includes("em") && styles.every((style) => style.em),
      strong: !inside.includes("strong") && styles.every((style) => style.strong),
      html: styles[0].html.filter((mark) => !insideTags.includes(mark.attrs.open) && styles.every((style) => style.html.some((other) => other.eq(mark)))),
    };
    changeTo(outer);
    const text = run.every((node) => node.isText) ? run.map((node) => node.text).join("") : null;
    const { target, external, piped } = link.attrs;
    const plain = text === target && styles.every((style) => ["em", "strong"].every((name) => style[name] === outer[name]));
    if (plain && !piped && !external) {
      out += `[[${target}]]`;
      continue;
    }
    if (external && plain && !piped) {
      out += target;
      continue;
    }
    // [[address|words]] would be a broken link, so once its words are changed it's written as the web link it was meant to be
    const web = !external && !piped && WEB_ADDRESS.test(target) ? readWebAddress(target, text) : null;
    let skip = web?.again || 0;
    out += external || web ? `[${web ? web.address : target} ` : `[[${target}|`;
    run.forEach((node, index) => {
      const skipped = Math.min(skip, node.isText ? node.nodeSize : 0);
      skip -= skipped;
      if (skipped && skipped === node.nodeSize) return;
      const rest = skipped ? node.cut(skipped) : node;
      changeTo(styles[index], startOf(rest));
      write(rest);
    });
    changeTo(outer);
    out += external || web ? "]" : "]]";
  }
  changeTo(PLAIN);
  return out;
}

// Text that would turn into something else at the start of a line (but not lines inside a source or template)
function escapeLineStarts(text, firstLineToo, inCell) {
  return splitLines(text)
    .map(({ start: from, end }, index) => {
      const line = text.slice(from, end);
      if (!index && !firstLineToo) return line;
      const trimmed = line.replace(/^[ \t]+/, "");
      const start = trimmed.match(inCell ? /^(?:[*#:;|!]|-{4}|\{\|)/ : /^(?:[*#:;]|-{4}|\{\|)/);
      if (start) return `<nowiki>${start[0]}</nowiki>${trimmed.slice(start[0].length)}`;
      return /^=.*=\s*$/.test(trimmed) ? `<nowiki>=</nowiki>${trimmed.slice(1)}` : trimmed;
    })
    .join("\n");
}

/* ---------- Blocks ---------- */

// WikiTree takes colons in front of a table (::{|), but not colons and a space (:: {|)
const TABLE_START = /^\s*:*\{\|/;

function writeText(node, settings, cell) {
  const { attrs } = node;
  const options = {
    quotesOutside: settings.quotesOutside,
    escapePipes: Boolean(cell?.escapePipes),
    oneLine: node.type !== nodes.paragraph,
  };
  const text = writeInline(node.content, options);
  if (node.type === nodes.heading) {
    const line = text.trim();
    return line && `${"=".repeat(attrs.level)}${attrs.before}${line}${attrs.after}${"=".repeat(attrs.level)}`;
  }
  if (node.type === nodes.list_item) {
    return text.trim() ? `${attrs.marker}${attrs.space}${text.replace(/\s+$/, "")}` : "";
  }
  return escapeLineStarts(text.replace(/^[ \t\n]+|\s+$/g, ""), !cell?.first, Boolean(cell));
}

// Ways of reading text, from the one that shows most as formatting to the one that shows least
const READINGS = [
  { links: true, tags: true, quotes: true },
  { links: true, tags: true, quotes: true, quotesOutside: true },
  { links: true, tags: false, quotes: true },
  { links: false, tags: false, quotes: true },
  { links: false, tags: false, quotes: false },
];

function rawBlock(origins, raw, kind = "raw") {
  return origins.add(nodes.wiki_block.create({ id: origins.nextId++, kind, raw }), raw);
}

/**
 * The text with '' and ''' closed at the end of each line that leaves them open, which is where WikiTree ends them.
 * Null if there are none, or if they look like a mistake, which is shown as it is: a closing one without its opening one
 * ("saw Ann'' there"), or both '' and ''' left open.
 */
function closeQuotes(text) {
  let isChanged = false;
  let line = "";
  let open = {}; // em, strong: whether what opened it looks as if it opens something
  let isOdd = false;
  let out = "";
  const tokens = tokenize(text, READINGS[0]);
  const rawOf = (token) => token?.raw ?? token?.text ?? "";
  const finish = () => {
    const names = Object.keys(open);
    if (names.length && !isOdd) {
      const isSure = names.every((name) => open[name].isOpening) && (names.length === 1 || open.em === open.strong);
      if (!isSure) return false;
      const words = line.trimEnd();
      // (an apostrophe at the end would be counted with these, and the end of '''bold''' is meant to be)
      const safe = /(^|[^'])'$/.test(words) ? `${words.slice(0, -1)}&#39;` : words;
      line = safe + "'".repeat((open.em ? 2 : 0) + (open.strong ? 3 : 0)) + line.slice(words.length);
      isChanged = true;
    } else if (names.length) return false;
    out += line;
    line = "";
    open = {};
    isOdd = false;
    return true;
  };
  for (const [index, token] of tokens.entries()) {
    if (token.type === "newline") {
      if (!finish()) return null;
      out += "\n";
    } else if (token.type === "quote") {
      const next = tokens[index + 1];
      const isAfterWord = /\S$/.test(rawOf(tokens[index - 1])) && tokens[index - 1].type !== "atom";
      const isBeforeWord = Boolean(next) && next.type !== "newline" && (next.type !== "text" || /^[^\s.,;:!?)\]]/.test(next.text));
      const hasMore = Boolean(next) && next.type !== "newline";
      const opener = { isOpening: hasMore && (isBeforeWord || !isAfterWord) };
      for (const name of stylesOfQuotes(token.length)) {
        if (open[name]) delete open[name];
        else open[name] = opener;
      }
      line += "'".repeat(token.length);
    } else {
      // Apostrophes that a link's words leave open would be counted with the line's
      if (token.type === "link" && (token.raw.match(/'{2,}/g) || []).length % 2) isOdd = true;
      line += rawOf(token);
    }
  }
  return finish() && isChanged ? out : null;
}

/** Reads a line or paragraph as `type`, in the first way that gives the same wikitext when it's written again. */
function readText(origins, type, attrs, text, raw, cell) {
  const id = origins.nextId++;
  const closed = closeQuotes(text);
  if (closed) {
    // It's shown as WikiTree shows it, goes back as it was if nobody changes it, and is written closed if someone does
    const expected = raw.slice(0, raw.lastIndexOf(text)) + closed + raw.slice(raw.lastIndexOf(text) + text.length);
    for (const reading of READINGS.filter(({ tags }) => tags)) {
      const node = type.create({ ...attrs, id }, Fragment.from(parseInline(closed, reading)));
      if (writeText(node, reading, cell) === expected) return origins.add(node, raw, { quotesOutside: reading.quotesOutside });
    }
  }
  for (const reading of READINGS) {
    const node = type.create({ ...attrs, id }, Fragment.from(parseInline(text, reading)));
    if (writeText(node, reading, cell) === raw) return origins.add(node, raw, { quotesOutside: reading.quotesOutside });
  }
  return rawBlock(origins, raw);
}

function readHeading(origins, line) {
  const heading = line.match(HEADING);
  if (!heading) return null;
  const inside = line.slice(heading[1].length, -heading[1].length);
  const text = inside.trim();
  if (!text || /^=|=$/.test(text)) return null;
  const at = inside.indexOf(text);
  const attrs = { level: heading[1].length, before: inside.slice(0, at), after: inside.slice(at + text.length) };
  return readText(origins, nodes.heading, attrs, text, line);
}

const BLOCK_KINDS = new Set([
  ...["template", "category", "comment", "references", "image", "gallery", "pre", "nowiki", "math", "magic", "tag"],
]);

/** Reads wikitext as blocks. `cell` is set for the text of a table cell: {first, escapePipes}. */
function readBlocks(origins, text, container, cell) {
  const blocks = [];
  let last = null;
  let lastEnd = 0;
  let startGap = "";
  const add = (block, start, end) => {
    const gap = text.slice(lastEnd, start);
    if (last) origins.gaps.set(block.attrs.id, { gap, after: last.type });
    else startGap = gap;
    blocks.push(block);
    last = block;
    lastEnd = end;
  };
  const trimEnd = (start, end) => start + text.slice(start, end).replace(/\s+$/, "").length;

  const lines = splitLines(text);
  for (let i = 0; i < lines.length; ) {
    const { start, end } = lines[i];
    const lineEnd = trimEnd(start, end);
    const line = text.slice(start, lineEnd);
    const firstInCell = cell?.first && i === 0;
    if (!line.trim()) {
      i++;
      continue;
    }
    if (!firstInCell) {
      if (!cell && TABLE_START.test(line)) {
        const table = readTable(origins, text, lines, i);
        add(table.block, table.start, table.end);
        i = table.next;
        continue;
      }
      const inner = start + line.match(/^\s*/)[0].length;
      const construct = onlyConstruct(text.slice(inner, lineEnd));
      if (construct && BLOCK_KINDS.has(construct.kind)) {
        add(rawBlock(origins, text.slice(inner, lineEnd), construct.kind), inner, lineEnd);
        i++;
        continue;
      }
      if (/^-{4,}$/.test(line)) {
        add(rawBlock(origins, line, "line"), start, lineEnd);
        i++;
        continue;
      }
      const list = line.match(LIST_LINE);
      if (list) {
        const attrs = { marker: list[1], space: list[2] };
        const rest = line.slice(list[0].length);
        const item = rest
          ? readText(origins, nodes.list_item, attrs, rest, line, cell && { ...cell, first: false })
          : origins.add(nodes.list_item.create({ ...attrs, id: origins.nextId++ }), line);
        add(item, start, lineEnd);
        i++;
        continue;
      }
      if (line[0] === "=") {
        const heading = readHeading(origins, line);
        add(heading || rawBlock(origins, line), start, lineEnd);
        i++;
        continue;
      }
      if (/^\s/.test(line)) {
        // Lines starting with a space are shown as typed, in a box
        let to = i;
        while (to + 1 < lines.length && /^[ \t]+\S/.test(text.slice(lines[to + 1].start, lines[to + 1].end))) {
          const next = text.slice(lines[to + 1].start, lines[to + 1].end).trim();
          if (onlyConstruct(next) || TABLE_START.test(next)) break;
          to++;
        }
        const blockEnd = trimEnd(start, lines[to].end);
        add(rawBlock(origins, text.slice(start, blockEnd), "typed"), start, blockEnd);
        i = to + 1;
        continue;
      }
    }
    // A paragraph: this line and those after it, up to an empty line or something else
    let to = i;
    while (to + 1 < lines.length) {
      const next = text.slice(lines[to + 1].start, lines[to + 1].end).replace(/\s+$/, "");
      if (!next || /^(?:[*#:;=\s]|-{4,}$|\{\|)/.test(next)) break;
      const alone = onlyConstruct(next);
      if (alone && BLOCK_KINDS.has(alone.kind)) break;
      to++;
    }
    const blockEnd = trimEnd(start, lines[to].end);
    const raw = text.slice(start, blockEnd);
    add(readText(origins, nodes.paragraph, {}, raw, raw, cell && { ...cell, first: Boolean(firstInCell) }), start, blockEnd);
    i = to + 1;
  }
  origins.ends.set(container, { start: startGap, end: text.slice(lastEnd) });
  return blocks;
}

/* ---------- Tables ---------- */

const JOINED_CELLS = /\|\||!!/;

/** Splits a line of cells into the raw text of each: "| a || b" is ["| a ", "|| b"]. */
function splitCells(line) {
  const isHeader = line.trimStart()[0] === "!";
  const cells = [];
  let from = 0;
  eachPiece(line, (construct, start, end) => {
    if (construct) return;
    for (let at = start; at < end - 1; at++) {
      const pair = line.slice(at, at + 2);
      if (at > from && (pair === "||" || (isHeader && pair === "!!"))) {
        cells.push(line.slice(from, at));
        from = at;
        at++;
      }
    }
  });
  cells.push(line.slice(from));
  return cells.map((raw) => ({ raw, isHeader }));
}

function readCell(origins, { raw, isHeader }) {
  const mark = raw.match(/^\s*(?:\|\||!!|\||!)/)[0];
  const body = raw.slice(mark.length);
  const parts = splitOutside(body, "|", 2);
  const hasAttributes = parts.length === 2;
  if (hasAttributes && !ONLY_ATTRIBUTES.test(parts[0])) return null;
  const attributes = hasAttributes ? parts[0] : "";
  const rest = hasAttributes ? parts[1] : body;
  const text = rest.trim();
  const at = text ? rest.indexOf(text) : 0;
  // Spaces at the start of a line matter, but only after the first line
  const before = rest.slice(0, at);
  const cell = { first: !before.includes("\n"), escapePipes: !hasAttributes };
  const id = origins.nextId++;
  const blocks = text ? readBlocks(origins, text, id, cell) : [nodes.paragraph.create()];
  const type = isHeader ? nodes.table_header : nodes.table_cell;
  const span = (name) => Math.max(1, Number.parseInt(getAttribute(attributes, name), 10) || 1);
  const node = type.create({ id, attributes, colspan: span("colspan"), rowspan: span("rowspan") }, blocks);
  const lead = mark + (hasAttributes ? `${parts[0]}|` : "") + before;
  return origins.add(node, raw, { lead, text, tail: text ? rest.slice(at + text.length) : "", cell });
}

/** Reads the table starting at lines[first], or keeps it whole when any of it isn't certain. */
function readTable(origins, text, lines, first) {
  const start = lines[first].start + text.slice(lines[first].start, lines[first].end).match(/^\s*/)[0].length;
  let last = first;
  let depth = 0;
  let nested = false;
  for (; last < lines.length; last++) {
    const line = text.slice(lines[last].start, lines[last].end).trim();
    if (TABLE_START.test(line)) nested = ++depth > 1 || nested;
    else if (line.startsWith("|}") && !line.startsWith("|}}") && !--depth) break;
  }
  if (last === lines.length) {
    const end = start + text.slice(start).replace(/\s+$/, "").length;
    return { block: rawBlock(origins, text.slice(start, end), "table"), start, end, next: lines.length };
  }
  const end = text.indexOf("|}", lines[last].start) + 2;
  const raw = text.slice(start, end);
  const closing = text.slice(end, lines[last].end).trim();
  const lineEnd = lines[last].end;
  const whole = closing ? { end: lineEnd, raw: text.slice(start, lineEnd) } : { end, raw };
  const node = !nested && !closing ? readTableParts(origins, raw) : null;
  return { block: node || rawBlock(origins, whole.raw, "table"), start, end: whole.end, next: last + 1 };
}

const isJoined = (cells) => cells.some(({ raw }) => /^(?:\|\||!!)/.test(raw));

/** Whether most of a table's rows have their cells on one line. Rows of one cell don't say, and lines are the usual. */
function hasJoinedRows(rows) {
  const telling = rows.filter(({ raws }) => raws.length > 1);
  return telling.filter(({ raws }) => isJoined(raws)).length * 2 >= telling.length;
}

function readTableParts(origins, raw) {
  const lines = splitLines(raw).map(({ start, end }) => raw.slice(start, end + 1));
  const table = { open: lines[0], caption: "", close: "" };
  const rows = [];
  let part = "open";
  let pendingLine = "";
  const newRow = () => {
    const row = { line: pendingLine, cells: [], raws: [] };
    pendingLine = "";
    rows.push(row);
    return row;
  };
  let row = null;
  for (const line of lines.slice(1, -1)) {
    const trimmed = line.trimStart();
    if (trimmed.startsWith("|-")) {
      pendingLine += line;
      row = null;
      part = "line";
    } else if (trimmed.startsWith("|+")) {
      if (rows.length || pendingLine || table.caption) return null;
      table.caption = line;
      part = "caption";
    } else if (trimmed[0] === "|" || trimmed[0] === "!") {
      row = row || newRow();
      row.raws.push(...splitCells(line));
      part = "cell";
    } else if (part === "cell") row.raws[row.raws.length - 1].raw += line;
    else if (part === "caption") table.caption += line;
    else if (line.trim()) return null;
    else if (part === "line") pendingLine += line;
    else table.open += line;
  }
  table.close = pendingLine + lines[lines.length - 1];
  if (!rows.length || lines.length < 2) return null;
  table.joined = hasJoinedRows(rows);

  const tableId = origins.nextId++;
  const rowNodes = [];
  for (const { line, raws } of rows) {
    const cells = raws.map((cell) => readCell(origins, cell));
    if (cells.includes(null)) return null;
    const id = origins.nextId++;
    const rowRaw = line + raws.map((cell) => cell.raw).join("");
    rowNodes.push({ id, line, cells, raw: rowRaw });
  }
  const build = () => {
    const built = rowNodes.map(({ id, line, cells }) => nodes.table_row.create({ id, line }, cells));
    return nodes.table.create({ id: tableId, ...table }, built);
  };
  let node = build();
  let { problems } = TableMap.get(node);
  if (problems?.some((problem) => problem.type !== "missing")) return null;
  if (problems) {
    // Rows with fewer cells than the rest: even them up on screen, without writing anything for it
    for (const { row: index, n } of problems) {
      for (let i = 0; i < n; i++) {
        const cell = nodes.table_cell.createAndFill({ id: origins.nextId++, missing: true });
        rowNodes[index].cells.push(origins.add(cell, "", { lead: "", text: "", tail: "" }));
      }
    }
    node = build();
    problems = TableMap.get(node).problems;
    if (problems) return null;
  }
  node.forEach((rowNode, offset, index) => {
    const { raws } = rows[index];
    const joined = raws.length > 1 ? isJoined(raws) : table.joined;
    origins.add(rowNode, rowNodes[index].raw, { joined, cells: rowNodes[index].cells.map((cell) => cell.attrs.id) });
  });
  return origins.add(node, raw);
}

const isEmptyCell = (node) => !node.textContent.trim() && node.content.content.every((block) => !block.childCount && !block.isAtom);

function cellAttributes(node) {
  let { attributes } = node.attrs;
  for (const name of ["colspan", "rowspan"]) {
    const written = Math.max(1, Number.parseInt(getAttribute(attributes, name), 10) || 1);
    if (written === node.attrs[name]) continue;
    attributes = removeAttributes(attributes, [name]);
    if (node.attrs[name] > 1) attributes = `${attributes} ${name}="${node.attrs[name]}"`.trim();
  }
  return attributes;
}

function cellText(origins, node, escapePipes) {
  if (isEmptyCell(node)) return { text: "", first: true };
  const first = node.firstChild.type === nodes.paragraph;
  return { text: writeBlocks(origins, node, node.attrs.id, { first, escapePipes }), first };
}

/** A cell that is still in its place in its row: only its text, or its attributes, can be different. */
function writeCellInPlace(origins, node, origin) {
  if (origin.node.eq(node)) return origin.raw;
  const isHeader = node.type === nodes.table_header;
  const sameAttributes = cellAttributes(node) === origin.node.attrs.attributes && node.type === origin.node.type;
  if (!sameAttributes || !origin.lead) return null;
  const { text, first } = cellText(origins, node, origin.cell.escapePipes);
  let { lead, tail } = origin;
  if (!origin.text) {
    // It was empty: put the text after a space, and keep the line break after it
    tail = (origin.raw.slice(origin.lead.length).match(/\s*$/) || [""])[0];
    if (!/\s$/.test(lead)) lead += " ";
    if (lead.includes("\n")) lead = lead.replace(/\s*\n[\s\S]*$/, " ");
    if (!tail && /\n$/.test(origin.raw)) tail = "\n";
  }
  if (!first && !/\n$/.test(lead)) lead = `${lead.replace(/[ \t]+$/, "")}\n`;
  // More lines than one can't be followed by || on the same line
  if (/\n/.test(text) && !/\n/.test(tail) && !isHeader) return null;
  return lead + text + tail;
}

function writeRow(origins, node, index, tableJoined) {
  const origin = origins.blocks.get(node.attrs.id);
  if (origin && origin.node.eq(node) && (index === 0 || origin.node.attrs.line)) return origin.raw;
  let line = node.attrs.line;
  if (!line && index > 0) line = "|-\n";
  const cells = [];
  node.forEach((cell) => cells.push(cell));
  const samePlaces = origin?.cells && cells.map((cell) => cell.attrs.id).join() === origin.cells.join();
  if (samePlaces) {
    const written = cells.map((cell) => writeCellInPlace(origins, cell, origins.blocks.get(cell.attrs.id)));
    if (!written.includes(null)) return line + written.join("");
  }
  let kept = cells;
  while (kept.length && kept[kept.length - 1].attrs.missing && isEmptyCell(kept[kept.length - 1])) kept = kept.slice(0, -1);
  const parts = kept.map((cell) => {
    const cellOrigin = origins.blocks.get(cell.attrs.id);
    const attributes = cellAttributes(cell).trim();
    // Text that had its own | was safe only because the cell had attributes
    const keep = cellOrigin && cellOrigin.node.content.eq(cell.content) && (attributes || cellOrigin.cell?.escapePipes);
    const written = keep ? { text: cellOrigin.text, first: cellOrigin.cell.first } : cellText(origins, cell, !attributes);
    return { ...written, attributes, isHeader: cell.type === nodes.table_header };
  });
  const joined =
    (origin?.joined ?? tableJoined) && parts.every(({ text, first }) => first && !text.includes("\n") && !JOINED_CELLS.test(text));
  let out = line;
  parts.forEach(({ text, first, attributes, isHeader }, at) => {
    const mark = isHeader ? "!" : "|";
    const join = joined && at > 0 && parts[at - 1].isHeader === isHeader;
    if (at) out += join ? ` ${mark}` : "\n";
    out += mark + (attributes ? ` ${attributes} |` : "") + (first ? " " : "\n") + text;
  });
  return parts.length ? `${out}\n` : out;
}

function writeTable(origins, node) {
  let out = node.attrs.open + node.attrs.caption;
  node.forEach((row, offset, index) => {
    if (row.childCount) out += writeRow(origins, row, index, node.attrs.joined);
    if (!out.endsWith("\n")) out += "\n";
  });
  return out + node.attrs.close;
}

/* ---------- Writing it all ---------- */

function writeBlock(origins, node, cell) {
  const origin = origins.unchanged(node);
  if (origin) return origin.raw;
  if (node.type === nodes.wiki_block) return node.attrs.raw.trimEnd();
  if (node.type === nodes.table) return writeTable(origins, node);
  return writeText(node, { quotesOutside: origins.blocks.get(node.attrs.id)?.quotesOutside }, cell);
}

/** What goes between two blocks that weren't next to each other before. */
function usualGap(before, after) {
  const names = [before.type.name, after.type.name];
  if (names[0] === "heading") return "\n";
  if (names[1] === "heading") return names[0] === "wiki_block" && before.attrs.kind !== "references" ? "\n" : "\n\n"; // (categories and boxes sit right above it)
  if (names[0] === "paragraph" && names[1] === "paragraph") return "\n\n";
  return "\n";
}

/** What was between a block and the one before it, or null when it's the usual for them because they weren't together before. */
function knownGap(origins, last, node) {
  const known = origins.gaps.get(node.attrs.id);
  return known?.after === last.type && origins.blocks.get(node.attrs.id).node.type === node.type ? known.gap : null;
}

/** Whether there's an empty line between a block and the one before it, for those that don't need one. */
export const hasEmptyLineBetween = (origins, last, node) => /\n[ \t]*\n/.test(knownGap(origins, last, node) || "");

/**
 * How many blank lines the profile has between a block and the one before it, besides the usual space. One empty line in
 * the wikitext makes none; every two make one.
 */
export function blankLinesBetween(origins, last, node) {
  if ([last, node].some(({ attrs }) => attrs.kind === "category")) return 0;
  const lines = (knownGap(origins, last, node) || "").split("\n").length - 2;
  return Math.max(0, Math.floor(lines / 2));
}

function writeBlocks(origins, parent, container = "", cell = null) {
  const ends = (container === "" ? origins.endsOf(parent) : origins.ends.get(container)) || { start: "", end: "" };
  let out = "";
  let last = null;
  parent.forEach((node) => {
    const raw = writeBlock(origins, node, cell && { ...cell, first: cell.first && !last });
    if (!raw) return;
    const gap = last ? knownGap(origins, last, node) ?? usualGap(last, node) : ends.start;
    out += gap + raw;
    last = node;
  });
  // Whatever ended the wikitext still ends it
  return out + ends.end;
}

/**
 * Reads wikitext for the editor.
 * @param {Origins} origins what's known of the text the editor already has, when this is to take its place
 * @returns {{doc: Node, origins: Origins, exact: boolean}} exact is whether it goes back exactly as it was
 */
export function readWikitext(text, origins = new Origins()) {
  const first = origins.nextId;
  const blocks = readBlocks(origins, text, "", null);
  origins.readings.push({ first, ends: origins.ends.get("") });
  const doc = nodes.doc.create(null, blocks.length ? blocks : [nodes.paragraph.create()]);
  const exact = !text.includes("\r") && writeWikitext(doc, origins) === text;
  return { doc, origins, exact };
}

/** The document as wikitext. */
export function writeWikitext(doc, origins = new Origins()) {
  return writeBlocks(origins, doc);
}

/* ---------- Apostrophes instead of tags ---------- */

const APOSTROPHES = { i: marks.em, em: marks.em, b: marks.strong, strong: marks.strong };
const HAS_TAG = /<(?:i|em|b|strong)\s*>/i;
const TAG_PAIR = /(^|[^'])<(i|em|b|strong)\s*>([^<>'\n]+)<\/\2\s*>(?!')/gi;

/** The bold or italics that should be written instead of a tag, or null. A tag with a style of its own does more, so it stays. */
export const apostrophesFor = (mark) => (mark.type === marks.html && /^<\w+\s*>$/.test(mark.attrs.open) && APOSTROPHES[mark.attrs.tag]) || null;

/** The wikitext of a source, template, picture or line that starts with a space, with ''…'' for <i> and '''…''' for <b>. */
export function rawWithApostrophes(raw, kind) {
  if (!raw || !HAS_TAG.test(raw)) return raw;
  if (kind === "ref") {
    // (a space at the start of a source doesn't mean what it does at the start of a line)
    const [, open, content, close] = raw.match(/^(<ref(?:\s[^<>]*)?>\s*)([\s\S]*?)(\s*<\/ref\s*>)$/i) || [];
    const read = content && readWikitext(content);
    return read?.exact ? open + writeWikitext(useApostrophes(EditorState.create({ doc: read.doc }).tr, read).doc, read.origins) + close : raw;
  }
  if (!["template", "image", "typed"].includes(kind) || /<!--|<(?:nowiki|pre)\b/i.test(raw)) return raw;
  return raw.replace(TAG_PAIR, (all, before, tag, text) => {
    const quotes = /^(?:i|em)$/i.test(tag) ? "''" : "'''";
    return before + quotes + text + quotes;
  });
}

/** Tags that open in one line and close in another, which the document has as items of their own: {type, from, to}[] */
function findLongTags(doc) {
  const found = [];
  let open = [];
  doc.descendants((node, pos) => {
    const [, closing, name] = (node.attrs.kind === "tag" && node.attrs.raw.match(/^<(\/?)(i|em|b|strong)\s*>$/i)) || [];
    if (!name) return;
    const type = APOSTROPHES[name.toLowerCase()];
    if (!closing) {
      open.push({ type, name: name.toLowerCase(), from: pos });
      return;
    }
    const at = open.map((other) => other.name).lastIndexOf(name.toLowerCase());
    if (at === -1) return;
    const { from } = open[at];
    open = open.filter((other, index) => index !== at);
    const $from = doc.resolve(from);
    const $to = doc.resolve(pos);
    const depth = $from.sharedDepth(pos);
    const container = $from.node(depth);
    const isNear = $from.depth - depth <= 1 && $to.depth - depth <= 1;
    const between = container.inlineContent ? [] : container.content.content.slice($from.index(depth), $to.index(depth) + 1);
    if (isNear && between.every(({ type: { name: kind }, attrs }) => ["paragraph", "list_item"].includes(kind) || attrs.kind === "tag")) found.push({ type, from, to: pos });
  });
  return found;
}

/** Changes the tags in a transaction's document. longToo: also those that close in a later line than they open in. */
export function useApostrophes(tr, { longToo = true, origins = null } = {}) {
  tr.doc.descendants((node, pos) => {
    const raw = rawWithApostrophes(node.attrs.raw, node.attrs.kind);
    if (raw !== node.attrs.raw) tr.setNodeMarkup(pos, null, { ...node.attrs, raw });
    for (const mark of node.marks) {
      const type = apostrophesFor(mark);
      if (type) tr.removeMark(pos, pos + node.nodeSize, mark).addMark(pos, pos + node.nodeSize, type.create());
    }
  });
  const long = longToo ? findLongTags(tr.doc) : [];
  long.forEach(({ type, from, to }) => tr.addMark(from + 1, to, type.create()));
  long
    .flatMap(({ from, to }) => [from, to])
    .sort((a, b) => b - a)
    .forEach((at) => {
      const { nodeBefore, nodeAfter, parent } = tr.doc.resolve(at);
      tr.delete(at, at + 1);
      if (parent.inlineContent || !origins) return;
      // A tag alone on a line was a block of its own, between two parts of what WikiTree shows as one paragraph
      const next = tr.doc.resolve(at).nodeAfter;
      const isNextLine = (node) => (origins.gaps.get(node.attrs.id)?.gap.match(/\n/g) || []).length === 1;
      if (nodeBefore?.type !== nodes.paragraph || next?.type !== nodes.paragraph || !isNextLine(nodeAfter) || !isNextLine(next)) return;
      tr.delete(at - 1, at + 1).insert(at - 1, nodes.soft_break.create());
    });
  // A line that only had a tag would be an empty line now, which starts a new paragraph
  const extra = [];
  tr.doc.descendants((node, pos, parent, index) => {
    if (node.type !== nodes.soft_break) return;
    const next = index + 1 < parent.childCount ? parent.child(index + 1) : null;
    if (!index || !next || next.type === nodes.soft_break) extra.push(pos);
  });
  extra.reverse().forEach((at) => tr.delete(at, at + 1));
  return tr;
}

/** The document with apostrophes for its bold and italic tags, except in lines that wouldn't come back the same. */
export function withApostrophes(doc, origins) {
  // An apostrophe next to the new ones is written as &#39;, which is read as an item of its own. Spaces can move or go.
  const words = (node) => node.textBetween(0, node.content.size, "", ({ attrs }) => (attrs.raw === "&#39;" ? "'" : "")).replace(/\s+/g, "");
  const isKept = (changed) => {
    const again = readWikitext(writeWikitext(changed, origins));
    return again.exact && words(again.doc) === words(changed);
  };
  const { tr } = EditorState.create({ doc });
  if (!useApostrophes(tr, { origins }).docChanged) return doc;
  if (isKept(tr.doc)) return tr.doc;
  // Leaves out the blocks that don't come back the same on their own, then halves the rest to find any others. Checking
  // the whole text after every block takes a minute on the longest biographies.
  const changes = [];
  useApostrophes(EditorState.create({ doc }).tr, { longToo: false, origins }).doc.forEach((block, offset, index) => {
    if (!block.eq(doc.child(index)) && isKept(doc.copy(Fragment.from(block)))) changes.push({ block, index });
  });
  let result = doc;
  const change = (some) => {
    if (!some.length) return;
    const blocks = result.content.content.slice();
    some.forEach(({ block, index }) => (blocks[index] = block));
    const next = result.copy(Fragment.from(blocks));
    if (isKept(next)) result = next;
    else if (some.length > 1) {
      const middle = some.length >> 1;
      change(some.slice(0, middle));
      change(some.slice(middle));
    }
  };
  change(changes);
  return result;
}

/** Reads wikitext someone pasted or typed, as blocks that aren't tied to anything in the document. */
export function readFragment(text) {
  const { doc, origins } = readWikitext(text.replace(/\r\n?/g, "\n").trim());
  return withoutIds(useApostrophes(EditorState.create({ doc }).tr, { origins }).doc.content);
}

/** Reads a line of wikitext as text with formatting. */
export function readInlineFragment(text) {
  const { content } = readFragment(text);
  const only = content.length === 1 ? content[0] : null;
  if (only?.type === nodes.wiki_block && !/\n/.test(text)) {
    const construct = readConstruct(text.trim(), 0);
    return Fragment.from(nodes.wiki_inline.create({ kind: construct?.kind || "raw", raw: text.trim() }));
  }
  return only?.type === nodes.paragraph ? only.content : null;
}

/** Copies without their ids, for blocks that are new to the document. */
export function withoutIds(content) {
  const copies = [];
  content.forEach((node) => {
    if (!node.isBlock) copies.push(node);
    else copies.push(node.type.create(node.attrs.id === undefined ? node.attrs : { ...node.attrs, id: null }, withoutIds(node.content), node.marks));
  });
  return Fragment.from(copies);
}
