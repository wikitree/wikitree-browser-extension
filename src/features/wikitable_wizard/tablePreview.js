// Shows roughly how a wikitable will look on the page. Templates and images stay as text.
import { mainDomain } from "../../core/pageType";
import { getBackground, listAttributes } from "./wikiAttributes.js";
import { findTables, readTable } from "./wikiTableText.js";

const ATTRIBUTES = [
  "align", "bgcolor", "border", "cellpadding", "cellspacing", "class", "height", "nowrap", "scope", "style", "valign", "width",
];
const SIMPLE_TAGS = /&lt;(\/?)(b|big|br|center|code|em|i|s|small|strong|sub|sup|u)\s*(\/?)&gt;/gi;

const escapeHtml = (text) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function setAttributes(element, attributes) {
  listAttributes(attributes).forEach((attribute) => {
    const [, name, value] = attribute.match(/^([^=]*)=?([\s\S]*)$/);
    if (!ATTRIBUTES.includes(name)) return;
    // (nothing that would load a file or leave the preview)
    const safeValue =
      name === "style"
        ? value
            .split(";")
            .filter((part) => part.trim() && !/url\s*\(|expression|position|z-index|@import|\\/i.test(part))
            // (or dark mode's colors would be on top)
            .map((part) => (/^\s*(?:color|background)/i.test(part) && !/!/.test(part) ? `${part} !important` : part))
            .join(";")
        : value;
    element.setAttribute(name, safeValue);
  });
  const background = getBackground(attributes);
  if (background) element.style.setProperty("background-color", background, "important");
}

function getInlineHtml(text, notes) {
  const kept = [];
  const keep = (html) => `\uE000${kept.push(html) - 1}\uE001`;
  const link = (url, words) => keep(`<a href="${escapeHtml(url)}" target="_blank" rel="noopener">`) + words + keep("</a>");

  const putBack = (part) => part.replace(/\uE000(\d+)\uE001/g, (_, index) => putBack(kept[index]));

  let html = text
    .replace(/[\uE000\uE001]/g, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<nowiki>([\s\S]*?)<\/nowiki>/gi, (_, plain) => keep(escapeHtml(plain)))
    .replace(/<ref\b[^>]*\/>|<ref\b[\s\S]*?<\/ref>/gi, () => keep(`<sup>[${++notes.count}]</sup>`))
    .replace(/\{\{(?:[^{}]|\{\{[^{}]*\}\})*\}\}/g, (template) => keep(`<code>${escapeHtml(template)}</code>`))
    .replace(/\[\[((?:Image|File):[^[\]]*)\]\]/gi, (_, image) => keep(`<code>${escapeHtml(image.split("|")[0])}</code>`))
    .replace(/\[\[([^[\]|]+)(?:\|([^[\]]*))?\]\]/g, (_, page, words) =>
      link(`https://${mainDomain}/wiki/${encodeURI(page.trim().replace(/^:/, "").replace(/ /g, "_"))}`, words || page)
    )
    .replace(/\[(https?:\/\/[^\s\]]+)(?:\s+([^\]]*))?\]/g, (_, url, words) => link(url, words || url))
    .replace(/https?:\/\/[^\s<>"\uE000]+/g, (url) => link(url, url));

  html = escapeHtml(html)
    .replace(SIMPLE_TAGS, "<$1$2$3>")
    .replace(/'''(.+?)'''/g, "<b>$1</b>")
    .replace(/''(.+?)''/g, "<i>$1</i>");
  return putBack(html);
}

// Lines like "* a" and "** b", as [marks, html]
function getListHtml(items) {
  let html = "";
  for (let i = 0; i < items.length; ) {
    const type = items[i][0][0];
    const [list, item] = { "*": ["ul", "li"], "#": ["ol", "li"] }[type] || ["dl", type === ";" ? "dt" : "dd"];
    html += `<${list}>`;
    while (i < items.length && items[i][0][0] === type) {
      const own = items[i][0].length === 1 ? items[i++][1] : "";
      const inner = [];
      while (i < items.length && items[i][0][0] === type && items[i][0].length > 1) {
        inner.push([items[i][0].slice(1), items[i][1]]);
        i++;
      }
      html += `<${item}>${own}${inner.length ? getListHtml(inner) : ""}</${item}>`;
    }
    html += `</${list}>`;
  }
  return html;
}

function getCellHtml(text, notes) {
  const inside = [];
  let rest = text;
  findTables(text).forEach((table) => {
    rest = rest.replace(table, () => `\uE002${inside.push(buildTable(table, notes).outerHTML) - 1}\uE003`);
  });

  let html = "";
  let list = [];
  const endList = () => {
    html += getListHtml(list);
    list = [];
  };
  rest.split("\n").forEach((line, index) => {
    const marks = index && line.match(/^[*#:;]+/)?.[0];
    if (marks) {
      list.push([marks, getInlineHtml(line.slice(marks.length), notes)]);
      return;
    }
    endList();
    html += line.trim() ? `${getInlineHtml(line, notes)} ` : index && html ? "<br><br>" : "";
  });
  endList();
  return html.trimEnd().replace(/\uE002(\d+)\uE003/g, (_, index) => inside[index]);
}

/** A <table> showing the wikitext of a table. */
export function buildTable(wikitext, notes = { count: 0 }) {
  const { attributes, caption, rows } = readTable(wikitext);
  const table = document.createElement("table");
  setAttributes(table, attributes);
  if (caption.text) {
    const element = table.createCaption();
    setAttributes(element, caption.attributes);
    element.innerHTML = getInlineHtml(caption.text, notes);
  }
  const body = table.createTBody();
  rows.forEach((row) => {
    const tr = body.insertRow();
    setAttributes(tr, row.line.replace(/^\|-+/, ""));
    row.cells.forEach((cell) => {
      const element = document.createElement(cell.isHeader ? "th" : "td");
      setAttributes(element, cell.attributes);
      element.colSpan = cell.colspan;
      element.rowSpan = cell.rowspan;
      element.innerHTML = getCellHtml(cell.text, notes);
      tr.append(element);
    });
  });
  return table;
}
