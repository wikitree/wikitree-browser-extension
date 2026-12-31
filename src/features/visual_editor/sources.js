/* The document's sources: which there are, their numbers, and which ones use another's text by its name. */
import { readRef } from "./wikitextScan";

const REF_IN_WIKITEXT = /<ref(?:\s[^<>]*?)?(?:\/>|>[\s\S]*?<\/ref\s*>)/gi;

/**
 * @returns {{list: object[], at: Map<number, object>}} list has one entry for each numbered source:
 *   {number, name, group, content, uses: [{pos, raw, defines}]}; at leads from a position to its entry
 */
export function collectSources(doc) {
  const list = [];
  const at = new Map();
  const byName = new Map();
  const add = (raw, pos, hidden = false) => {
    const ref = readRef(raw);
    const key = ref.name && `${ref.group}|${ref.name}`;
    let source = key && byName.get(key);
    if (!source) {
      const number = list.filter((other) => other.group === ref.group).length + 1;
      source = { number, name: ref.name, group: ref.group, content: "", contents: [], uses: [] };
      list.push(source);
      if (key) byName.set(key, source);
    }
    if (ref.content.trim()) source.contents.push(ref.content.trim());
    source.content = source.content || ref.content;
    source.uses.push({ pos, raw, hidden, defines: Boolean(ref.content.trim()) });
    if (!hidden) at.set(pos, source);
  };
  doc.descendants((node, pos) => {
    if (node.attrs.kind === "ref") add(node.attrs.raw, pos);
    else if (node.attrs.raw && !["comment", "nowiki", "pre"].includes(node.attrs.kind)) {
      // Sources inside a template, or in wikitext that is left alone, count too
      (node.attrs.raw.match(REF_IN_WIKITEXT) || []).forEach((raw) => add(raw, pos, true));
    }
  });
  return { list, at };
}

/** A name for a source that no other source has: its first words, such as "1850census". */
export function suggestName(content, sources) {
  const words = content
    .replace(/<[^>]*>|\[https?:\S+|https?:\S+|\{\{|\}\}|'{2,}|[[\]|]/g, " ")
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
  const base = words.slice(0, 3).join("").slice(0, 24) || "source";
  const start = /^\d+$/.test(base) ? `source${base}` : base;
  const taken = new Set(sources.map((source) => source.name));
  let name = start;
  for (let i = 2; taken.has(name); i++) name = `${start}${i}`;
  return name;
}
