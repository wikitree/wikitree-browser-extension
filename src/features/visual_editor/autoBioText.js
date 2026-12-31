/*
A text that Auto Bio has worked on: the new biography, Auto Bio's message (a comment, with its notes at the end), and
then the old biography, which stays until the member deletes it.
*/
import { AUTO_BIO_MARKER } from "../auto_bio/autoBioConstants";

const MESSAGE = new RegExp(`<!--(?:(?!-->)[\\s\\S])*?${AUTO_BIO_MARKER}[\\s\\S]*?-->\\n?`);

/** {newBio, message, oldBio}, or null if there's no message in the text. */
export function splitAutoBio(text) {
  const found = MESSAGE.exec(text);
  if (!found) return null;
  return { newBio: text.slice(0, found.index), message: found[0], oldBio: text.slice(found.index + found[0].length) };
}

export const isAutoBioMessage = (node) => node.attrs.kind === "comment" && node.attrs.raw.includes(AUTO_BIO_MARKER);

/** Where the message is in the document, or null. */
export function messageAt(doc) {
  let at = null;
  doc.forEach((node, pos) => {
    if (at === null && isAutoBioMessage(node)) at = pos;
  });
  return at;
}

/** The message's steps, and Auto Bio's notes on this biography. */
export function readMessage(raw) {
  const [steps, notes = ""] = raw.replace(/-->\s*$/, "").split(/^Notes:$/m);
  return {
    steps: [...steps.matchAll(/^\d+\.\s*(.+)$/gm)].map(([, step]) => step),
    notes: [...notes.matchAll(/^\*\s*(.+)$/gm)].map(([, note]) => note),
  };
}
