/*
 * Year filter for date columns (used by the Category Table's filter row).
 * Same syntax as the Category Profiles app:
 *   1850       that year
 *   >1850      1850 or later (>= works too)
 *   <1900      1900 or earlier (<= works too)
 *   1850-1900  range, either order
 *   -          only empty cells (!- = only filled)
 *   !...       exclude, e.g. !1850
 * An unfinished expression (a bare ">" or "1850-") leaves every row showing.
 */

export const YEAR_FILTER_PLACEHOLDER = ">1850, <1900";
export const YEAR_FILTER_TITLE =
  "1850 = that year. >1850 = 1850 or later, <1900 = 1900 or earlier. 1850-1900 = range. " +
  "- = only empty cells (!- = only filled). Prefix with ! to exclude, e.g. !1850.";

export function matchesYearFilter(cellText, rawValue) {
  const text = String(rawValue ?? "").trim();
  if (!text) return true;
  const negated = text.startsWith("!");
  const operand = (negated ? text.slice(1) : text).replace(/\s+/g, "");
  if (!operand) return true;

  const cell = String(cellText ?? "").trim();
  if (/^(?:-|blank|empty|none)$/i.test(operand)) {
    const blank = !cell;
    return negated ? !blank : blank;
  }

  const yearMatch = cell.match(/\b(\d{4})\b/) || cell.match(/^(\d{4})/);
  const year = yearMatch ? Number(yearMatch[1]) : null;
  let matched = null;

  let m;
  if ((m = operand.match(/^(\d{4})-(\d{4})$/))) {
    const [lo, hi] = [Number(m[1]), Number(m[2])].sort((a, b) => a - b);
    matched = year !== null && year >= lo && year <= hi;
  } else if ((m = operand.match(/^(>=?|<=?)(\d{4})$/))) {
    const limit = Number(m[2]);
    matched = year !== null && (m[1].startsWith(">") ? year >= limit : year <= limit);
  } else if ((m = operand.match(/^(\d{4})$/))) {
    matched = year === Number(m[1]);
  }

  if (matched === null) return true;
  return negated ? !matched : matched;
}
