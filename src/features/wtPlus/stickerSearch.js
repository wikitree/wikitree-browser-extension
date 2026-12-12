/*
Created By: Ian Beacall (Beacall-6)

Searching the sticker images (stickerImages.json) for "Find a Sticker Image".
Pure functions only (no page, no extension APIs), so they can be tested on their own.
*/

const normalize = (s) =>
  String(s || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();

// The kinds of sticker the picker can be narrowed to, by template.
export const KINDS = [
  { id: "all", label: "All" },
  { id: "occupation", label: "Occupations and hobbies", templates: ["Occupation"] },
  { id: "religion", label: "Religion and societies", templates: ["Religion"] },
  {
    id: "military",
    label: "Military and medals",
    templates: ["Medal", "Veteran Recognition", "Roll of Honor", "The Great War", "World War II"],
  },
  { id: "family", label: "Family", templates: ["Descendant", "Image"] },
];

/*
The templates whose Edit Template form offers "Find a picture" (2026-12-12): those with pictures in
stickerImages.json, but not Image itself, which is for any picture. Here, not worked out from the list, so a
form for another template doesn't load the list (stickerSearch.test.js checks the two agree).
*/
export const PICTURE_TEMPLATES = [
  "Occupation",
  "Religion",
  "Medal",
  "Veteran Recognition",
  "Roll of Honor",
  "The Great War",
  "World War II",
  "Descendant",
];

/** Whether a template's form offers "Find a picture". */
export const hasPictures = (name) =>
  PICTURE_TEMPLATES.some((template) => template.toLowerCase() === String(name || "").trim().toLowerCase());

/** The file name of a sticker's picture. */
export const imageOf = (sticker) => sticker.params.image || sticker.params["badge-image"] || sticker.params.file;

/**
 * The address of a sticker's picture on WikiTree.
 * @param {Object} sticker - An entry of stickerImages.json.
 * @param {string} domain - The WikiTree host.
 * @param {number} [width] - For the small version this wide; without it, the picture itself.
 */
export function imageUrl(sticker, domain, width) {
  const image = imageOf(sticker);
  const path = sticker.folder[0] + "/" + sticker.folder + "/" + image;
  return "https://" + domain + "/photo.php/" + (width ? "thumb/" + path + "/" + width + "px-" + image : path);
}

// Words for the same thing. The pictures' names use whichever their collector did, often not the one on a
// census. Found after the pictures that have the word itself.
const SAME_MEANING = [
  ["fireman", "firefighter"],
  ["policeman", "constable", "police"],
  ["housewife", "homemaker"],
  ["cobbler", "shoemaker", "cordwainer", "bootmaker"],
  ["labourer", "laborer"],
  ["postman", "mail", "postal"],
  ["clergyman", "clergy", "priest", "vicar", "minister", "pastor", "preacher", "reverend"],
  ["jeweller", "jeweler", "jewelry", "jewellery", "goldsmith", "silversmith"],
  ["lawyer", "solicitor", "attorney", "barrister"],
  ["seamstress", "dressmaker", "needlewoman"],
  ["sailor", "seaman", "mariner"],
  ["railway", "railroad"],
  ["teacher", "schoolteacher", "schoolmaster", "schoolmistress", "governess"],
  ["doctor", "physician"],
  ["chemist", "pharmacist", "druggist", "apothecary"],
  ["innkeeper", "publican", "victualler"],
  ["mason", "stonemason"],
  ["jewish", "judaism", "david"], // (the Star of David)
];

// The words of a search, each with the forms that count as that word ("bakers" also finds "Baker").
function searchWords(query) {
  return normalize(query)
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .map((word) => {
      const forms = [word];
      if (word.length > 3 && word.endsWith("ies")) forms.push(word.slice(0, -3) + "y");
      if (word.length > 3 && word.endsWith("s") && !word.endsWith("ss")) forms.push(word.slice(0, -1));
      if (word.length > 4 && word.endsWith("men")) forms.push(word.slice(0, -2) + "an");
      const others = SAME_MEANING.filter((group) => forms.some((form) => group.includes(form)))
        .flat()
        .filter((other) => !forms.includes(other));
      return { forms, others };
    });
}

// How well a word fits some text's words: 2 for a whole word, 1 for the start of one, 0 for neither.
function fit(forms, words) {
  if (forms.some((form) => words.includes(form))) return 2;
  return forms.some((form) => words.some((word) => word.startsWith(form))) ? 1 : 0;
}

const wordsOf = (s) =>
  normalize(s)
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);

// (with each pair of words joined too, so "firefighter" finds "Fire Fighter")
const nameWords = (s) => {
  const words = wordsOf(s);
  return words.concat(words.slice(1).map((word, i) => words[i] + word));
};

/**
 * The stickers that match every word of a search, best first. A match in a sticker's name counts for more
 * than one in its wording.
 * @param {Object[]} stickers
 * @param {string} query - What was typed; nothing finds everything, in the list's own order.
 * @param {string} [kindId] - One of KINDS.
 */
export function findStickers(stickers, query, kindId = "all") {
  const templates = KINDS.find((kind) => kind.id === kindId)?.templates;
  const inKind = templates ? stickers.filter((sticker) => templates.includes(sticker.template)) : stickers;
  const search = searchWords(query);
  if (!search.length) return inKind;
  return inKind
    .map((sticker) => {
      const name = nameWords(sticker.name + " " + (sticker.also || ""));
      const rest = wordsOf(
        Object.entries(sticker.params)
          .map(([key, value]) => (/image|file/.test(key) ? "" : value))
          .join(" ")
      );
      let score = 0;
      for (const { forms, others } of search) {
        const points = fit(forms, name) * 10 || (others.some((other) => name.includes(other)) ? 5 : fit(forms, rest));
        if (!points) return null;
        score += points;
      }
      // (a name that starts with the first word is likelier to be what was meant)
      if (search[0].forms.some((form) => name[0]?.startsWith(form))) score += 5;
      return { sticker, score };
    })
    .filter(Boolean)
    .sort((a, b) => b.score - a.score)
    .map((found) => found.sticker);
}

// The parameters that hold a sticker's picture.
export const PICTURE_PARAMS = ["image", "badge-image", "file"];

/**
 * What picking a picture in the Edit Template form does to its boxes (2026-12-12): the picture always goes
 * in; anything else (the wording, a medal) only where the box is empty or still holds what the last picture
 * put there, so wording of your own stays.
 * @param {{name: string, value: string, readOnly?: boolean}[]} fields - The form's boxes, in order.
 * @param {Object<string, string>} before - What the last picture put in, by lower-case name.
 * @param {Object<string, string>} params - The picked picture's.
 * @returns {{values: string[], kept: string[]}} values: each box's new value; kept: the names of boxes that
 * kept a value of yours that differs from the picture's.
 */
export function pictureFill(fields, before, params) {
  const kept = [];
  const values = fields.map(({ name, value, readOnly }) => {
    if (readOnly) return value;
    const key = name.toLowerCase();
    const theirs = params[key] ?? "";
    const now = String(value ?? "").trim();
    const ours = !now || now === String(before[key] ?? "").trim();
    if (PICTURE_PARAMS.includes(key) ? key in params : ours) return theirs;
    if (key in params && now !== theirs.trim()) kept.push(name);
    return value;
  });
  return { values, kept };
}

