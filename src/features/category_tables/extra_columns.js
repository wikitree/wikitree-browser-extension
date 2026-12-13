/*
 * Optional extra columns for the Category Table: Age at death, WikiTree ID,
 * Manager(s), Categories, Templates, Photo and Bio size.
 *
 * All come from the table's first getPeople call (EXTRA_FIELDS is added to its
 * fields only for the category table). They start hidden; the column chooser
 * shows them.
 */

import { htmlEntities } from "../../core/common";

/** getPeople fields these columns need. "Bio" comes back as lowercase `bio`. */
export const EXTRA_FIELDS = ["Managers", "Categories", "Templates", "Photo", "Bio"];

export const EXTRA_COLUMN_IDS = ["age-at-death", "wt-id", "managers", "categories", "templates", "photo", "bio-size"];

// Templates that say nothing about the person or the profile's state: text
// formatting (colours, spacing, layout) and inline source citations.
const FORMATTING_TEMPLATES = new Set(
  [
    "red", "blue", "green", "orange", "purple", "pink", "brown", "black", "white", "gray", "grey", "yellow",
    "gold", "silver", "maroon", "navy", "teal", "olive", "lime", "aqua", "fuchsia", "violet", "indigo",
    "magenta", "cyan", "darkred", "darkblue", "darkgreen", "color", "colour", "font", "font color", "fc",
    "highlight", "hl", "clear", "clr", "clear left", "clear right", "image", "center", "centre", "left", "right",
    "nowrap", "nobr", "nbsp", "space", "spaces", "br", "small", "big", "bold", "b", "i", "u", "s", "sup", "sub",
    "underline", "strike", "strikethrough", "tooltip", "abbr", "anchor", "quote", "blockquote", "cquote",
    "collapse", "collapse top", "collapse bottom", "collapsible", "hidden", "hide", "show", "toc", "notoc",
    "column", "columns", "col", "div", "end", "ndash", "mdash", "dot", "reflist", "references", "sic",
    "citation needed", "cn", "fact", "!", "=", "-",
  ].map((name) => name.toLowerCase())
);
const CITATION_TEMPLATE = new RegExp(
  [
    "\\b(record|records|image|images|sharing|media|citation|cite)\\b",
    "^(find ?a ?grave|familysearch|ancestry|newspapers\\.com|billiongraves|geni|myheritage|fold3|freebmd|freecen|freereg|gro\\b|scotlandspeople|wikipedia|wikidata|trove|archive\\.org|google ?books|rootsweb|findmypast|genealogybank|cwgc|interment|forebears|hathitrust)",
  ].join("|"),
  "i"
);

/** Whether a template is worth listing (not formatting, not a source citation). */
export function isUsefulTemplate(name) {
  const trimmed = String(name || "").trim();
  if (!trimmed) return false;
  if (FORMATTING_TEMPLATES.has(trimmed.toLowerCase())) return false;
  return !CITATION_TEMPLATE.test(trimmed);
}

const COUNT_FILTER_TITLE = "76 = exactly. >90 = more than 90, <20 = fewer than 20, >=90 / <=20 inclusive, 60-70 = range.";

/** Header cells, in display order. */
export function extraHeaderCells() {
  return [
    `<th id='age-at-death' data-order='' class='numFilter' title='Age at death, in whole years (~ = approximate dates)' data-filter-placeholder='>90' data-filter-title='${COUNT_FILTER_TITLE}'>Age at death</th>`,
    `<th id='wt-id' data-order=''>WikiTree ID</th>`,
    `<th id='managers' data-order='' title='Profile managers (orphaned = no manager)'>Manager(s)</th>`,
    `<th id='categories' data-order='' title='The profile’s other categories'>Categories</th>`,
    `<th id='templates' data-order='' title='Templates on the profile, e.g. stickers, Unsourced, Research Notes (formatting and source-citation templates are left out)'>Templates</th>`,
    `<th id='photo' data-order='' title='Has a profile photo'>Photo</th>`,
    `<th id='bio-size' data-order='' class='numFilter' title='Biography length in characters' data-filter-placeholder='<500' data-filter-title='${COUNT_FILTER_TITLE}'>Bio size</th>`,
  ].join("");
}

const attr = (value) => String(value ?? "").replace(/&/g, "&amp;").replace(/'/g, "&#39;").replace(/</g, "&lt;");
const text = (value) => String(value ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;");
const categoryName = (slug) => String(slug).replace(/_/g, " ");

/**
 * @param {Object} person getPeople person
 * @param {Object} deathAge result of ageAtDeath(person)
 * @param {string} currentCategory this page's category (underscored), left out of the Categories cell
 * @param {string} domain e.g. www.wikitree.com
 */
export function extraColumnData(person, deathAge, currentCategory, domain) {
  const age = deathAge && deathAge.age !== "" ? Math.floor(deathAge.age) : "";
  const managers = (person.Managers || []).map((m) => m.Name).filter(Boolean);
  const categories = (person.Categories || []).filter((c) => c !== currentCategory);
  const templates = [...new Set((person.Templates || []).map((t) => t.name).filter(isUsefulTemplate))];
  const hasPhoto = Boolean(person.Photo);
  const bioSize = (person.bio ?? person.Bio ?? "").length;

  const link = (href, label, className = "") =>
    `<a${className ? ` class='${className}'` : ""} href="https://${domain}/wiki/${htmlEntities(
      href
    )}" target="_blank">${text(label)}</a>`;

  const cells = [
    `<td class='ageAtDeath'>${age === "" ? "" : text(deathAge.annotatedAge)}</td>`,
    `<td class='wtId'>${text(person.Name)}</td>`,
    `<td class='managers'>${
      managers.length ? managers.map((m) => link(m, m)).join("<br>") : "<span class='orphaned'>orphaned</span>"
    }</td>`,
    `<td class='profileCategories'>${categories
      .map((c) => link("Category:" + c, categoryName(c), "wbePill"))
      .join(" ")}</td>`,
    `<td class='templates'>${templates.map((t) => `<span class='wbePill'>${text(t)}</span>`).join(" ")}</td>`,
    `<td class='photo'>${hasPhoto ? "✓" : ""}</td>`,
    `<td class='bioSize'>${bioSize}</td>`,
  ].join("");

  // For the column sorter (it reads data-<header id>).
  const rowData = [
    `data-age-at-death='${age}'`,
    `data-wt-id='${attr(person.Name)}'`,
    `data-managers='${attr(managers.join(", ") || "orphaned")}'`,
    `data-categories='${attr(categories.map(categoryName).join(", "))}'`,
    `data-templates='${attr(templates.join(", "))}'`,
    `data-photo='${hasPhoto ? 1 : 0}'`,
    `data-bio-size='${bioSize}'`,
  ].join(" ");

  return { cells, rowData };
}
