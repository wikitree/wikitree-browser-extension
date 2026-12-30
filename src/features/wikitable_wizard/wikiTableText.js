// Reads a wikitable's text into rows and cells, and writes the rows back.
import { getAttribute, listAttributes, removeAttributes, splitAttributes } from "./wikiAttributes.js";

const EXTENSION_TAG = /^<(nowiki|pre|ref|gallery|math)\b[^>]*>/i;

// Where the piece starting here ends, when it's one that a table's | and ! mean nothing in; otherwise -1
function findProtectedEnd(text, start) {
  if (text.startsWith("<!--", start)) {
    const end = text.indexOf("-->", start);
    return end === -1 ? -1 : end + 3;
  }
  if (text[start] === "<") {
    const tag = text.slice(start, start + 500).match(EXTENSION_TAG);
    if (!tag) return -1;
    if (tag[0].endsWith("/>")) return start + tag[0].length;
    const closing = new RegExp(`</${tag[1]}\\s*>`, "gi");
    closing.lastIndex = start + tag[0].length;
    return closing.exec(text) ? closing.lastIndex : -1;
  }
  if (text.startsWith("{{", start)) {
    let depth = 0;
    for (let i = start; i < text.length; i++) {
      if (text.startsWith("{{", i)) {
        depth++;
        i++;
      } else if (text.startsWith("}}", i)) {
        depth--;
        i++;
        if (!depth) return i + 1;
      } else if (text[i] === "<") {
        const end = findProtectedEnd(text, i);
        if (end !== -1) i = end - 1;
      }
    }
  }
  return -1;
}

// Swaps templates, references, comments and the like for short marks, so their | and line breaks aren't the table's
function protect(text) {
  const pieces = [];
  let masked = "";
  let from = 0;
  for (let i = 0; i < text.length; i++) {
    const end = text[i] === "<" || text[i] === "{" ? findProtectedEnd(text, i) : -1;
    if (end !== -1) {
      masked += `${text.slice(from, i)}\uE000${pieces.length}\uE001`;
      pieces.push(text.slice(i, end));
      from = end;
      i = end - 1;
    }
  }
  masked += text.slice(from);
  return { masked, restore: (part) => part.replace(/\uE000(\d+)\uE001/g, (mark, index) => pieces[index] ?? mark) };
}

