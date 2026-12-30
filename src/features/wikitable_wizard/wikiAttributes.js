// Reads and changes the attributes of a wikitable's table, row, cell and caption lines (style="…", align=…).
// Anything not asked about is left as it was written.
import colorNameToHex from "./html_colors.json";

const ATTRIBUTE = /([\w:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"']+)))?/g;
const ONLY_ATTRIBUTES = /^(?:\s*(?:[\w:-]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'[\]{}<>]+)|nowrap)(?=\s|$))+\s*$/i;
const BACKGROUND = /^\s*background(?:-color)?\s*:\s*(.+?)\s*$/i;

/** The value of an attribute ("" when it isn't there). */
export function getAttribute(attributes, name) {
  for (const match of (attributes || "").matchAll(ATTRIBUTE)) {
    if (match[1].toLowerCase() === name) return match[2] ?? match[3] ?? match[4] ?? "";
  }
  return "";
}

/** The attributes without the named ones. */
export function removeAttributes(attributes, names) {
  return (attributes || "")
    .replace(ATTRIBUTE, (whole, name) => (names.includes(name.toLowerCase()) ? "" : whole))
    .replace(/^\s+|\s+$/g, "");
}

/** The attributes as sorted "name=value" strings, the same however they were quoted, ordered and spaced. */
export function listAttributes(attributes) {
  const listed = [...(attributes || "").matchAll(ATTRIBUTE)].map(([, name, ...values]) => {
    const value = values.find((part) => part !== undefined) ?? "";
    return `${name.toLowerCase()}=${name.toLowerCase() === "class" ? value.trim().split(/\s+/).sort().join(" ") : value}`;
  });
  return listed.sort();
}

/** Splits `style="…" | text` into its attributes and text. Text with a pipe of its own ([[A-1|Ann]]) is all text. */
export function splitAttributes(content) {
  const pipeIndex = content.indexOf("|");
  if (pipeIndex !== -1 && ONLY_ATTRIBUTES.test(content.slice(0, pipeIndex))) {
    return { attributes: content.slice(0, pipeIndex).trim(), text: content.slice(pipeIndex + 1).trim() };
  }
  return { attributes: "", text: content.trim() };
}

/** A colour as #rrggbb, for a colour input, or "" when it isn't a plain colour. */
export function toHexColor(value) {
  const color = (value || "").trim().toLowerCase();
  if (/^#?[0-9a-f]{6}$/.test(color)) return `#${color.replace("#", "")}`;
  if (/^#[0-9a-f]{3}$/.test(color)) return color.replace(/[0-9a-f]/g, "$&$&");
  const rgb = color.match(/^rgb\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*\)$/);
  if (rgb) {
    return `#${rgb
      .slice(1)
      .map((part) => Math.min(Number(part), 255).toString(16).padStart(2, "0"))
      .join("")}`;
  }
  return Object.prototype.hasOwnProperty.call(colorNameToHex, color) ? colorNameToHex[color].toLowerCase() : "";
}

function plainBackground(declaration) {
  const match = declaration.match(BACKGROUND);
  return match ? toHexColor(match[1]) : "";
}

/** A row's background colour as #rrggbb, from its style or bgcolor, or "" when it has none. */
export function getBackground(attributes) {
  const backgrounds = getAttribute(attributes, "style").split(";").map(plainBackground).filter(Boolean);
  return backgrounds.pop() || toHexColor(getAttribute(attributes, "bgcolor"));
}

const TEXT_STYLES = [
  "color",
  "font-family",
  "font-size",
  "font-style",
  "font-variant",
  "font-weight",
  "letter-spacing",
  "text-align",
  "text-decoration",
  "text-transform",
];

/** How the attributes make text look, as {property: value}, for showing it in the Wizard's boxes. */
export function getTextStyles(attributes) {
  const styles = {};
  const align = getAttribute(attributes, "align").toLowerCase();
  if (["left", "center", "right"].includes(align)) styles["text-align"] = align;
  getAttribute(attributes, "style")
    .split(";")
    .forEach((declaration) => {
      const [, name, value] = declaration.match(/^\s*([\w-]+)\s*:\s*(.+?)\s*(?:!\s*important\s*)?$/i) || [];
      if (name && TEXT_STYLES.includes(name.toLowerCase())) styles[name.toLowerCase()] = value;
    });
  return styles;
}

function styleDeclarations(attributes) {
  return getAttribute(attributes, "style")
    .split(";")
    .filter((declaration) => declaration.trim());
}

// The attributes with the style's declarations replaced, where the style was (or at the end when there was none).
function setStyle(attributes, declarations) {
  const style = declarations.join(";").trim();
  const quote = style.includes('"') ? "'" : '"';
  let toWrite = style ? `style=${quote}${style}${quote}` : "";
  const result = (attributes || "").replace(ATTRIBUTE, (whole, name) => {
    if (name.toLowerCase() !== "style") return whole;
    const written = toWrite;
    toWrite = "";
    return written;
  });
  return `${result.trim()} ${toWrite}`.trim();
}

/** The attributes with the background colour changed (color "" takes it away), in the style if it was there. */
export function setBackground(attributes, color) {
  const withoutBgcolor = removeAttributes(attributes, ["bgcolor"]);
  const declarations = styleDeclarations(attributes);
  if (!declarations.some((declaration) => BACKGROUND.test(declaration))) {
    return color ? `${withoutBgcolor} bgcolor=${color}`.trim() : withoutBgcolor;
  }
  const others = declarations.filter((declaration) => !plainBackground(declaration));
  if (color) others.push(` background-color:${color}`);
  return setStyle(withoutBgcolor, others);
}

/** The attributes with the text colour changed (color "" takes it away). There is only the style for this. */
export function setTextColor(attributes, color) {
  const others = styleDeclarations(attributes).filter((declaration) => !/^\s*color\s*:/i.test(declaration));
  if (color) others.push(`${others.length ? " " : ""}color:${color}`);
  return setStyle(attributes, others);
}

/** The attributes with the alignment changed ("" takes it away). */
export function setAlignment(attributes, align) {
  const declarations = styleDeclarations(attributes);
  const others = declarations.filter((declaration) => !/^\s*text-align\s*:/i.test(declaration));
  const result = removeAttributes(others.length < declarations.length ? setStyle(attributes, others) : attributes, ["align"]);
  return align ? `${result} align=${align}`.trim() : result;
}

/** How well text shows on a background, from 1 (not at all) to 21 (black on white), as WCAG 2 measures it. */
export function contrastRatio(textColor, background) {
  const [darker, lighter] = [textColor, background]
    .map((color) => {
      const [red, green, blue] = [1, 3, 5]
        .map((start) => parseInt(color.slice(start, start + 2), 16) / 255)
        .map((part) => (part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4));
      return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
    })
    .sort((a, b) => a - b);
  return (lighter + 0.05) / (darker + 0.05);
}

/**
 * The attributes of a |- line. The Wizard used to write a row's style="color:red" as |-color:red
 * (until 2026-12-30), so that is read as the style it was.
 */
export function getRowAttributes(line) {
  const attributes = line.replace(/^\|-+/, "").trim();
  const broken = attributes.match(/^([a-z-]+\s*:[^="]*?)(\s+bgcolor=\S+)?$/i);
  return broken ? `style="${broken[1]}"${broken[2] || ""}` : attributes;
}
