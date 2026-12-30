// Puts a column's values in order: ages and other numbers, dates, or text.
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const AGE_UNITS = { y: 1, m: 1 / 12, w: 1 / 52, d: 1 / 365 };

/** A cell's text as it reads on the page: links as their words, without bold, references or tags. */
export function getPlainText(text) {
  return text
    .replace(/<!--[\s\S]*?-->|<ref\b[^>]*\/>|<ref\b[\s\S]*?<\/ref>/gi, "")
    .replace(/\[\[(?:[^[\]|]*\|)?([^[\]]*)\]\]/g, "$1")
    .replace(/\[https?:\/\/\S+\s+([^\]]*)\]/g, "$1")
    .replace(/'{2,}|<[^>]*>/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function getNumber(text) {
  const months = text.match(/^(\d{1,2})\/12$/); // (a census age)
  if (months) return Number(months[1]) / 12;
  const match = text.match(/^[$£€]?\s*(-?\d[\d,]*(?:\.\d+)?)\.?\s*(%|(y|m|w|d)[a-z]*\.?)?$/i);
  return match ? Number(match[1].replace(/,/g, "")) * (AGE_UNITS[match[3]?.toLowerCase()] || 1) : null;
}

function getDate(text) {
  const plain = text.toLowerCase().replace(/^(?:about|abt|circa|ca?|before|bef|after|aft|est)\b\.?\s*/, "");
  const month = (name) => MONTHS.indexOf(name.slice(0, 3)) + 1;
  const make = (year, monthNumber = 0, day = 0) => year * 10000 + monthNumber * 100 + Number(day);
  let match = plain.match(/^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/);
  if (match) return make(match[1], Number(match[2] || 0), match[3] || 0);
  match = plain.match(/^(?:(\d{1,2})\s+)?([a-z]{3,9})\.?,?\s+(\d{4})$/);
  if (match && month(match[2])) return make(match[3], month(match[2]), match[1] || 0);
  match = plain.match(/^([a-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})$/);
  if (match && month(match[1])) return make(match[3], month(match[1]), match[2]);
  return null;
}

// How to read a column: as dates or numbers when most of what's in it is that, and otherwise as text (null)
function getReader(texts) {
  const filled = texts.filter(Boolean);
  const count = (read) => filled.filter((text) => read(text) !== null).length;
  const [reader, most] = [getDate, getNumber].map((read) => [read, count(read)]).sort((a, b) => b[1] - a[1])[0];
  return most && most >= filled.length * 0.7 ? reader : null;
}

/** Whether the first of these rows of texts looks like headings: words over a column of numbers or dates. */
export function looksLikeHeadings(rows) {
  if (rows.length < 3) return false;
  return rows[0].some((text, column) => {
    const plain = getPlainText(text);
    const reader = getReader(rows.slice(1).map((row) => getPlainText(row[column] || "")));
    return Boolean(plain && reader && reader(plain) === null);
  });
}

/** The order (as indexes) that sorts the texts: up, or down when they are in order already. Blanks go last. */
export function getSortedOrder(texts) {
  const plain = texts.map(getPlainText);
  const reader = getReader(plain);
  const keys = plain.map((text) => (reader ? reader(text) : text || null));
  const indexes = keys.map((_, index) => index);
  const sort = (direction) => {
    const compare = (a, b) =>
      typeof a === "string" ? a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" }) : a - b;
    return [...indexes].sort((a, b) => {
      if (keys[a] === null || keys[b] === null) {
        // Words among numbers come after them, and blanks after those
        const rank = (index) => (keys[index] !== null ? 0 : plain[index] ? 1 : 2);
        return rank(a) - rank(b) || a - b;
      }
      return direction * compare(keys[a], keys[b]) || a - b;
    });
  };
  const up = sort(1);
  return up.every((index, position) => index === position) ? sort(-1) : up;
}
