/*
Finds the pieces of wikitext that belong together: comments, sources, templates, links, tags and so on.

No imports and no page code, so the converter's tests can use it as it is.
*/

const TAG_NAMES =
  "abbr|b|big|blockquote|br|center|cite|code|dd|del|div|dl|dt|em|font|h[1-6]|hr|i|includeonly|ins|kbd|li|noinclude|" +
  "nowiki|ol|onlyinclude|p|pre|gallery|math|q|ref|references|s|samp|small|span|strike|strong|sub|sup|table|tbody|td|" +
  "th|thead|tr|tt|u|ul|var";
const TAG = new RegExp(`^<(/?)(${TAG_NAMES})(\\s[^<>]*|/)?>`, "i");
const VERBATIM = /^(?:nowiki|pre|gallery|math)$/;
const MAGIC_WORD = /^__(?:NOTOC|TOC|FORCETOC|NOEDITSECTION|NOINDEX|INDEX|NOGALLERY|NOTITLE)__/i;
const ENTITY = /^&(?:#\d{1,7}|#x[0-9a-f]{1,6}|[a-z][a-z0-9]{1,30});/i;
const EXTERNAL = /^\[(?:(?:https?|ftp):\/\/|\/\/|mailto:)[^\]\n]*\]/i;

/** The end of the {{…}} or [[…]] opening at `at`, or -1 when it's never closed. */
function findPairEnd(text, at, open, close) {
  let depth = 0;
  for (let i = at; i < text.length; ) {
    const other = i !== at && text[i] === "<" ? readVerbatim(text, i) : null;
    if (other) i = other;
    else if (text.startsWith(open, i)) {
      depth++;
      i += open.length;
    } else if (text.startsWith(close, i)) {
      depth--;
      i += close.length;
      if (!depth) return i;
    } else i++;
  }
  return -1;
}

/** The end of a comment, or of a <nowiki>, <pre>, <gallery> or <math> with what's in it; 0 when there's none at `at`. */
function readVerbatim(text, at) {
  if (text.startsWith("<!--", at)) {
    const end = text.indexOf("-->", at + 4);
    return end === -1 ? text.length : end + 3;
  }
  const tag = text.slice(at, at + 400).match(TAG);
  if (!tag || tag[1] || !VERBATIM.test(tag[2].toLowerCase())) return 0;
  if (/\/$/.test(tag[3] || "")) return at + tag[0].length;
  const rest = text.slice(at + tag[0].length);
  const close = rest.match(new RegExp(`</${tag[2]}\\s*>`, "i"));
  return close ? at + tag[0].length + close.index + close[0].length : 0;
}

function readTag(text, at) {
  const tag = text.slice(at, at + 2000).match(TAG);
  if (!tag) return null;
  const name = tag[2].toLowerCase();
  const end = at + tag[0].length;
  const closing = Boolean(tag[1]);
  const selfClosing = /\/$/.test(tag[3] || "");
  if (name === "ref" && !closing) {
    if (selfClosing) return { kind: "ref", end };
    const close = text.slice(end).match(/<\/ref\s*>/i);
    // A <ref> with another <ref> before its </ref> was never closed
    if (close && !/<ref(?:\s[^<>]*)?>/i.test(text.slice(end, end + close.index).replace(/<ref[^<>]*\/>/gi, ""))) {
      return { kind: "ref", end: end + close.index + close[0].length };
    }
  }
  if (name === "references" && !closing) return { kind: "references", end };
  if (name === "br" && !closing) return { kind: "br", end };
  return { kind: "tag", end, name, closing, selfClosing };
}

function readLink(text, at) {
  const end = findPairEnd(text, at, "[[", "]]");
  if (end === -1) return null;
  const inside = text.slice(at + 2, end - 2);
  const target = inside.split("|")[0];
  if (/\n/.test(target) || !target.trim()) return null;
  if (/^\s*(?:image|file)\s*:/i.test(target)) return { kind: "image", end };
  if (inside.includes("[[")) return null;
  if (/^\s*category\s*:/i.test(target)) return { kind: "category", end };
  return { kind: "link", end };
}

