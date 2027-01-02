/* What someone typed or pasted as the place a link goes to. */

const WEB_ADDRESS = /^(?:https?:\/\/|www\.)\S+$/i;

// An address without http, such as google.com or example.co.uk/page?x=1. The ending is in small letters, so that
// "J.Smith" and "St.Louis" are still names.
const BARE_ADDRESS = /^(?:[a-z\d](?:[a-z\d-]*[a-z\d])?\.)+[a-z]{2,}(?::\d+)?(?:[/?#]\S*)?$/;
const isBareAddress = (value) => {
  const host = value.split(/[/?#:]/)[0];
  const ending = host.slice(host.lastIndexOf(".") + 1);
  return ending === ending.toLowerCase() && BARE_ADDRESS.test(value.replace(host, host.toLowerCase()));
};

// Marks that only set the direction of text. They can't be seen, and come along when right-to-left text is copied.
const DIRECTION_MARKS = /[\u200e\u200f\u061c\u202a-\u202e\u2066-\u2069\ufeff]/g;

// A WikiTree ID with anything around it, such as "(Smith-1)," or "Smith – 1"
const AROUND_ID = /^(.*[^\s-])[\s-]*[-\u2010-\u2015\u2212]\s*(\d+)[^\p{L}\p{M}\p{N}]*$/u;
const BEFORE_NAME = /^[^\p{L}\p{M}\p{N}'’‘ʼ´`]+/u;
// What the name in an ID can have besides letters of any script: St. Clair-10, 't Hart-1 and O’Brien-10 (which isn't
// O'Brien-10) are real. Also the Hebrew and Catalan marks, and the two that join letters or keep them apart.
const NOT_IN_NAME = /[^\p{L}\p{M}'’‘ʼ´`׳״·.\-\s_\u200c\u200d]/gu;

/** A WikiTree ID without what was around it, and what's wrong with its name. Null when it isn't one. */
function readId(text) {
  const [, before, number] = text.match(AROUND_ID) || [];
  if (!number) return null;
  let name = before.replace(BEFORE_NAME, "").trim();
  // 'Smith-1' is in quotes, but the apostrophe in 't Hart-1 is part of the name
  if (/^['’‘`]/.test(name) && /\d\s*['’‘`]/.test(text)) name = name.slice(1);
  if (!/[\p{L}\p{N}]/u.test(name)) return null;
  const wrong = [...new Set(name.match(NOT_IN_NAME))];
  const target = `${name}-${number}`;
  if (wrong.some((character) => /\p{N}/u.test(character))) {
    return { target, problem: "The name in a WikiTree ID can't have a number in it. An ID is a last name, a hyphen and a number, such as Smith-1." };
  }
  return wrong.length ? { target, problem: `The name in a WikiTree ID can't have ${wrong.join(" ")} in it.` } : { target };
}

/** IDs that may have been meant by one that isn't right: without its odd marks, or with another kind of apostrophe. */
export function similarIds(id) {
  const [, name, number] = id.match(/^(.*)-(\d+)$/s) || [];
  if (!number) return [];
  const clean = name.replace(NOT_IN_NAME, "");
  const names = [
    clean,
    clean.replace(/^['’‘ʼ´`]+/, ""),
    clean.replace(/[’‘ʼ´`]/g, "'"),
    clean.replace(/['‘ʼ´`]/g, "’"),
    clean.replace(/['’‘ʼ´`.]/g, ""),
  ].map((other) => other.replace(/^[\s_-]+|[\s_-]+$/g, ""));
  return [...new Set(names)].filter((other) => other && other !== name).map((other) => `${other}-${number}`);
}

// Kinds of page on WikiTree. [[Category:…]] and [[Image:…]] put the profile in the category and show the image, so a
// link to one needs a colon in front.
const PAGE = /^:?\s*(space|category|help|project|template|special|user|image|file)\s*:\s*(.*)$/i;
const NEEDS_COLON = /^(?:Category|Image|File)$/;

function readPage(text) {
  const [, kind, name] = text.match(PAGE) || [];
  if (!kind) return null;
  const space = kind[0].toUpperCase() + kind.slice(1).toLowerCase();
  return { target: `${NEEDS_COLON.test(space) ? ":" : ""}${space}:${name}`, problem: name ? undefined : `Say which page it is, after ${space}:` };
}

/** What was typed without the brackets of a link, whole or in part: "[[Smith-1|John]]", "[https://example.com words]", "[Smith-1" */
function withoutBrackets(text) {
  const [, page, address] = text.match(/^\[\[([^[\]|]+)(?:\|[^[\]]*)?\]\]$|^\[((?:https?:)?\/\/[^\s\]]+)(?:\s[^\]]*)?\]$/i) || [];
  return (page || address || text.replace(/^[[\]{}<>|\s]+|[[\]{}<>|\s]+$/g, "")).trim();
}

/**
 * {target, external, problem}: a WikiTree page's name, or the whole address of another website. problem says what's wrong
 * with it, if anything is.
 */
export function readTarget(text) {
  const typed = withoutBrackets(text.replace(DIRECTION_MARKS, "").trim());
  let value = isBareAddress(typed) || /^www\./i.test(typed) ? `https://${typed}` : typed;
  const page = value.match(/^https?:\/\/(?:www\.)?wikitree\.com\/wiki\/([^?#]+)(?:[?#].*)?$/i);
  if (page) {
    try {
      value = decodeURIComponent(page[1]).replace(/_/g, " ");
    } catch {
      [, value] = page;
    }
  } else if (WEB_ADDRESS.test(value)) return { target: value, external: true };
  // (an ID can have a part of the page after it: Smith-1#Biography)
  const [, id, part] = value.match(/^([^#]*)(#.*)?$/s);
  const person = /[:/]/.test(id) ? null : readId(id);
  if (person) return { ...person, target: person.target + (part || ""), external: false };
  return { target: value, ...readPage(value), external: false };
}
