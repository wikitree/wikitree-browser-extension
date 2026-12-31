/*
What "Paste sources" does to an address or citation: the rules in dataTables.sources (which come with WikiTree+'s
template definitions) turn it into WikiTree's own template or link, such as {{FindAGrave|1234}}.
*/

// The rule for shared Ancestry addresses leaves out the first number and writes "$3" instead
const ANCESTRY_SHARING = {
  from: "^https://www\\.ancestry\\.(?:com|co\\.uk)/sharing/(\\d+)\\?h=([a-z0-9]+).*$",
  to: "{{Ancestry Sharing|$1|$2}}",
};

const isMet = (condition, text) => {
  if (condition.action === "startsWith") return text.startsWith(condition.find);
  if (condition.action === "includes") return text.includes(condition.find);
  console.error("WT+ sources: unknown condition", condition.action);
  return false;
};

function applyRule(rule, text) {
  const actions = /^Ancestry Sharing/i.test(rule.description) ? [{ action: "replaceRegEx", ...ANCESTRY_SHARING }] : rule.actions;
  let out = text;
  for (const { action, from, to } of actions) {
    if (action === "replaceRegEx") out = out.replace(RegExp(from, "mg"), to);
    else if (action === "replace") out = out.replace(from, to);
    else {
      console.error("WT+ sources: unknown action", action);
      return "";
    }
  }
  // The templates are FamilySearch Record and FamilySearch Image, but the rules spell them with two Ls
  return out.replace(/\{\{FamillySearch /g, "{{FamilySearch ");
}

function decode(text) {
  try {
    return decodeURIComponent(text);
  } catch {
    // A % that isn't part of an address, as in "50% of"
    return text;
  }
}

/**
 * @param {string} pasted
 * @param {object[]} rules dataTables.sources
 * @returns {{text: string, description: string, isChanged: boolean}|null} null when no rule is for this text. A rule
 *   can be for it and still leave it as it is: the one for Wikipedia takes any https address.
 */
export function tidySource(pasted, rules) {
  const text = decode(pasted);
  let unchanged = null;
  for (const rule of rules || []) {
    // One condition is enough
    if (!rule.conditions.some((condition) => isMet(condition, text))) continue;
    const out = applyRule(rule, text);
    if (!out) continue;
    if (out !== text) return { text: out, description: rule.description, isChanged: true };
    unchanged = unchanged || { text, description: rule.description, isChanged: false };
  }
  return unchanged;
}
