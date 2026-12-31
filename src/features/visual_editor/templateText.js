/* Reads and changes a template's wikitext: {{Name|value|name=value}}. Values that aren't changed stay as written. */
import { splitOutside } from "./wikitextScan";

/** Splits at the first = that isn't inside a link, tag or another template. */
function splitAtEquals(part) {
  const [name, ...rest] = splitOutside(part, "=", 2);
  return rest.length ? [name, rest[0]] : null;
}

/** @returns {{name: string, params: {name: string, value: string, positional: boolean}[]}} */
export function readTemplate(raw) {
  const [name, ...parts] = splitOutside(raw.slice(2, -2), "|");
  let position = 0;
  const params = parts.map((part) => {
    const named = splitAtEquals(part);
    if (named) return { name: named[0].trim(), value: named[1].trim(), positional: false };
    position++;
    return { name: String(position), value: part.trim(), positional: true };
  });
  return { name: name.trim().replace(/_/g, " "), params };
}

const keepSpaces = (old, value) => `${old.match(/^\s*/)[0]}${value}${old.trim() ? old.match(/\s*$/)[0] : ""}`;

/**
 * Gives a template new values. Parameters in `values` are changed or added; an empty value takes out a named one,
 * and empties a numbered one (or takes it out when it's the last).
 */
export function writeTemplate(raw, values) {
  const [name, ...parts] = splitOutside(raw.slice(2, -2), "|");
  const { params } = readTemplate(raw);
  const left = new Map(Object.entries(values).map(([key, value]) => [key, String(value).trim()]));
  // MediaWiki uses the last one when a name is there twice
  const lastOf = new Map(params.map((param, index) => [param.name, index]));
  const written = parts.map((part, index) => {
    const param = params[index];
    if (!left.has(param.name) || lastOf.get(param.name) !== index) return part;
    const value = left.get(param.name);
    left.delete(param.name);
    if (value === param.value) return part;
    if (param.positional) return value.includes("=") ? `${param.name}=${value}` : keepSpaces(part, value);
    if (!value) return null;
    const [key, old] = splitAtEquals(part);
    return `${key}=${keepSpaces(old, value)}`;
  });
  let count = params.filter((param) => param.positional).length;
  const numbered = [...left.keys()].filter((key) => /^\d+$/.test(key)).sort((a, b) => a - b);
  for (const key of [...numbered, ...[...left.keys()].filter((key) => !/^\d+$/.test(key))]) {
    const value = left.get(key);
    if (!value) continue;
    if (Number(key) === count + 1 && !value.includes("=")) {
      written.push(value);
      count++;
    } else written.push(`${key}=${value}`);
  }
  const kept = written.filter((part) => part !== null);
  while (kept.length && !kept[kept.length - 1].trim()) kept.pop();
  const lastBreak = /\n\s*$/.test(parts[parts.length - 1] || "") && kept.length ? "\n" : "";
  const body = [name, ...kept].join("|");
  return `{{${lastBreak && !/\n\s*$/.test(body) ? body + lastBreak : body}}}`;
}

/** Whether text can be a template's value without spoiling the template. */
export function isSafeValue(value) {
  return splitOutside(value, "|").length === 1 && !/\}\}|\{\{/.test(value.replace(/\{\{[^{}]*\}\}/g, ""));
}