/** What starts at `at`: {kind, end, …}, or null when it's only text. */
export function readConstruct(text, at) {
  switch (text[at]) {
    case "<": {
      const verbatim = readVerbatim(text, at);
      if (!verbatim) return readTag(text, at);
      const name = text.slice(at + 1, at + 10).match(/^[a-z]+/i);
      return { kind: text[at + 1] === "!" ? "comment" : name[0].toLowerCase(), end: verbatim };
    }
    case "{": {
      if (text[at + 1] !== "{") return null;
      const end = findPairEnd(text, at, "{{", "}}");
      return end === -1 ? null : { kind: "template", end };
    }
    case "[": {
      if (text[at + 1] === "[") return readLink(text, at);
      const link = text.slice(at, at + 4000).match(EXTERNAL);
      return link ? { kind: "external", end: at + link[0].length } : null;
    }
    case "&": {
      const entity = text.slice(at, at + 40).match(ENTITY);
      return entity ? { kind: "entity", end: at + entity[0].length } : null;
    }
    case "_": {
      const word = text.slice(at, at + 20).match(MAGIC_WORD);
      return word ? { kind: "magic", end: at + word[0].length } : null;
    }
    default:
      return null;
  }
}

/** Calls visit(construct or null, start, end) for each construct and each stretch of text between them, in order. */
export function eachPiece(text, visit) {
  let from = 0;
  for (let at = 0; at < text.length; ) {
    const construct = "<{[&_".includes(text[at]) ? readConstruct(text, at) : null;
    if (construct) {
      if (at > from) visit(null, from, at);
      visit(construct, at, construct.end);
      at = from = construct.end;
    } else at++;
  }
  if (from < text.length) visit(null, from, text.length);
}

/** The text's lines as {start, end}. A line break inside a source, template or comment doesn't end a line. */
export function splitLines(text) {
  const lines = [];
  let start = 0;
  eachPiece(text, (construct, from, to) => {
    if (construct) return;
    for (let at = text.indexOf("\n", from); at !== -1 && at < to; at = text.indexOf("\n", at + 1)) {
      lines.push({ start, end: at });
      start = at + 1;
    }
  });
  lines.push({ start, end: text.length });
  return lines;
}

/** Splits text at each separator that isn't inside a construct. Returns the parts, without the separators. */
export function splitOutside(text, separator, limit = Infinity) {
  const parts = [];
  let start = 0;
  eachPiece(text, (construct, from, to) => {
    if (construct) return;
    for (let at = text.indexOf(separator, from); at !== -1 && at + separator.length <= to; ) {
      if (parts.length + 1 >= limit) return;
      parts.push(text.slice(start, at));
      start = at + separator.length;
      at = text.indexOf(separator, start);
    }
  });
  parts.push(text.slice(start));
  return parts;
}

/** The one construct that the text is, or null when it's anything more, or less, than that. */
export function onlyConstruct(text) {
  const construct = readConstruct(text, 0);
  return construct && construct.end === text.length ? construct : null;
}

/** A source's parts: {name, group, content, selfClosing}. */
export function readRef(raw) {
  const open = raw.match(/^<ref(\s[^<>]*?)?\s*(\/)?>/i) || ["", ""];
  const attribute = (name) => {
    const match = (open[1] || "").match(new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"']+))`, "i"));
    return match ? (match[1] ?? match[2] ?? match[3]).trim() : "";
  };
  return {
    open: open[0],
    name: attribute("name"),
    group: attribute("group"),
    selfClosing: Boolean(open[2]),
    content: open[2] ? "" : raw.slice(open[0].length).replace(/<\/ref\s*>$/i, ""),
  };
}

const quoteName = (name) => (name.includes('"') ? `'${name}'` : `"${name}"`);

/** The source again with a new name or content. What isn't changed stays as it was written. */
export function writeRef(raw, { name, content }) {
  const ref = readRef(raw);
  let open = ref.open || "<ref>";
  if (name !== undefined && name !== ref.name) {
    open = open.replace(/\s+name\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'>/]+)/i, "");
    if (name) open = open.replace(/^<ref/i, (start) => `${start} name=${quoteName(name)}`);
  }
  const text = content === undefined ? ref.content : content;
  if (!text.trim() && name) return open.replace(/\s*\/?>$/, " />");
  open = open.replace(/\s*\/>$/, ">");
  const close = !ref.selfClosing && raw.match(/<\/ref\s*>$/i);
  return `${open}${text}${close ? close[0] : "</ref>"}`;
}
