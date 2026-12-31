/*
Photos in the text: {{Image|file=…}}, which WikiTree recommends, and [[Image:…]]. Both are read as the same few values,
and only the ones that are changed are written again.

{file, side: "left" | "center" | "right", or "" for [[Image:…]], size: "" | "s" | "m" | "l" | a width in pixels, caption}

WikiTree puts an {{Image}} with no align in the center, and one with no size is medium, so that's how they're read. It
leaves [[Image:…]] on the left, whatever side it's given, so one that's given another side is written as {{Image}}.
*/
import md5 from "crypto-js/md5";
import { WikiTreeAPI } from "../../core/API/WikiTreeAPI";
import { isSafeValue, readTemplate, writeTemplate } from "./templateText";
import { onlyConstruct, splitOutside } from "./wikitextScan";

const SIDES = { l: "left", c: "center", r: "right" };
const OPTION = /^(?:thumb(?:nail)?|frame(?:d|less)?|border|upright|baseline|middle|sub|super|text-top|text-bottom|top|bottom)$|^(?:thumb|link|alt|page|upright|class|lang)\s*=/i;
const WIDTH = /^(\d+)(?:x\d+)?\s*px$/i;
const LINK = /^\[\[\s*(?:image|file)\s*:/i;

/** What an option of [[Image:…]] is. The last one that's nothing else is the caption. */
function optionKind(option) {
  const text = option.trim();
  if (/^(?:left|right|center|centre|none)$/i.test(text)) return "side";
  if (WIDTH.test(text)) return "size";
  return OPTION.test(text) ? "option" : "caption";
}

const readLink = (raw) => {
  const [target, ...options] = splitOutside(raw.slice(2, -2), "|");
  const last = {};
  options.forEach((option, index) => (last[optionKind(option)] = index));
  return { target, options, last };
};

/** What {{Image}} has other names for. Its link has to be an address. */
function readExtras(options) {
  const at = (name) => options.map((option) => option.match(new RegExp(`^\\s*${name}\\s*=([^]*)$`, "i"))?.[1].trim()).filter(Boolean).pop() || "";
  const link = at("link");
  return { label: at("alt"), link: !link || /^https?:/i.test(link) ? link : `https://www.wikitree.com/wiki/${link.replace(/ /g, "_")}` };
}

/** A photo's values, or null when the wikitext isn't a photo that can be edited as one. */
export function readPhoto(raw) {
  if (onlyConstruct(raw)?.kind === "image") {
    const { target, options, last } = readLink(raw);
    const at = (kind) => (options[last[kind]] ?? "").trim();
    return {
      file: target.replace(/^\s*\w+\s*:/, "").trim(),
      side: "",
      size: at("size").match(WIDTH)?.[1] || "",
      caption: at("caption"),
    };
  }
  if (!/^\{\{\s*image\s*[|}]/i.test(raw) || !raw.endsWith("}}")) return null;
  const { params } = readTemplate(raw);
  if (params.some(({ positional, value }) => positional && value)) return null;
  const at = (name) => params.filter((param) => param.name === name).pop()?.value || "";
  const side = at("align").toLowerCase();
  const size = at("size").toLowerCase().replace(/\s*px$/, "");
  // Anything else in these two is for someone to look at as wikitext
  if ((side && !SIDES[side[0]]) || (size && !/^(?:s|m|l|\d+)$/.test(size)) || /[{}<>[\]]/.test(at("file"))) return null;
  return { file: at("file"), side: SIDES[side[0]] || "center", size: size || "m", caption: at("caption") };
}

/** The photo's wikitext with other values. */
export function writePhoto(raw, photo) {
  const old = readPhoto(raw);
  const isNew = (name) => photo[name] !== undefined && photo[name] !== old[name];
  if (!LINK.test(raw)) {
    const values = {};
    if (isNew("file")) values.file = photo.file;
    if (isNew("side")) values.align = photo.side.charAt(0);
    if (isNew("size")) values.size = photo.size;
    if (isNew("caption")) values.caption = photo.caption;
    return Object.keys(values).length ? writeTemplate(raw, values) : raw;
  }
  const { target, options, last } = readLink(raw);
  if (photo.side) return newPhoto({ ...old, ...photo, ...readExtras(options) });
  const set = (kind, text) => {
    if (last[kind] !== undefined) options[last[kind]] = text || null;
    else if (text && kind === "caption") options.push(text);
    else if (text) options.unshift(text);
    // (what was found by its place has moved)
    if (last[kind] === undefined && text && kind !== "caption") Object.keys(last).forEach((other) => last[other]++);
  };
  if (isNew("caption")) set("caption", photo.caption);
  if (isNew("size")) set("size", photo.size && `${photo.size}px`);
  const name = isNew("file") ? target.replace(/^(\s*\w+\s*:\s*).*$/s, (all, start) => start + photo.file) : target;
  return `[[${[name, ...options.filter((option) => option !== null)].join("|")}]]`;
}

/** Whether it's [[Image:…]], not {{Image}}. */
export const isPhotoLink = (raw) => LINK.test(raw);

/** A new photo, as WikiTree recommends. */
export const newPhoto = ({ file, side, size, label, link, caption }) =>
  `{{Image|file=${[file, side && `align=${side.charAt(0)}`, size && `size=${size}`, label && `label=${label}`, link && `link=${link}`, caption && `caption=${caption}`].filter(Boolean).join("\n|")}\n}}`;

/** Whether text can be a caption without spoiling what's around it. */
export const isSafeCaption = (text) => isSafeValue(text) && (text.match(/\[\[/g) || []).length === (text.match(/\]\]/g) || []).length;

/** A picture's file name, from the name itself, wikitext, or the address of its page or of the picture. */
export function readPhotoName(text) {
  const value = text.trim();
  if (/^(?:\[\[|\{\{)/.test(value)) return readPhoto(value)?.file || "";
  const page = value.match(/^(?:https?:\/\/)?(?:[\w-]+\.)?wikitree\.com\/photo\/(\w+)\/([^/?#]+)/i);
  const picture = value.match(/^(?:https?:\/\/)?(?:[\w-]+\.)?wikitree\.com\/photo\.php\/(?:thumb\/)?\w\/\w\w\/([^/?#]+)/i);
  let name = page ? `${page[2]}.${page[1]}` : picture ? picture[1] : value.replace(/^(?:image|file)\s*:\s*/i, "");
  if (page || picture) {
    try {
      name = decodeURIComponent(name);
    } catch {
      // Left as it is
    }
  }
  return name;
}

export const isPhotoName = (name) => /^[^\s/\\|[\]{}<>#:?][^/\\|[\]{}<>#:?]*\.(?:jpe?g|png|gif|webp|bmp|tiff?|svg|pdf)$/i.test(name);

/* ---------- Where the pictures are ---------- */

/** The addresses to try for a picture, smallest first: [] for one a page can't show. A PDF has a picture of its first page. */
export function photoAddresses(file, domain) {
  const isPdf = /\.pdf$/i.test(file);
  if (!isPdf && !/\.(?:jpe?g|png|gif|webp|bmp|svg)$/i.test(file)) return [];
  const name = (file.charAt(0).toUpperCase() + file.slice(1)).trim().replace(/ /g, "_");
  const hash = md5(name).toString(); // (how MediaWiki files pictures)
  const path = `${hash[0]}/${hash.slice(0, 2)}/${encodeURIComponent(name)}`;
  const start = `https://${domain || "www.wikitree.com"}/photo.php/`;
  const small = (as) => `${start}thumb/${path}/300px-${encodeURIComponent(as)}`;
  return isPdf ? [small(name.replace(/\.pdf$/i, ".png"))] : [small(name), start + path];
}

/** The photos on a profile: [{file, title}]. */
export async function profilePhotos(name) {
  const [result] = await WikiTreeAPI.postToAPI({ appId: "WBE_visual_editor", action: "getPhotos", key: name, limit: 100 });
  // Not signed in to the API, or a private profile: that isn't the same as having none
  if (!result || result.status) throw new Error(`getPhotos: ${result?.status || "no answer"}`);
  return (result?.photos || []).filter((photo) => photo.ImageName).map((photo) => ({ file: photo.ImageName, title: photo.Title || "" }));
}