/** The tables in some text, each whole, with any tables inside its cells. */
export function findTables(text) {
  const { masked, restore } = protect(text);
  const tables = [];
  const lines = masked.split("\n");
  const offsets = [];
  lines.reduce((offset, line, index) => {
    offsets[index] = offset;
    return offset + line.length + 1;
  }, 0);

  for (let i = 0; i < lines.length; i++) {
    if (!/^[\s:]*\{\|/.test(lines[i])) continue;
    let depth = 0;
    for (let j = i; j < lines.length; j++) {
      if (/^[\s:]*\{\|/.test(lines[j])) depth++;
      else if (/^\s*\|\}/.test(lines[j])) depth--;
      if (!depth) {
        tables.push(restore(masked.slice(offsets[i] + lines[i].indexOf("{|"), offsets[j] + lines[j].indexOf("|}") + 2)));
        i = j;
        break;
      }
    }
  }
  return tables;
}

/**
 * A table's text as {attributes, caption: {attributes, text}, rows: [{line, cells: [{attributes, text, colspan,
 * rowspan, isHeader}]}], stray}: line is the row's |- line, and stray is text that isn't in any cell.
 */
export function readTable(source) {
  const { masked, restore } = protect(source.replace(/\r\n?/g, "\n"));
  const table = { attributes: "", caption: { attributes: "", text: "" }, rows: [], stray: [] };
  let row = null;
  let open = null; // the cell or caption that a following line belongs to
  let depth = 0; // inside tables in a cell

  const startRow = (line) => {
    row = { line, cells: [] };
    table.rows.push(row);
    open = null;
  };

  const lines = masked.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (depth || (i && open && /^:*\s*\{\|/.test(line))) {
      open.text += `\n${lines[i]}`;
      if (/^:*\s*\{\|/.test(line)) depth++;
      else if (line.startsWith("|}")) depth--;
    } else if (line.startsWith("{|")) {
      table.attributes = restore(line.slice(2)).trim();
    } else if (line.startsWith("|}")) {
      break;
    } else if (line.startsWith("|+")) {
      open = table.caption;
      Object.assign(open, splitAttributes(line.slice(2)));
    } else if (line.startsWith("|-")) {
      startRow(restore(line));
    } else if (line.startsWith("|") || line.startsWith("!")) {
      if (!row) startRow("|-");
      const isHeader = line.startsWith("!");
      line
        .slice(1)
        .split(isHeader ? /!!|\|\|/ : "||")
        .forEach((part) => {
          open = { ...splitAttributes(part.trim().replace(/^\|/, "")), isHeader };
          row.cells.push(open);
        });
    } else if (open) {
      open.text += `\n${lines[i]}`;
    } else if (line) {
      table.stray.push(restore(line));
    }
  }

  table.caption.text = restore(table.caption.text).trimEnd();
  table.caption.attributes = restore(table.caption.attributes);
  table.rows = table.rows.filter(({ cells }) => cells.length);
  table.rows.forEach(({ cells }) =>
    cells.forEach((cell) => {
      const attributes = restore(cell.attributes);
      cell.text = restore(cell.text).trimEnd();
      cell.colspan = parseInt(getAttribute(attributes, "colspan"), 10) || 1;
      cell.rowspan = parseInt(getAttribute(attributes, "rowspan"), 10) || 1;
      cell.attributes = removeAttributes(attributes, ["colspan", "rowspan"]);
    })
  );
  return table;
}

/** A row's cells as lines of wikitext. A cell with several lines has to be followed by a new line, not by ||. */
export function writeCells(cells) {
  let written = "";
  let previous = null;
  cells.forEach((cell) => {
    const attributes = [
      cell.attributes,
      cell.colspan > 1 && `colspan="${cell.colspan}"`,
      cell.rowspan > 1 && `rowspan="${cell.rowspan}"`,
    ].filter(Boolean);
    const content = `${attributes.length ? `${attributes.join(" ")} |` : ""}${
      cell.text.startsWith("\n") ? "" : attributes.length ? " " : ""
    }${cell.text}`;
    const marker = cell.isHeader ? "!" : "|";
    const isSameLine = previous && previous.isHeader === cell.isHeader && !protect(previous.text).masked.includes("\n");
    written += isSameLine ? ` ${marker}${marker}` : `\n${marker}`;
    written += content.startsWith("\n") ? content : ` ${content}`;
    previous = cell;
  });
  return written;
}

/** Text made bold: each line by itself, inside any list marks, as bold ends with its line. Not a table's lines. */
export function makeBold(text) {
  const { masked, restore } = protect(text);
  const bold = masked
    .split("\n")
    .map((line) => (/^\s*(?:\{\||[|!])/.test(line) ? line : line.replace(/^([*#:;]*\s*)(.*\S)/, "$1'''$2'''")));
  return restore(bold.join("\n"));
}

const sameText = (a, b) => a.replace(/[ \t]+/g, "") === b.replace(/[ \t]+/g, "");
const sameAttributes = (a, b) => listAttributes(a).join() === listAttributes(b).join();

/** What's different in a table once it has been through the Wizard, as short descriptions. */
export function findLosses(before, after) {
  const losses = before.stray.map((text) => `This text isn't in any cell: ${text}`);
  if (!sameAttributes(before.attributes, after.attributes)) losses.push("Some of the settings on the table's first line");
  if (before.caption.text && !(sameText(before.caption.text, after.caption.text) && sameAttributes(before.caption.attributes, after.caption.attributes))) {
    losses.push("The caption");
  }
  before.rows.forEach((row, rowIndex) => {
    const other = after.rows[rowIndex];
    if (!other || other.cells.length !== row.cells.length) {
      losses.push(`Row ${rowIndex + 1}`);
      return;
    }
    if (!sameAttributes(row.line.replace(/^\|-+/, ""), other.line.replace(/^\|-+/, ""))) {
      losses.push(`The settings of row ${rowIndex + 1}`);
    }
    row.cells.forEach((cell, index) => {
      const otherCell = other.cells[index];
      if (
        !sameText(cell.text, otherCell.text) ||
        !sameAttributes(cell.attributes, otherCell.attributes) ||
        ["colspan", "rowspan", "isHeader"].some((name) => cell[name] !== otherCell[name])
      ) {
        losses.push(`Row ${rowIndex + 1}, cell ${index + 1}${cell.text ? `: ${cell.text.slice(0, 80)}` : ""}`);
      }
    });
  });
  return losses;
}
