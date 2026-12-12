/*
Makes src/features/wtPlus/stickerImages.json, the list behind "Find a Sticker Image" in the Templates menu,
from the WikiTree Sticker Master List spreadsheet.

  node scripts/build-sticker-images.mjs path/to/WikiTree_Sticker_Master_List.xlsx

It reads the "Sticker List" sheet (columns found by their headings), checks every row, and stops without
writing anything if one can't be used. The corrections below are for mistakes in the spreadsheet; one that no
longer matches a row is reported, so it can be removed.
*/

import { createHash } from "crypto";
import { readFileSync, writeFileSync } from "fs";
import { createRequire } from "module";
import { dirname, join } from "path";
import { fileURLToPath } from "url";

const XLSX = createRequire(import.meta.url)("xlsx");
const outputPath = join(dirname(fileURLToPath(import.meta.url)), "../src/features/wtPlus/stickerImages.json");

// By image. `name` and `note` replace the sticker's; `params` are merged in ("" empties one: these rows hold
// a real person's rank, dates and units as a sample).
const CORRECTIONS = {
  "Occupation_Image_Capture-133.jpg": { name: "Airport / Airline Worker" }, // was also listed as Accountant
  "Occupation_Image_Capture-94.png": {
    name: "Officer of the New Zealand Order of Merit (ONZM)",
    params: { medal: "Officer of the New Zealand Order of Merit (ONZM)" },
  },
  "Bulloch-297-1.jpg": { params: { category: "Distinguished Flying Cross (United Kingdom)" } },
  "Military_Badges_and_Insignia-12.jpg": { params: { description: "", rank: "", war: "" } },
  "Occupation_Image_Capture-7.jpg": { params: { rank: "", startdate: "", enddate: "", units: "" } },
  "Occupation_Image_Capture-5.jpg": { params: { rank: "", startdate: "", enddate: "", units: "" } },
  "Occupation_Image_Capture-36.jpg": {
    params: { rank: "", startdate: "", enddate: "", units: "Volunteer Defence Corps" },
  },
  "Occupation_Image_Capture-2.png": { params: { rank: "", startdate: "", enddate: "", units: "" } },
  "Cooper-1.jpg": { note: "Put in the ancestor's WikiTree ID and name." },
  "Davis-45603.jpg": { note: "Put in the ancestors' WikiTree IDs and names." },
};

const IMAGE_PARAMS = ["image", "badge-image", "file"];

const COLUMNS = {
  name: /sticker name/i,
  image: /^image file name/i,
  code: /^sticker code/i,
  page: /^repository page/i,
  notes: /notes/i,
  checked: /^checked/i,
};

const problems = [];

function readRows(file) {
  const book = XLSX.read(readFileSync(file));
  const sheet = book.Sheets["Sticker List"];
  if (!sheet) throw new Error('There is no "Sticker List" sheet in ' + file);
  const [headings, ...rows] = XLSX.utils.sheet_to_json(sheet, { header: 1, raw: false, defval: "" });
  const at = {};
  for (const [key, heading] of Object.entries(COLUMNS)) {
    at[key] = headings.findIndex((text) => heading.test(String(text).trim()));
    if (at[key] === -1) throw new Error("No column found for " + key);
  }
  return rows
    .map((row) => Object.fromEntries(Object.entries(at).map(([key, i]) => [key, String(row[i]).trim()])))
    .filter((row) => row.name || row.image);
}

// "{{Occupation |image=X.png |text=… }}" → {template, params}. A | inside a [[link]] doesn't separate parameters.
function parseCode(code) {
  const match = code.match(/^\{\{([\s\S]*)\}\}$/);
  if (!match) return null;
  const [template, ...parts] = match[1].split(/\|(?![^[\]]*\]\])/).map((part) => part.trim());
  const params = {};
  for (const part of parts) {
    const at = part.indexOf("=");
    if (at === -1) return null;
    const value = part.slice(at + 1).trim();
    params[part.slice(0, at).trim().toLowerCase()] = value === "…" ? "" : value;
  }
  return { template: template[0].toUpperCase() + template.slice(1), params };
}

// WikiTree keeps a picture in folders named after the MD5 of its file name: X.png is in /9/9b/.
const folder = (image) => createHash("md5").update(image).digest("hex").slice(0, 2);

const file = process.argv[2];
if (!file) {
  console.error("Usage: node scripts/build-sticker-images.mjs path/to/spreadsheet.xlsx");
  process.exit(1);
}

const rows = readRows(file);
const pages = [...new Set(rows.map((row) => row.page))];
const unused = new Set(Object.keys(CORRECTIONS));
const seen = new Set();

const stickers = rows.map((row) => {
  const parsed = parseCode(row.code);
  if (!parsed) {
    problems.push(`${row.name}: can't read ${row.code}`);
    return null;
  }
  const correction = CORRECTIONS[row.image] || {};
  unused.delete(row.image);
  const params = { ...parsed.params, ...correction.params };
  const imageParam = IMAGE_PARAMS.find((key) => params[key]);
  if (!imageParam || params[imageParam] !== row.image) problems.push(`${row.name}: the code isn't for ${row.image}`);
  if (!/^[\w.-]+\.(png|jpe?g|gif)$/i.test(row.image)) problems.push(`${row.name}: odd image name ${row.image}`);
  if (seen.has(row.image)) problems.push(`${row.name}: ${row.image} is listed twice`);
  seen.add(row.image);
  for (const [key, value] of Object.entries(params)) {
    if (value.includes("…")) problems.push(`${row.name}: ${key} still has a … in it`);
    if (value === "") delete params[key];
  }
  const also = (row.notes.match(/Also: ([^;]*)/) || [])[1]?.replace(/\s*\([^)]*\)\s*$/, "").trim();
  const name = correction.name || row.name;
  // (wording made from the sticker's name, not found on the source page)
  const suggested = /wording is a suggestion/i.test(row.notes);
  return {
    name,
    ...(also && also !== name ? { also } : {}),
    template: parsed.template,
    folder: folder(row.image),
    params,
    page: pages.indexOf(row.page),
    ...(suggested ? { suggested } : {}),
    ...(correction.note ? { note: correction.note } : {}),
  };
});

if (problems.length) {
  console.error(problems.join("\n") + "\n\nNothing written.");
  process.exit(1);
}
for (const image of unused) console.warn("Correction no longer needed (no such image): " + image);

stickers.sort((a, b) => a.name.localeCompare(b.name, "en", { sensitivity: "base", numeric: true }));

// The pages the pictures were collected on, each credited beside its pictures.
const sources = pages.map((page) => {
  const slug = page.replace(/^https?:\/\/[^/]+\/wiki\//, "");
  return {
    page: slug,
    title: decodeURIComponent(slug)
      .replace(/^Space:/, "")
      .replace(/_/g, " "),
  };
});

// One sticker to a line, so a new version of the spreadsheet makes a readable diff.
writeFileSync(
  outputPath,
  `{\n"sources": [\n${sources.map((s) => JSON.stringify(s)).join(",\n")}\n],\n` +
    `"stickers": [\n${stickers.map((s) => JSON.stringify(s)).join(",\n")}\n]\n}\n`
);
console.log(`${stickers.length} stickers from ${sources.length} pages written.`);
