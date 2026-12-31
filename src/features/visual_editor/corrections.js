/*
WikiTree+'s automated corrections (the ones EditBOT makes), from its own lists: dataTables.cleanup for the biography and
dataTables.locations for the place boxes. Each correction is {description, actions}.
*/

/** {text, done}: the text with one correction made, and what each step of it did. */
export function applyCorrection(text, correction) {
  let result = text;
  const done = [];
  for (const { action, from, to, flags, description } of correction.actions || []) {
    const before = result;
    try {
      if (action === "replaceRegEx") result = result.replace(new RegExp(from, flags), to);
      else if (action === "replace") result = result.replace(from, to);
      else return { text, done: [] }; // something this version doesn't know
    } catch (error) {
      console.warn("[Visual editor] correction skipped", correction.description, error);
      return { text, done: [] };
    }
    if (!result) return { text, done: [] };
    if (result !== before) done.push(description);
  }
  return { text: result, done };
}

/** The corrections that would change the text, each made after the one before it: [{correction, done}] */
export function findCorrections(text, list) {
  const found = [];
  let current = text;
  for (const correction of list || []) {
    const { text: next, done } = applyCorrection(current, correction);
    if (next !== current) found.push({ correction, done });
    current = next;
  }
  return found;
}

export const applyCorrections = (text, corrections) => corrections.reduce((current, correction) => applyCorrection(current, correction).text, text);

/** Template values with just the spaces they need, as "Format Template Params" does: "| name =  x" to "|name= x". */
export const formatParams = (raw) => raw.replace(/^ *\| *([^ =|]*) *= */gm, "|$1= ");
