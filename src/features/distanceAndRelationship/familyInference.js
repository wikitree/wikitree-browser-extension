// Works out a profile's distance and relationship from family members on its page whose own are already
// known, e.g. the father of your 4th great-grandfather at 6° is your 5th great-grandfather at 7°. It makes
// no requests.
//
// Blood relationships are handled as { up, down }: the steps up from the user to the common ancestor, and
// down from there to the person. A 4th great-grandfather is { up: 6, down: 0 } and an uncle { up: 2, down: 1 }.

const ANCESTOR_WORDS = /^(father|mother|parent)$/;
const DESCENDANT_WORDS = /^(son|daughter|child)$/;
const SIBLING_WORDS = /^(brother|sister|sibling)$/;
const AVUNCULAR_WORDS = /^(uncle|aunt|aunt or uncle)$/;
const NIBLING_WORDS = /^(nephew|niece|niece or nephew)$/;
const SPOUSE_WORDS = /^(wife|husband|spouse)$/;
const MAX_STEPS = 60;

export function wtIdFromHref(href) {
  const match = String(href || "").match(/\/wiki\/([^?#/]+-\d+)(?:[?#]|$)/);
  if (!match) return "";
  try {
    return decodeURIComponent(match[1]).replace(/ /g, "_");
  } catch (error) {
    return match[1];
  }
}

const sameId = (a, b) => String(a).replace(/ /g, "_").toLowerCase() === String(b).replace(/ /g, "_").toLowerCase();

/**
 * The family members on a profile page. `link` is what they are to the profile person; `steps` is how many
 * degrees away they are.
 * @returns {Array<{id: string, name: string, gender: string, link: string, steps: number}>} closest first
 */
export function readFamily(root, profileID) {
  const family = new Map();
  const add = (anchor, link, steps, gender = "") => {
    const id = wtIdFromHref(anchor?.getAttribute("href"));
    if (!id || sameId(id, profileID)) return;
    if (family.has(id)) {
      family.get(id).gender ||= gender; // a parent, seen again in the Ancestors tab
      return;
    }
    family.set(id, { id, name: anchor.textContent.replace(/\s+/g, " ").trim(), gender, link, steps });
  };
  const addAll = (itemprop, link) =>
    root.querySelectorAll(`[itemprop="${itemprop}"]`).forEach((element) => {
      const parent = itemprop === "parent" ? element.id : itemprop;
      const gender = parent === "Father" ? "Male" : parent === "Mother" ? "Female" : "";
      add(element.querySelector('a[href*="/wiki/"]'), link, 1, gender);
    });
  addAll("parent", "ancestor");
  addAll("Father", "ancestor"); // as Change Family Lists has them
  addAll("Mother", "ancestor");
  addAll("children", "descendant");
  addAll("sibling", "sibling");
  addAll("spouse", "spouse");

  // The Ancestors tab: ancestor-cell-f is the father, -fm his mother, and so on.
  const cells = [...root.querySelectorAll('[id^="ancestor-cell-"]')]
    .map((cell) => ({ cell, line: cell.id.replace("ancestor-cell-", "") }))
    .filter(({ line }) => /^[fm]+$/.test(line))
    .sort((a, b) => a.line.length - b.line.length);
  cells.forEach(({ cell, line }) => {
    const anchor = [...cell.querySelectorAll('a[href*="/wiki/"]')].find((a) => a.textContent.trim());
    add(anchor, "ancestor", line.length, line.endsWith("f") ? "Male" : "Female");
  });

  // The Descendants tab, if it has loaded. Spouses of descendants are listed too, with another title.
  const container = root.querySelector("#descendantsContainer");
  const descendants = [...(container?.querySelectorAll('a[title^="Go to profile for child"]') || [])].map((anchor) => {
    let depth = 0;
    for (let element = anchor; element && element !== container; element = element.parentElement) {
      if (element.tagName === "OL") depth++;
    }
    return { anchor, depth };
  });
  descendants
    .filter(({ depth }) => depth > 0)
    .sort((a, b) => a.depth - b.depth)
    .forEach(({ anchor, depth }) => add(anchor, "descendant", depth));

  return [...family.values()].sort((a, b) => a.steps - b.steps);
}

// A private person has no link. Change Family Lists also lists the profile person among their siblings, and
// "[children?]", which has a link to add one.
const isUnlinked = (element) => !element.querySelector("a[href]");

/** Whether the page lists children we can't identify: "[private daughter (1930s - unknown)]". */
export function hasPrivateChildren(root) {
  return (
    /\[private/i.test(root.querySelector("#Children")?.textContent || "") ||
    [...root.querySelectorAll('[itemprop="children"]')].some(isUnlinked)
  );
}

/** Whether the page mentions any parents, siblings, spouses or children we can't identify. */
export function hasPrivateFamily(root) {
  return (
    [...root.querySelectorAll("#Parents, #Siblings, #Spouses, #Children")].some((el) => /\[private/i.test(el.textContent)) ||
    ["parent", "Father", "Mother", "sibling", "spouse", "children"].some((itemprop) =>
      [...root.querySelectorAll(`[itemprop="${itemprop}"]`)].some(isUnlinked)
    )
  );
}

/**
 * The { up, down } steps of a saved relationship, or null if they don't follow for certain from its wording.
 */
export function stepsFromRecord(record) {
  const saved = String(record?.relationship || "");
  const text = (SPOUSE_WORDS.test(saved) ? String(record.bloodRelationship || "") : saved)
    .toLowerCase()
    .replace(/[\s-]+/g, " ")
    .trim();
  if (!text) return null;

  const cousin = text.match(/^(?:(\d+)(?:st|nd|rd|th) )?cousin(?: (once|twice|\d+ times) removed)?$/);
  if (cousin) {
    const near = Number(cousin[1] || 1) + 1;
    const removed = { once: 1, twice: 2 }[cousin[2]] ?? (parseInt(cousin[2], 10) || 0);
    if (!removed) return { up: near, down: near };
    // "Once removed" doesn't say which of the two is a generation down; the saved common ancestors do.
    const ancestor = (record.commonAncestors || []).find(({ path1Length, path2Length }) => {
      const lengths = [Number(path1Length), Number(path2Length)];
      return Math.min(...lengths) === near && Math.max(...lengths) === near + removed;
    });
    return ancestor ? { up: Number(ancestor.path1Length), down: Number(ancestor.path2Length) } : null;
  }

  const direct = text.match(/^(?:(?:(\d+)(?:st|nd|rd|th) )?(great) )?(grand ?)?([a-z ]+)$/);
  if (!direct) return null;
  const [, ordinal, great, grand, word] = direct;
  if (great && !grand) return null; // "great uncle" is used for two different things
  const extra = (grand ? 1 : 0) + (great ? Number(ordinal || 1) : 0);
  if (ANCESTOR_WORDS.test(word)) return { up: 1 + extra, down: 0 };
  if (DESCENDANT_WORDS.test(word)) return { up: 0, down: 1 + extra };
  if (AVUNCULAR_WORDS.test(word)) return { up: 2 + extra, down: 1 };
  if (NIBLING_WORDS.test(word)) return { up: 1, down: 2 + extra };
  if (SIBLING_WORDS.test(word) && !extra) return { up: 1, down: 1 };
  return null;
}

// What someone related to the user in this way makes the profile person, or null if that isn't certain.
function stepsThrough(member, steps, childrenAreKnown) {
  const { up, down } = steps;
  switch (member.link) {
    case "descendant":
      // An ancestor's ancestor is an ancestor. But a cousin's father may be an uncle by marriage.
      return down === 0 ? { up: up + member.steps, down: 0 } : null;
    case "sibling":
      // True of half-siblings too. But a cousin's half-sister may be no relation.
      return down === 0 ? { up: up + 1, down: 1 } : null;
    case "ancestor":
      // The child of an ancestor is an uncle or aunt, unless they are the user's own ancestor, which an
      // unknown child (or, from further back, an unknown generation in between) might lead to.
      if (down === 0 && up > 0 && (member.steps > 1 || !childrenAreKnown)) return null;
      return { up, down: down + member.steps };
    default:
      return null; // in-laws are not blood relatives
  }
}

// What the common ancestors saved for a family member make the profile person. A cousin's father may be an
// uncle by marriage, but not if the user's and the cousin's common ancestor is one of his own ancestors.
function stepsThroughCommonAncestors(member, family, profileID, childrenAreKnown) {
  const found = [];
  (member.record.commonAncestors || []).forEach((entry) => {
    const id = entry.ancestor?.mName;
    const up = Number(entry.path1Length);
    if (!id || !(up > 0)) return;
    if (sameId(id, profileID)) {
      found.push({ member, steps: { up, down: 0 } });
      return;
    }
    const ancestor = family.find((other) => other.link === "ancestor" && sameId(other.id, id));
    if (!ancestor) return;
    const down = ancestor.steps;
    // As in stepsThrough, they may be the user's own ancestor. But then a child of theirs would have them as
    // the common ancestor, and not someone further back.
    if (member.link !== "descendant" && up > down && !childrenAreKnown) return;
    found.push({ member, steps: { up, down }, entry });
  });
  return found;
}

const distanceOf = ({ up, down }) => up + down - (up > 0 && down > 0 ? 1 : 0); // siblings are one step apart

const escapeHtml = (text) =>
  String(text).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

/**
 * @param {Array} family - from readFamily
 * @param {Map<string, object>} known - saved records by WikiTree ID: { distance, atMost, relationship,
 *   bloodRelationship, commonAncestors }, with atMost instead of distance if only an upper limit is known
 * @param {string} userID
 * @param {string} profileID
 * @param {{privateChildren?: boolean, privateFamily?: boolean}} unlinked - whether the page mentions children,
 *   or any close family, without links
 * @returns {{distance: number, isCertain: boolean, via: object, viaDistance: number, steps: object|null, commonAncestors: Array}|null}
 *   The distance is the shortest way found. Unless isCertain, the true one could be shorter: the father of
 *   someone at 20° may be at 21°, or at 19° if the way to them goes through him.
 */
export function inferFromFamily(family, known, userID, profileID, { privateChildren = false, privateFamily = privateChildren } = {}) {
  const members = family
    .map((member) => {
      if (sameId(member.id, userID)) return { ...member, distance: 0, isCertain: true, blood: { up: 0, down: 0 }, record: {} };
      const record = known.get(member.id);
      const isCertain = record?.distance > 0;
      const distance = Number(isCertain ? record.distance : record?.atMost);
      return { ...member, distance, isCertain, blood: stepsFromRecord(record), record };
    })
    .filter((member) => member.distance > 0 || sameId(member.id, userID));
  if (!members.length) return null;

  const isKnown = (child) => members.some((member) => member.id === child.id && member.blood);
  const childrenAreKnown =
    !privateChildren && family.filter((m) => m.link === "descendant" && m.steps === 1).every(isKnown);

  let via = members[0];
  members.forEach((member) => {
    if (member.distance + member.steps < via.distance + via.steps) via = member;
  });

  const related = members
    .filter((member) => member.blood)
    .flatMap((member) => [
      { member, steps: stepsThrough(member, member.blood, childrenAreKnown) },
      ...stepsThroughCommonAncestors(member, family, profileID, childrenAreKnown),
    ])
    .filter(({ steps }) => steps && steps.up + steps.down > 0 && Math.max(steps.up, steps.down) <= MAX_STEPS)
    .sort((a, b) => a.steps.up + a.steps.down - (b.steps.up + b.steps.down));
  const steps = related[0]?.steps || null;

  const result = { distance: via.distance + via.steps, via, viaDistance: via.distance, steps, commonAncestors: [] };
  if (steps) result.distance = Math.min(result.distance, distanceOf(steps));

  const certain = members.filter((member) => member.isCertain);
  const closeFamily = family.filter((member) => member.steps === 1);
  result.isCertain =
    // The user is in the close family.
    result.distance === 1 ||
    // Every way to the profile goes through the close family, and we know them all.
    (!privateFamily &&
      closeFamily.length > 0 &&
      closeFamily.every(({ id }) => certain.some((member) => member.id === id))) ||
    // Any shorter, and a family member would be closer than they are.
    certain.some((member) => member.distance - member.steps >= result.distance) ||
    // The bloodline is the shortest way to a relative, so it is to the next one along it.
    (steps !== null &&
      result.distance === distanceOf(steps) &&
      related.some(({ member }) => member.isCertain && member.distance === distanceOf(member.blood)));
  if (!steps) return result;

  // Name the common ancestors when they are the profile person's parents, or a family member's saved ones.
  const ancestors = new Map();
  related
    .filter(({ steps: { up, down } }) => up === steps.up && down === steps.down)
    .forEach(({ member, entry: shared }) => {
      if (shared) {
        const { relationshipToPerson, ...rest } = shared; // it was the family member's
        ancestors.set(shared.ancestor.mName, { ...rest, path2Length: steps.down });
        return;
      }
      if (member.link !== "ancestor") return;
      if (member.blood.down === 0) {
        if (member.blood.up === 0) return; // the user is the parent
        ancestors.set(member.id, {
          path1Length: steps.up,
          path2Length: steps.down,
          ancestor: {
            mName: member.id,
            mGender: member.gender,
            mDerived: { LongNameWithDates: escapeHtml(member.name) },
          },
        });
        return;
      }
      (member.record.commonAncestors || [])
        .filter((entry) => Number(entry.path1Length) === steps.up && Number(entry.path2Length) === member.blood.down)
        .forEach((entry) => {
          const { relationshipToPerson, ...rest } = entry; // it was the family member's
          ancestors.set(entry.ancestor?.mName, { ...rest, path2Length: steps.down });
        });
    });
  result.commonAncestors = [...ancestors.values()];
  return result;
}
