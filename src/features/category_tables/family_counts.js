/*
 * CC7 Views-style family counts for people tables (used by the Category Table).
 *
 * For each person: how many parents, siblings, spouses and children are on
 * WikiTree, and whether each set is marked complete:
 *   Parents:  0/1/2 from Father/Mother (2 is complete, so no tick).
 *   Siblings: anyone else sharing the father or the mother; complete when both
 *             parents have "No more children" checked.
 *   Spouses:  entries in the getPeople Spouses field; complete when
 *             "No more spouses" is checked (DataStatus.Spouse = "blank").
 *   Children: people whose Father or Mother is this person; complete when
 *             "No more children" is checked (NoChildren = 1).
 *
 * Needs the people map from getDegree2WithNuclear(), with NoChildren fetched.
 * Relatives the user can't see (private profiles) aren't returned by the API,
 * so they aren't counted.
 */

export const FAMILY_COLUMNS = [
  { key: "Parents", id: "fam-parents" },
  { key: "Siblings", id: "fam-siblings" },
  { key: "Spouses", id: "fam-spouses" },
  { key: "Children", id: "fam-children" },
];

export const COMPLETE_MARK = "✓";

const isTicked = (value) => String(value) === "1";

/**
 * Index every person in the map by each of their parents.
 * @param {Object} people map of Id → person (getPeople people)
 * @returns {Map<number, Set<number>>} parent Id → child Ids
 */
export function buildChildrenByParent(people) {
  const childrenByParent = new Map();
  const add = (parentId, childId) => {
    if (!parentId) return;
    if (!childrenByParent.has(parentId)) childrenByParent.set(parentId, new Set());
    childrenByParent.get(parentId).add(childId);
  };
  Object.values(people || {}).forEach((person) => {
    const id = Number(person?.Id);
    if (!Number.isFinite(id) || !id) return;
    add(Number(person.Father) || 0, id);
    add(Number(person.Mother) || 0, id);
  });
  return childrenByParent;
}

function countSpouses(person) {
  const spouses = person?.Spouses;
  if (!spouses) return 0;
  return Array.isArray(spouses) ? spouses.length : Object.keys(spouses).length;
}

/**
 * @param {Object} person a getPeople person
 * @param {Object} people map of Id → person (to look up the parents)
 * @param {Map} childrenByParent from buildChildrenByParent(people)
 */
export function computeFamilyCounts(person, people, childrenByParent) {
  const id = Number(person.Id);
  const father = Number(person.Father) || 0;
  const mother = Number(person.Mother) || 0;

  const siblingIds = new Set([...(childrenByParent.get(father) || []), ...(childrenByParent.get(mother) || [])]);
  siblingIds.delete(id);

  const fatherProfile = father ? people[father] : null;
  const motherProfile = mother ? people[mother] : null;

  return {
    Parents: {
      count: (father ? 1 : 0) + (mother ? 1 : 0),
      complete: Boolean(father && mother),
      father: Boolean(father),
      mother: Boolean(mother),
    },
    Siblings: {
      count: siblingIds.size,
      complete: Boolean(
        fatherProfile && motherProfile && isTicked(fatherProfile.NoChildren) && isTicked(motherProfile.NoChildren)
      ),
    },
    Spouses: {
      count: countSpouses(person),
      complete: person.DataStatus?.Spouse === "blank",
    },
    Children: {
      count: childrenByParent.get(id)?.size || 0,
      complete: isTicked(person.NoChildren),
    },
  };
}

export function formatFamilyValue(key, info) {
  if (!info) return "";
  // Parents show no tick: 2 is self-evidently complete.
  if (key === "Parents" || !info.complete) return String(info.count);
  return `${info.count} ${COMPLETE_MARK}`;
}

export function getFamilyCellInfo(key, info) {
  if (!info) return { className: "", title: "" };
  if (key === "Parents") {
    if (info.count === 0) return { className: "fam-no-parents", title: "Missing both parents" };
    if (!info.father) return { className: "fam-no-father", title: "Missing father" };
    if (!info.mother) return { className: "fam-no-mother", title: "Missing mother" };
    return { className: "", title: "Both parents present" };
  }
  const titles = {
    Siblings: ["Both parents have 'No more children' checked", "Siblings not marked complete"],
    Spouses: ["'No more spouses' checked", "'No more spouses' not checked"],
    Children: ["'No more children' checked", "'No more children' not checked"],
  };
  const [doneTitle, notDoneTitle] = titles[key];
  if (info.complete) return { className: "fam-complete", title: doneTitle };
  if (info.count > 0 && key !== "Siblings") {
    return { className: "fam-unmarked", title: `${info.count} listed, ${notDoneTitle}` };
  }
  return { className: "", title: notDoneTitle };
}

const HEADER_TITLES = {
  Parents: "Number of parents on WikiTree (0, 1 or 2)",
  Siblings: "Number of siblings on WikiTree (sharing either parent)",
  Spouses: "Number of spouses on WikiTree",
  Children: "Number of children on WikiTree",
};

const FILTER_TITLE =
  "3 = exactly 3. >0 = more than 0, <2 = fewer than 2, >=2 / <=2 inclusive, 1-3 = range. " +
  "c = marked complete (shown with ✓), !c = not marked complete. Prefix with ! to exclude.";

/** Header cells. Sorting is by count (the row's data-fam-* attribute). */
export function familyHeaderCells() {
  return FAMILY_COLUMNS.map(
    ({ key, id }) =>
      `<th id='${id}' data-order='' class='famCount' title='${HEADER_TITLES[key]}. Click to sort.' data-filter-title="${FILTER_TITLE}" data-filter-placeholder='${
        key === "Parents" ? "0, <2" : ">0, c"
      }'>${key}</th>`
  ).join("");
}

/** Body cells for one person. */
export function familyBodyCells(counts) {
  return FAMILY_COLUMNS.map(({ key }) => {
    const info = counts?.[key];
    const { className, title } = getFamilyCellInfo(key, info);
    return `<td class='famCount ${className}' title="${title}">${formatFamilyValue(key, info)}</td>`;
  }).join("");
}

/** data-fam-* attributes for the row, used by the column sorter. */
export function familyRowData(counts) {
  return FAMILY_COLUMNS.map(({ key, id }) => `data-${id}='${counts?.[key]?.count ?? ""}'`).join(" ");
}

/** The colour key: swatches with short labels (details in the tooltips). */
export function familyKeyHTML() {
  const item = (className, sample, text, title) =>
    `<span class='keyItem' title="${title}"><span class='famSwatch ${className}'>${sample}</span>${text}</span>`;
  return [
    item(
      "fam-complete",
      `4 ${COMPLETE_MARK}`,
      "complete",
      "Marked complete: 'No more spouses' / 'No more children' checked, or for siblings, both parents have 'No more children' checked"
    ),
    item("fam-unmarked", "2", "not marked complete", "Spouses or children listed, but 'No more…' not checked"),
    item("fam-no-father", "1", "no father", "Father missing"),
    item("fam-no-mother", "1", "no mother", "Mother missing"),
    item("fam-no-parents", "0", "no parents", "Both parents missing"),
  ].join("");
}

/**
 * Filter matcher for a family-count cell.
 * Supports 3, >0, <2, >=2, <=2, 1-3, c / complete / ✓, and a leading ! to negate.
 * Returns true (keep the row) for an empty or unfinished expression.
 */
export function matchesFamilyFilter(cellText, rawValue) {
  const text = String(rawValue ?? "").trim();
  if (!text) return true;
  const negated = text.startsWith("!");
  const operand = (negated ? text.slice(1) : text).replace(/\s+/g, "");
  if (!operand) return true;

  const cell = String(cellText ?? "").trim();
  if (/^(?:✓|c|complete|y|yes)$/i.test(operand)) {
    const complete = cell.includes(COMPLETE_MARK);
    return negated ? !complete : complete;
  }

  const countMatch = cell.match(/\d+/);
  const count = countMatch ? Number(countMatch[0]) : null;
  let matched = null;

  let m;
  if ((m = operand.match(/^(\d+)-(\d+)$/))) {
    const [lo, hi] = [Number(m[1]), Number(m[2])].sort((a, b) => a - b);
    matched = count !== null && count >= lo && count <= hi;
  } else if ((m = operand.match(/^(>=|<=|>|<)(\d+)$/))) {
    const limit = Number(m[2]);
    if (count === null) matched = false;
    else if (m[1] === ">") matched = count > limit;
    else if (m[1] === ">=") matched = count >= limit;
    else if (m[1] === "<") matched = count < limit;
    else matched = count <= limit;
  } else if ((m = operand.match(/^(\d+)$/))) {
    matched = count === Number(m[1]);
  }

  if (matched === null) return true;
  return negated ? !matched : matched;
}
