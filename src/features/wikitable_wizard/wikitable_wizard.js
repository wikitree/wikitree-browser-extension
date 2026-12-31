import $ from "jquery";
import "jquery-ui/ui/widgets/draggable";
import "jquery-ui/ui/widgets/sortable";
import "jquery-ui/ui/widgets/droppable";
import "./wikitable_wizard.css";
import { showCopyMessage } from "../access_keys/access_keys";
import { analyzeColumns } from "../auto_bio/columnAnalysisUtils";
import { stateInfo } from "./us_states.js"; // Import the state information
import { generateRowHash } from "./rowHash.js";
import {
  contrastRatio,
  getAttribute,
  getBackground,
  getRowAttributes,
  getTextStyles,
  removeAttributes,
  setAlignment,
  setBackground,
  setTextColor,
  toHexColor,
} from "./wikiAttributes.js";
import { parseSeparatedValues } from "./separatedValues";
import { getSortedOrder, looksLikeHeadings } from "./columnSort.js";
import { buildTable } from "./tablePreview.js";
import { findLosses, findTables, makeBold, readTable, writeCells } from "./wikiTableText.js";
import { shouldInitializeFeature, getFeatureOptions } from "../../core/options/options_storage";
import { mainDomain, isProfileEdit, isProfileAddRelative, isSpaceEdit } from "../../core/pageType";
import { readFromClipboard, copyToClipboard } from "../../core/clipboard.js";
import { enhancedEditorOn, readEnhancedEditor, writeEnhancedEditor } from "../../core/enhancedEditor.js";

const headerItems = [
  "Name",
  "Age",
  "Marital Status",
  "Position",
  "Occupation",
  "Birth Place",
  "Race",
  "Gender",
  "Link",
  "Burial Place",
];
let parsedData = [];
// The dots are drawn in the CSS; setupSorting gives the handles their tooltips
const darkModeBgColor = "#36393f"; // (darkMode.css)
const rowHandle = `<span class="handle" role="button"></span>`;
const columnHandle = `<th class="wtw-col-handle"><button type="button" class="wtw-sort" title="Sort the rows by this column (click again to reverse)" aria-label="Sort by this column">&#8645;</button></th>`;
const rowBoldCell = `<td class="rowBoldCell">${rowHandle}<input type="checkbox" class="rowBold"></td>`;
const noBgColor = "#ffffff";
const noTextColor = "#000000";
// The browser's color picker offers these first. The text colors are readable on white, and black is on the backgrounds.
const textColors = {
  "Black (no color)": noTextColor,
  Gray: "#595959",
  Red: "#c00000",
  Orange: "#b34700",
  "Dark yellow": "#806600",
  Green: "#006400",
  Teal: "#006b6b",
  Blue: "#0000cc",
  Purple: "#800080",
  Pink: "#b8005c",
};
const bgColors = {
  "White (no color)": noBgColor,
  Gray: "#e6e6e6",
  Red: "#ffd6d6",
  Orange: "#ffe0b8",
  Yellow: "#fff7b0",
  Green: "#e1f0b4",
  Teal: "#c8f0ec",
  Blue: "#d3e5ff",
  Purple: "#e8d9f7",
  Pink: "#ffd9ec",
};
const getColorListHtml = (id, colors) =>
  `<datalist id="${id}">${Object.entries(colors)
    .map(([name, color]) => `<option value="${color}" label="${name}"></option>`)
    .join("")}</datalist>`;
const getRowColorInputsHtml = (bgColor = noBgColor, textColor = noTextColor) =>
  `<input type="color" class="rowBgColor" list="wikitableWizardBgColors" value="${bgColor}" title="Background color for the row (white for none)" aria-label="Row background color"><input type="color" class="rowTextColor" list="wikitableWizardTextColors" value="${textColor}" title="Text color for the row (black for none)" aria-label="Row text color"><button type="button" class="rowTextReset" title="Remove the text color from this row" aria-label="Remove the text color from this row">&times;</button>`;
const rowColorsCell = `<td class="rowColorsCell">${getRowColorInputsHtml()}</td>`;
const emptyCell = `<td><input type="text" class="cell"></td>`;

// What the imported table's {| and |+ lines had that the Wizard has no control for; written back as it was
const noTableExtras = { classes: [], attributes: "", captionAttributes: "" };
let tableExtras = noTableExtras;

const mergedCellClass = "wtw-merged-cell";
const mergedPlaceholderClass = "wtw-merged-placeholder";

// A cell's box has one line, so this stands for a line break in it (something else when the table has a ↵ in it)
let lineBreak = "↵";
const toBoxText = (text) => String(text ?? "").replace(/\r\n?|\n/g, lineBreak);
const fromBoxText = (text) => text.split(lineBreak).join("\n");

function escapeAttribute(value) {
  return String(value).replace(/&/g, "&amp;").replace(/"/g, "&quot;");
}

function getTextInputHtml(value = "", bgColor = "#ffffff", isBold = false) {
  return `<input type="text" class="cell" value="${escapeAttribute(value)}" style="background-color:${bgColor};${
    isBold ? "font-weight:bold;" : ""
  }">`;
}

function getDataCellHtml({
  value = "",
  bgColor = "#ffffff",
  isBold = false,
  colspan = 1,
  rowspan = 1,
  attributes = "",
  isHeader = false,
  isPlaceholder = false,
  isFiller = false,
  masterRow = "",
  masterCol = "",
} = {}) {
  if (isPlaceholder) {
    return `<td class="${mergedPlaceholderClass}" data-merge-placeholder="true" data-merge-master-row="${masterRow}" data-merge-master-col="${masterCol}"></td>`;
  }

  const spanAttrs = `${colspan > 1 ? ` colspan="${colspan}"` : ""}${rowspan > 1 ? ` rowspan="${rowspan}"` : ""}`;
  const mergedClass = colspan > 1 || rowspan > 1 ? ` class="${mergedCellClass}"` : "";
  const keptAttributes = attributes ? ` data-cell-attributes="${escapeAttribute(attributes)}"` : "";
  const header = isHeader ? ` data-header="true"` : "";
  const filler = isFiller ? ` data-filler="true"` : "";
  return `<td${mergedClass}${spanAttrs}${header}${filler}${keptAttributes}>${getTextInputHtml(value, bgColor, isBold)}</td>`;
}

function normalizeWikiCell(cell) {
  if (typeof cell === "string") {
    return { text: cell, colspan: 1, rowspan: 1, attributes: "", isHeader: false };
  }

  return {
    text: cell?.text || "",
    colspan: parseInt(cell?.colspan, 10) || 1,
    rowspan: parseInt(cell?.rowspan, 10) || 1,
    attributes: cell?.attributes || "",
    isHeader: Boolean(cell?.isHeader),
  };
}

function buildRenderMatrix(rows) {
  const matrix = [];

  rows.forEach((row, rowIndex) => {
    if (!matrix[rowIndex]) {
      matrix[rowIndex] = [];
    }

    let colIndex = 0;
    row.cells.map(normalizeWikiCell).forEach((cell) => {
      while (matrix[rowIndex][colIndex]) {
        colIndex++;
      }

      for (let rowOffset = 0; rowOffset < cell.rowspan; rowOffset++) {
        if (!matrix[rowIndex + rowOffset]) {
          matrix[rowIndex + rowOffset] = [];
        }

        for (let colOffset = 0; colOffset < cell.colspan; colOffset++) {
          matrix[rowIndex + rowOffset][colIndex + colOffset] =
            rowOffset === 0 && colOffset === 0
              ? { type: "master", cell }
              : { type: "placeholder", masterRow: rowIndex, masterCol: colIndex };
        }
      }

      colIndex += cell.colspan;
    });
  });

  // Rows can be shorter than others: the cells they don't have can be filled in here too
  const columnCount = Math.max(0, ...matrix.map((row) => row.length));
  return matrix.map((row) => Array.from({ length: columnCount }, (_, index) => row[index] || { type: "filler" }));
}

function getCellColSpan(cell) {
  return parseInt(cell.attr("colspan"), 10) || 1;
}

function getCellRowSpan(cell) {
  return parseInt(cell.attr("rowspan"), 10) || 1;
}

function isMergedPlaceholder(cell) {
  return cell.hasClass(mergedPlaceholderClass) || cell.attr("data-merge-placeholder") === "true";
}

function hasCellSpan(cell) {
  return getCellColSpan(cell) > 1 || getCellRowSpan(cell) > 1;
}

function tableHasMergedCells() {
  return (
    $(
      `#wikitableWizardTable tbody td.${mergedPlaceholderClass}, #wikitableWizardTable tbody td[colspan], #wikitableWizardTable tbody td[rowspan]`
    ).length > 0
  );
}

function syncMergedCellInputHeights() {
  const tableBody = $("#wikitableWizardTable tbody");

  // Clear stale inline heights left behind after unmerge operations.
  tableBody.find("td input[type=text]").css("height", "");

  const mergedCells = tableBody.find("td.wtw-merged-cell");

  mergedCells.each(function () {
    const cell = $(this);
    const input = cell.find("input[type=text]").first();
    if (!input.length) {
      return;
    }

    if (getCellRowSpan(cell) > 1) {
      input.css("height", `${Math.max(cell.innerHeight(), 0)}px`);
    }
  });
}

function scheduleMergedCellInputSync() {
  window.requestAnimationFrame(() => {
    syncMergedCellInputHeights();
  });
}

function getDataCellAt(rowIndex, columnIndex) {
  return $("#wikitableWizardTable tbody tr")
    .eq(rowIndex)
    .find("td")
    .eq(columnIndex + 2);
}

function setCellSpan(cell, colspan = 1, rowspan = 1) {
  if (colspan > 1) {
    cell.attr("colspan", colspan);
  } else {
    cell.removeAttr("colspan");
  }

  if (rowspan > 1) {
    cell.attr("rowspan", rowspan);
  } else {
    cell.removeAttr("rowspan");
  }

  cell.toggleClass(mergedCellClass, colspan > 1 || rowspan > 1);
}

function setPlaceholderCell(cell, masterRow, masterCol) {
  cell
    .removeAttr("colspan")
    .removeAttr("rowspan")
    .removeAttr("data-cell-attributes")
    .removeAttr("data-header")
    .removeClass(mergedCellClass)
    .addClass(mergedPlaceholderClass)
    .attr("data-merge-placeholder", "true")
    .attr("data-merge-master-row", masterRow)
    .attr("data-merge-master-col", masterCol)
    .empty();
}

function restoreEditableCell(cell, row) {
  const isBold = row.find(".rowBold").prop("checked");
  const bgColor = row.find(".rowBgColor").val() || "#ffffff";
  cell
    .removeAttr("data-merge-placeholder")
    .removeAttr("data-merge-master-row")
    .removeAttr("data-merge-master-col")
    .removeClass(`${mergedPlaceholderClass} ${mergedCellClass}`)
    .removeAttr("colspan")
    .removeAttr("rowspan")
    .html(getTextInputHtml("", bgColor, isBold));
}

function rowHasMergedCoverage(row) {
  return row.find(`td.${mergedPlaceholderClass}, td[colspan], td[rowspan]`).length > 0;
}

function columnHasMergedCoverage(columnIndex) {
  let hasMergedCoverage = false;

  $("#wikitableWizardTable tbody tr").each(function () {
    const cell = $(this).find("td").eq(columnIndex);
    if (!cell.length) {
      return;
    }

    if (isMergedPlaceholder(cell) || hasCellSpan(cell)) {
      hasMergedCoverage = true;
      return false;
    }

    return undefined;
  });

  return hasMergedCoverage;
}

function collectMergeRangeText(startRow, startCol, rowCount, colCount) {
  const texts = [];

  for (let rowOffset = 0; rowOffset < rowCount; rowOffset++) {
    for (let colOffset = 0; colOffset < colCount; colOffset++) {
      const cell = getDataCellAt(startRow + rowOffset, startCol + colOffset);
      if (!cell.length || isMergedPlaceholder(cell)) {
        continue;
      }

      const textValue = (cell.find("input[type=text]").val() || "").trim();
      if (textValue !== "") {
        texts.push(textValue);
      }
    }
  }

  return texts;
}

function canMergeRange(startRow, startCol, rowCount, colCount) {
  for (let rowOffset = 0; rowOffset < rowCount; rowOffset++) {
    for (let colOffset = 0; colOffset < colCount; colOffset++) {
      const cell = getDataCellAt(startRow + rowOffset, startCol + colOffset);
      if (!cell.length || isMergedPlaceholder(cell)) {
        return false;
      }
    }
  }

  return true;
}

function getMaxMergeRightCells(cell) {
  const row = cell.closest("tr");
  const rowIndex = row.index();
  const dataColumnIndex = cell.index() - 2;
  const currentRowSpan = getCellRowSpan(cell);
  let nextColumnIndex = dataColumnIndex + getCellColSpan(cell);
  let maxMergeableCells = 0;

  while (true) {
    const adjacentCell = getDataCellAt(rowIndex, nextColumnIndex);
    if (!adjacentCell.length || isMergedPlaceholder(adjacentCell)) {
      break;
    }

    if (getCellRowSpan(adjacentCell) !== currentRowSpan) {
      break;
    }

    const adjacentColSpan = getCellColSpan(adjacentCell);
    if (!canMergeRange(rowIndex, nextColumnIndex, currentRowSpan, adjacentColSpan)) {
      break;
    }

    maxMergeableCells += adjacentColSpan;
    nextColumnIndex += adjacentColSpan;
  }

  return maxMergeableCells;
}

function getMaxMergeDownCells(cell) {
  const row = cell.closest("tr");
  const rowIndex = row.index();
  const dataColumnIndex = cell.index() - 2;
  const currentColSpan = getCellColSpan(cell);
  let nextRowIndex = rowIndex + getCellRowSpan(cell);
  let maxMergeableCells = 0;

  while (true) {
    const adjacentCell = getDataCellAt(nextRowIndex, dataColumnIndex);
    if (!adjacentCell.length || isMergedPlaceholder(adjacentCell)) {
      break;
    }

    if (getCellColSpan(adjacentCell) !== currentColSpan) {
      break;
    }

    const adjacentRowSpan = getCellRowSpan(adjacentCell);
    if (!canMergeRange(nextRowIndex, dataColumnIndex, adjacentRowSpan, currentColSpan)) {
      break;
    }

    maxMergeableCells += adjacentRowSpan;
    nextRowIndex += adjacentRowSpan;
  }

  return maxMergeableCells;
}

function appendMergedText(baseCell, absorbedTexts, separator = ", ") {
  const baseInput = baseCell.find("input[type=text]");
  const baseText = (baseInput.val() || "").trim();
  const mergedParts = [baseText, ...absorbedTexts].filter((part) => part !== "");

  if (mergedParts.length > 0) {
    baseInput.val(mergedParts.join(separator));
    baseInput.trigger("change");
  }
}

function mergeCellRight(cell) {
  const row = cell.closest("tr");
  const rowIndex = row.index();
  const dataColumnIndex = cell.index() - 2;
  const currentColSpan = getCellColSpan(cell);
  const currentRowSpan = getCellRowSpan(cell);
  const adjacentCell = getDataCellAt(rowIndex, dataColumnIndex + currentColSpan);

  if (!adjacentCell.length || isMergedPlaceholder(adjacentCell)) {
    return false;
  }

  if (getCellRowSpan(adjacentCell) !== currentRowSpan) {
    return false;
  }

  const adjacentColSpan = getCellColSpan(adjacentCell);
  if (!canMergeRange(rowIndex, dataColumnIndex + currentColSpan, currentRowSpan, adjacentColSpan)) {
    return false;
  }
  const absorbedTexts = collectMergeRangeText(
    rowIndex,
    dataColumnIndex + currentColSpan,
    currentRowSpan,
    adjacentColSpan
  );
  appendMergedText(cell, absorbedTexts);

  for (let rowOffset = 0; rowOffset < currentRowSpan; rowOffset++) {
    for (let colOffset = 0; colOffset < adjacentColSpan; colOffset++) {
      const targetCell = getDataCellAt(rowIndex + rowOffset, dataColumnIndex + currentColSpan + colOffset);
      setPlaceholderCell(targetCell, rowIndex, dataColumnIndex);
    }
  }

  setCellSpan(cell, currentColSpan + adjacentColSpan, currentRowSpan);
  scheduleMergedCellInputSync();
  return true;
}

function mergeCellDown(cell) {
  const row = cell.closest("tr");
  const rowIndex = row.index();
  const dataColumnIndex = cell.index() - 2;
  const currentColSpan = getCellColSpan(cell);
  const currentRowSpan = getCellRowSpan(cell);
  const adjacentCell = getDataCellAt(rowIndex + currentRowSpan, dataColumnIndex);

  if (!adjacentCell.length || isMergedPlaceholder(adjacentCell)) {
    return false;
  }

  if (getCellColSpan(adjacentCell) !== currentColSpan) {
    return false;
  }

  const adjacentRowSpan = getCellRowSpan(adjacentCell);
  if (!canMergeRange(rowIndex + currentRowSpan, dataColumnIndex, adjacentRowSpan, currentColSpan)) {
    return false;
  }
  const absorbedTexts = collectMergeRangeText(
    rowIndex + currentRowSpan,
    dataColumnIndex,
    adjacentRowSpan,
    currentColSpan
  );
  appendMergedText(cell, absorbedTexts);

  for (let rowOffset = 0; rowOffset < adjacentRowSpan; rowOffset++) {
    for (let colOffset = 0; colOffset < currentColSpan; colOffset++) {
      const targetCell = getDataCellAt(rowIndex + currentRowSpan + rowOffset, dataColumnIndex + colOffset);
      setPlaceholderCell(targetCell, rowIndex, dataColumnIndex);
    }
  }

  setCellSpan(cell, currentColSpan, currentRowSpan + adjacentRowSpan);
  scheduleMergedCellInputSync();
  return true;
}

function mergeCellRightByCount(cell, count) {
  for (let i = 0; i < count; i++) {
    if (!mergeCellRight(cell)) {
      return false;
    }
  }

  return true;
}

function mergeCellDownByCount(cell, count) {
  for (let i = 0; i < count; i++) {
    if (!mergeCellDown(cell)) {
      return false;
    }
  }

  return true;
}

function unmergeCell(cell) {
  const row = cell.closest("tr");
  const rowIndex = row.index();
  const dataColumnIndex = cell.index() - 2;
  const currentColSpan = getCellColSpan(cell);
  const currentRowSpan = getCellRowSpan(cell);

  if (currentColSpan === 1 && currentRowSpan === 1) {
    return false;
  }

  const mergedText = (cell.find("input[type=text]").val() || "").trim();
  const splitValues = mergedText
    ? mergedText
        .split(",")
        .map((part) => part.trim())
        .filter((part) => part !== "")
    : [];
  const totalCells = currentColSpan * currentRowSpan;
  const distributedValues = new Array(totalCells).fill("");

  for (let i = 0; i < Math.min(splitValues.length, totalCells); i++) {
    distributedValues[i] = splitValues[i];
  }

  if (splitValues.length > totalCells) {
    distributedValues[totalCells - 1] = splitValues.slice(totalCells - 1).join(", ");
  }

  setCellSpan(cell, 1, 1);
  cell.find("input[type=text]").val(distributedValues[0]).trigger("change");

  let valueIndex = 1;
  for (let rowOffset = 0; rowOffset < currentRowSpan; rowOffset++) {
    const targetRow = $("#wikitableWizardTable tbody tr").eq(rowIndex + rowOffset);
    for (let colOffset = 0; colOffset < currentColSpan; colOffset++) {
      if (rowOffset === 0 && colOffset === 0) {
        continue;
      }

      const targetCell = getDataCellAt(rowIndex + rowOffset, dataColumnIndex + colOffset);
      restoreEditableCell(targetCell, targetRow);
      targetCell
        .find("input[type=text]")
        .val(distributedValues[valueIndex] || "")
        .trigger("change");
      valueIndex++;
    }
  }

  scheduleMergedCellInputSync();
  return true;
}

function parseWikiTableData(data) {
  const table = readTable(data);
  const tableAttributes = table.attributes;
  lineBreak = ["↵", "⏎", "¶"].find((mark) => !data.includes(mark)) || "↵";

  const wholeCaption = table.caption.text.match(/^'''((?:(?!''')[^\n])+)'''$/);
  const tableData = {
    caption: toBoxText(wholeCaption ? wholeCaption[1].trim() : table.caption.text),
    isCaptionBold: Boolean(wholeCaption),
  };

  tableData.rows = table.rows.map(({ line, cells }, rowIndex) => {
    const attributes = getRowAttributes(line);
    const isEmpty = cells.every((cell) => !cell.text);
    const isBold = !isEmpty && cells.every((cell) => !cell.text || /^'''(?:(?!''')[^\n])+'''$/.test(cell.text));
    // The "Use first row as headers" box looks after a first row that's all headers
    const isHeader = rowIndex === 0 && cells.every((cell) => cell.isHeader);
    return {
      attributes,
      bgColor: getBackground(attributes) || noBgColor,
      isBold,
      isEmpty,
      isHeader,
      cells: cells.map((cell) => ({
        ...cell,
        isHeader: cell.isHeader && !isHeader,
        text: toBoxText(isBold ? cell.text.slice(3, -3).trim() : cell.text),
      })),
    };
  });

  addHashesToRows(tableData.rows);

  // Values the Wizard's own controls can't show (width="50%", border="1px") stay with the other attributes
  const classes = getAttribute(tableAttributes, "class").split(/\s+/).filter(Boolean);
  const number = (name) => (/^\d+$/.test(getAttribute(tableAttributes, name)) ? getAttribute(tableAttributes, name) : "");
  const borderWidth = number("border");
  const cellPadding = number("cellpadding");
  const isFullWidth = getAttribute(tableAttributes, "width") === "100%";
  const shownByControls = [
    "class",
    borderWidth && "border",
    cellPadding && "cellpadding",
    isFullWidth && "width",
  ].filter(Boolean);

  return {
    borderWidth,
    cellPadding,
    data: tableData,
    isSortable: classes.includes("sortable"),
    isFullWidth,
    isWikitableClass: classes.includes("wikitable"),
    extras: {
      classes: classes.filter((name) => name !== "wikitable" && name !== "sortable"),
      attributes: removeAttributes(tableAttributes, shownByControls),
      captionAttributes: table.caption.attributes,
    },
  };
}

// Trigger file input when the button is clicked
$(document).on("click", "#wikitableWizardOpenFile", function () {
  $("#wikitableWizardFileInput").trigger("click");
});

// Handle file input change event
$(document).on("change", "#wikitableWizardFileInput", function (e) {
  const file = e.target.files[0];
  e.target.value = ""; // (so the same file can be opened again)
  if (file) handleFile(file);
});

function handleFile(file) {
  const isTextFile = /\.(csv|tsv|txt)$/i.test(file.name);
  if (!isTextFile && !/\.(xlsx?|ods)$/i.test(file.name)) {
    showCopyMessage("The Wizard can open Excel, ODS, CSV, TSV and text files.", 1);
    return;
  }
  const reader = new FileReader();

  reader.onload = function (e) {
    const fileData = e.target.result;
    const fileName = file.name.toLowerCase();

    // Handle different file types
    if (/\.xlsx?$/.test(fileName)) {
      processXlsxFile(fileData).catch((err) => {
        console.error("Error reading Excel file:", err);
        showCopyMessage("That file couldn't be read.", 1);
      });
    } else if (fileName.endsWith(".ods")) {
      processOdsFile(fileData); // ODS handler
    } else if (isTextFile) {
      processCsvOrTxtFile(fileData, fileName); // CSV or plain text handler
    }
  };

  // Use readAsText() for CSV and TXT files
  if (isTextFile) {
    reader.readAsText(file);
  } else {
    reader.readAsArrayBuffer(file); // For XLSX and ODS
  }
}

// CSV or TXT file processor
function processCsvOrTxtFile(fileData, fileName) {
  // (some countries' spreadsheets put semicolons in their CSV files)
  const firstLine = fileData.split("\n")[0];
  const separator = fileName.endsWith(".tsv") ? "\t" : firstLine.includes(",") || !firstLine.includes(";") ? "," : ";";
  const parsedData = fileName.endsWith(".txt")
    ? parseDelimitedText(fileData)
    : parseSeparatedValues(fileData, separator);

  renderTableFromData(parsedData); // Render the parsed data into your table
}

// xlsx and jszip are big, so they load only when a spreadsheet is opened (the "sheets" cache group in webpack.common.js)
function loadXlsx() {
  return import("xlsx");
}

function loadJSZip() {
  return import("jszip").then((module) => module.default);
}

// XLSX handler
async function processXlsxFile(fileData) {
  // Use xlsx.js to process XLSX and pass data to renderTableFromData
  const XLSX = await loadXlsx();
  const workbook = XLSX.read(fileData, { type: "array" });
  const sheet = workbook.Sheets[workbook.SheetNames[0]];
  const parsedData = XLSX.utils.sheet_to_json(sheet, { header: 1 });

  renderTableFromData(parsedData); // Render parsed data
}

function processOdsFile(fileData) {
  loadJSZip()
    .then((JSZip) => new JSZip().loadAsync(fileData))
    .then(function (zip) {
      return zip
        .file("content.xml")
        .async("string")
        .then(function (contentXml) {
          const parser = new DOMParser();
          const xmlDoc = parser.parseFromString(contentXml, "application/xml");

          // Use `getElementsByTagNameNS` to handle namespaces for extracting table rows
          const rows = xmlDoc.getElementsByTagNameNS("*", "table-row");
          const parsedData = [];

          Array.from(rows).forEach((row) => {
            const cells = row.getElementsByTagNameNS("*", "table-cell");
            const rowData = [];
            Array.from(cells).forEach((cell) => {
              const cellValue = cell.textContent || "";
              rowData.push(cellValue);
            });
            parsedData.push(rowData);
          });

          renderTableFromData(parsedData); // Use your render function to display the parsed data
        });
    })
    .catch(function (err) {
      console.error("Error reading ODS file:", err);
      showCopyMessage("That file couldn't be read.", 1);
    });
}

function renderTableFromData(parsedData, wikiTableData = null) {
  const theTableBody = $("#wikitableWizardTable tbody");
  let headerRow = [];
  const hadContent = $("#wikitableWizardTable .cell").get().some((input) => input.value);
  if (!wikiTableData) lineBreak = "↵";
  showWarning();

  // Clear previous table data
  theTableBody.empty();
  tableExtras = wikiTableData?.extras || noTableExtras;

  // Handle Wikitable format
  if (wikiTableData) {
    console.log("Rendering Wikitable format.");
    const renderMatrix = buildRenderMatrix(wikiTableData.data.rows);
    wikiTableData.data.rows.forEach((row, rowIndex) => {
      // The picker starts at the colour the row's text has, its own or the table's
      const textColor =
        toHexColor(getTextStyles(row.attributes).color || getTextStyles(tableExtras.attributes).color) || noTextColor;
      let rowHtml = `<tr data-row-hash="${row.hash}">
    <td class="rowBoldCell">${rowHandle}<input type="checkbox" class="rowBold"${
      row.isBold ? " checked" : ""
    }></td>
    <td class="rowColorsCell">${getRowColorInputsHtml(row.bgColor, textColor)}</td>`;
      (renderMatrix[rowIndex] || []).forEach((cellInfo) => {
        if (cellInfo.type === "placeholder") {
          rowHtml += `${getDataCellHtml({
            isPlaceholder: true,
            masterRow: cellInfo.masterRow,
            masterCol: cellInfo.masterCol,
          })}\n`;
          return;
        }

        if (cellInfo.type === "filler") {
          rowHtml += `${getDataCellHtml({ bgColor: row.bgColor || "#ffffff", isBold: row.isBold, isFiller: true })}\n`;
          return;
        }

        rowHtml += `${getDataCellHtml({
          value: cellInfo.cell.text,
          bgColor: row.bgColor || "#ffffff",
          isBold: row.isBold,
          colspan: cellInfo.cell.colspan,
          rowspan: cellInfo.cell.rowspan,
          attributes: cellInfo.cell.attributes,
          isHeader: cellInfo.cell.isHeader,
        })}\n`;
      });
      rowHtml += `</tr>\n`;
      const rowElement = $(rowHtml);
      // Kept on the row itself, so they stay with the row when rows are moved, added, deleted or restored
      rowElement.attr({
        "data-row-attributes": row.attributes,
        "data-row-bg": row.bgColor,
        "data-row-text": textColor,
        "data-row-empty": row.isEmpty ? "true" : null,
      });
      theTableBody.append(rowElement);
    });

    const hasHeaderRow = Boolean(wikiTableData.data.rows[0]?.isHeader);
    $("#wikitableWizardHeaderRow").prop("checked", hasHeaderRow);
    if (hasHeaderRow) {
      theTableBody.find("tr:first-child").addClass("useHeaderRow");
    }

    // Apply additional properties
    $("#wikitableWizardSortable").prop("checked", wikiTableData.isSortable);
    $("#wikitableWizardWikitableClass").prop("checked", wikiTableData.isWikitableClass);
    $("#wikitableWizardBorderWidth").val(wikiTableData.borderWidth);
    $("#wikitableWizardCellPadding").val(wikiTableData.cellPadding);
    $("#wikitableWizardCaption").val(wikiTableData.data.caption);
    $("#wikitableWizardCaptionBold").prop("checked", wikiTableData.data.isCaptionBold);
    if (wikiTableData.data.isCaptionBold) {
      $("#wikitableWizardCaption").addClass("bold");
    } else {
      $("#wikitableWizardCaption").removeClass("bold");
    }
    $("#wikitableWizardFullWidth").prop("checked", wikiTableData.isFullWidth);
  } else {
    // Handle CSV, TSV, or space-separated text
    console.log("Rendering CSV, TSV, or space-separated format.");

    if (parsedData && parsedData.length > 0) {
      // Analyze the columns
      let columnMapping = analyzeColumns(parsedData);
      headerRow = new Array(Object.keys(columnMapping).length).fill("");

      for (const [key, value] of Object.entries(columnMapping)) {
        const formattedKey = formatColumnName(key);
        headerRow[parseInt(value)] = formattedKey;
      }

      // Determine the maximum number of columns
      const maxColumns = Math.max(headerRow.length, ...parsedData.map((row) => row.length));

      // Normalize all rows to have equal cell counts
      parsedData = parsedData.map((row) => {
        if (row.length < maxColumns) {
          // Pad row with empty strings to match max columns
          return [...row, ...new Array(maxColumns - row.length).fill("")];
        }
        return row;
      });

      // Ensure header row also has the correct number of columns
      if (headerRow.length < maxColumns) {
        headerRow = [...headerRow, ...new Array(maxColumns - headerRow.length).fill("")];
      }

      // Check if headers should be generated
      if ($("#addGeneratedHeaders").prop("checked") && includesAtLeastN(headerItems, headerRow, 3)) {
        $("#addGeneratedHeadersLabel").show();
        let rowHtml = `<tr class='headerRow'>${rowBoldCell}${rowColorsCell}`;
        headerRow.forEach((cell) => {
          rowHtml += `${getDataCellHtml({ value: toBoxText(cell) })}\n`;
        });
        rowHtml += `</tr>\n`;
        theTableBody.prepend(rowHtml); // Add header row
      }

      // Render data rows
      parsedData.forEach((row) => {
        let rowHtml = `<tr>${rowBoldCell}${rowColorsCell}`;
        // (Array.from fills the gaps that a spreadsheet's blank cells leave)
        Array.from(row).forEach((cell) => {
          rowHtml += `${getDataCellHtml({ value: toBoxText(cell) })}\n`;
        });
        rowHtml += `</tr>\n`;
        theTableBody.append($(rowHtml));
      });
    }
  }

  // Ensure table is properly rendered and events are attached
  updateHeaderRow();
  setupSorting();
  showExistingStyles();
  scheduleMergedCellInputSync();
  updateRowNumberButtonLabel();

  // Undo goes back to what was there before, unless that was an empty grid
  if (!hadContent) tableHistory.states = [];
  recordState();
}

function formatColumnName(name) {
  if (name === "originalRelation") {
    return "Relation";
  }
  if (typeof name !== "string") {
    return name;
  }
  return (name.replace(/([A-Z])/g, " $1") + " ").trim();
}

// Undo and Redo: the whole grid as it was after each change. States hold its HTML, to put back, and what it says
// (key), to tell whether anything has changed.
const tableHistory = { states: [], at: -1 };
const maxStates = 50;
const optionIds = [
  "wikitableWizardHeaderRow",
  "wikitableWizardFullWidth",
  "wikitableWizardBorderWidth",
  "wikitableWizardCellPadding",
  "wikitableWizardSortable",
  "wikitableWizardWikitableClass",
];

function getStateKey(options) {
  const getAttributes = (element, names) => names.map((name) => element.getAttribute(name) || "");
  const rows = $("#wikitableWizardTable tbody tr").get().map((row) => [
    row.className.includes("eaderRow"),
    ...getAttributes(row, ["data-row-attributes", "data-row-bg", "data-row-text"]),
    ...[...row.cells].map((cell) => [
      ...getAttributes(cell, ["data-cell-attributes", "data-header", "colspan", "rowspan", "data-merge-placeholder"]),
      ...[...cell.querySelectorAll("input")].map((input) => (input.type === "checkbox" ? input.checked : input.value)),
    ]),
  ]);
  const caption = [$("#wikitableWizardCaption").val(), $("#wikitableWizardCaptionBold").prop("checked")];
  return JSON.stringify([rows, caption, options, tableExtras]);
}

function getStateHtml() {
  // The HTML has what the boxes held at first, unless it's told what they hold now
  $("#wikitableWizardTable input").each(function () {
    if (this.type === "checkbox") this.toggleAttribute("checked", this.checked);
    else this.setAttribute("value", this.value);
  });
  const table = $("#wikitableWizardTable").clone();
  table.find(".ui-draggable-dragging").remove();
  table.find("*").removeClass("ui-draggable ui-draggable-handle ui-droppable ui-sortable ui-sortable-handle dragging");
  table.find("th, td").css({ width: "", left: "", top: "", position: "" });
  table.find("input.cell").css({ width: "", height: "", margin: "", position: "", zIndex: "" });
  return table.html();
}

// Notes the grid as it is now, if it has changed. Called after every change and click in the popup.
function recordState() {
  if (!$("#wikitableWizardTable").length) return;
  // The first row is the headers, whichever row that is now
  $("#wikitableWizardTable tbody tr")
    .removeClass("useHeaderRow")
    .first()
    .toggleClass("useHeaderRow", $("#wikitableWizardHeaderRow").prop("checked"));
  const options = optionIds.map((id) => {
    const input = document.getElementById(id);
    return input.type === "checkbox" ? input.checked : input.value;
  });
  const key = getStateKey(options);
  if (tableHistory.states[tableHistory.at]?.key !== key) {
    tableHistory.states = tableHistory.states.slice(0, tableHistory.at + 1).slice(1 - maxStates);
    tableHistory.states.push({
      key,
      options,
      html: getStateHtml(),
      extras: tableExtras,
      lineBreak,
      warning: $("#wikitableWizardWarning").html(),
    });
    tableHistory.at = tableHistory.states.length - 1;
    showPreview();
  }
  toggleUndoButton();
}

// Goes a number of changes back (-1) or forward (1)
function goToState(step) {
  recordState();
  const state = tableHistory.states[tableHistory.at + step];
  if (!state) return;
  tableHistory.at += step;

  $("#wikitableWizardTable").html(state.html);
  optionIds.forEach((id, index) => {
    const input = document.getElementById(id);
    input[input.type === "checkbox" ? "checked" : "value"] = state.options[index];
  });
  tableExtras = state.extras;
  lineBreak = state.lineBreak;
  $("#wikitableWizardWarning").html(state.warning).toggle(Boolean(state.warning));
  refreshSorting();
  updateRowNumberButtonLabel();
  toggleUndoButton();
  showPreview();
}

function toggleUndoButton() {
  $("#wikitableWizardUndo").toggle(tableHistory.at > 0);
  $("#wikitableWizardRedo").toggle(tableHistory.at < tableHistory.states.length - 1);
}

// A warning above the grid: what it's about, and a list of plain-text details. With nothing to say, it goes away.
function showWarning(message = "", details = []) {
  const panel = $("#wikitableWizardWarning").empty().toggle(Boolean(message));
  if (!message) return;
  panel.append($("<strong></strong>").text(message));
  if (details.length) {
    const more = details.length > 6 ? [`…and ${details.length - 6} more`] : [];
    panel.append($("<ul></ul>").append([...details.slice(0, 6), ...more].map((detail) => $("<li></li>").text(detail))));
  }
}

function showPreview() {
  const panel = $("#wikitableWizardPreview");
  if (!panel.hasClass("wtw-open")) return;
  panel.children("div").empty().append(buildTable(getTableWikitext()));
}

function createBasicTable() {
  // Clear the table data
  const theTable = $("#wikitableWizardTable");
  theTable.empty();
  theTable.append(
    `<caption>Caption: 
    <label><input title="Make your title bold" type="checkbox" class="rowBold" id="wikitableWizardCaptionBold"> Bold</label>
    <label><input type="text" id="wikitableWizardCaption" title="Add a title to the top of your table" placeholder="e.g. 1881 England and Wales Census" class="small"></label>
    </caption>
    <thead>
    <tr>
    <th class='wikitableWizardUI' title="Make the whole row bold">Bold</th>
    <th class='wikitableWizardUI' title="Set the background color and text color for the row">BG / Text</th>
    </thead>
    <tbody>
    </tbody>`
  );

  const theTableHeadRow = $("#wikitableWizardTable thead tr");
  // Add the initial 5 rows and 5 columns back to the table
  for (let i = 0; i < 5; i++) {
    theTableHeadRow.append(columnHandle);
    let rowHtml = `
    <tr>
      ${rowBoldCell}
      ${rowColorsCell}
      `;
    for (let j = 0; j < 5; j++) {
      rowHtml += `${emptyCell}`;
    }
    rowHtml += `</tr>
    `;
    $("#wikitableWizardTable tbody").append(rowHtml);
  }
}

// Function to reset the table
function resetTable() {
  parsedData = [];

  createBasicTable();

  // Reset other table options to their defaults
  tableExtras = noTableExtras;
  $("#wikitableWizardCaption").val("");

  // Clear the textarea
  $("#wikitableWizardWikitable").text("").slideUp();

  lineBreak = "↵";
  showWarning();

  if (typeof parsedData !== "undefined") {
    parsedData.length = 0;
  }

  setupSorting();
  showExistingStyles();
  updateRowNumberButtonLabel();
}

// The grid as a wikitable
function getTableWikitext() {
  const isChecked = (id) => $(`#${id}`).prop("checked");
  const classes = [
    isChecked("wikitableWizardWikitableClass") && "wikitable",
    isChecked("wikitableWizardSortable") && "sortable",
    ...tableExtras.classes,
  ].filter(Boolean);
  const borderWidth = $("#wikitableWizardBorderWidth").val();
  const cellPadding = $("#wikitableWizardCellPadding").val();
  const tableAttributes = [
    classes.length && `class="${classes.join(" ")}"`,
    borderWidth && `border="${borderWidth}"`,
    cellPadding && `cellpadding="${cellPadding}"`,
    isChecked("wikitableWizardFullWidth") && 'width="100%"',
    tableExtras.attributes,
  ].filter(Boolean);
  let wikitext = ["{|", ...tableAttributes].join(" ");

  const caption = fromBoxText($("#wikitableWizardCaption").val() || "");
  if (caption) {
    const attributes = tableExtras.captionAttributes ? ` ${tableExtras.captionAttributes} |` : "";
    wikitext += `\n|+${attributes}${attributes ? " " : ""}${isChecked("wikitableWizardCaptionBold") ? makeBold(caption) : caption}`;
  }

  const rows = $("#wikitableWizardTable tbody tr").get().map((element, rowIndex) => {
    const row = $(element);
    const isBold = row.find(".rowBold").prop("checked");
    const isHeaderRow = rowIndex === 0 && isChecked("wikitableWizardHeaderRow");
    const cells = row
      .children("td")
      .slice(2)
      .get()
      .map((cell) => $(cell))
      .filter((cell) => !isMergedPlaceholder(cell))
      .map((cell) => {
        const text = fromBoxText(cell.find("input[type=text]").val() || "");
        return {
          text: isBold ? makeBold(text) : text,
          colspan: getCellColSpan(cell),
          rowspan: getCellRowSpan(cell),
          attributes: cell.attr("data-cell-attributes") || "",
          isHeader: isHeaderRow || cell.attr("data-header") === "true",
          isFiller: cell.attr("data-filler") === "true",
        };
      });
    // A short row stays short if nothing was put in the cells it didn't have
    const isUnused = ({ text, colspan, rowspan, attributes, isFiller }) =>
      isFiller && !text.trim() && colspan === 1 && rowspan === 1 && !attributes;
    while (cells.length && isUnused(cells[cells.length - 1])) cells.pop();
    // Rows left empty at the end of the grid aren't wanted, but ones that the table came with are
    const isWanted = cells.some((cell) => cell.text.trim()) || row.attr("data-row-empty") === "true";
    return { cells, isWanted, attributes: getCurrentRowAttributes(row) };
  });
  while (rows.length && !rows[rows.length - 1].isWanted) rows.pop();

  rows.forEach(({ cells, attributes }) => {
    wikitext += `\n|-${attributes ? ` ${attributes}` : ""}${writeCells(cells)}`;
  });
  return `${wikitext}\n|}`;
}

// Puts the new table where the old one (or the list it was made from) is in the editor. Resolves to whether it could.
async function replaceTableInEditor(oldText, newText) {
  const start = oldText.match(/^\s*/)[0];
  const end = oldText.match(/\s*$/)[0];
  const replace = (text) => {
    const at = text.indexOf(oldText);
    return at === -1 ? null : { at, text: text.slice(0, at) + start + newText + end + text.slice(at + oldText.length) };
  };

  if (enhancedEditorOn()) {
    const editor = await readEnhancedEditor().catch(() => null);
    if (editor) {
      const replaced = replace(editor.text);
      if (!replaced) return false;
      if (await writeEnhancedEditor(replaced.text, replaced.at)) return true;
    }
  }

  // Without the Enhanced Editor, or when it can't be reached: it's off while the box changes, so it picks that up
  const toggle = enhancedEditorOn() ? $("#toggleMarkupColor") : $();
  toggle.trigger("click");
  const replaced = replace($("#wpTextbox1").val());
  if (replaced) $("#wpTextbox1").val(replaced.text);
  toggle.trigger("click");
  return Boolean(replaced);
}

// The main button is Save Changes when a table in the editor is being changed, and otherwise the copy one
function updateMainButtons() {
  const isReplacing = Boolean(window.selectedTable || visualEditor);
  $("#wikitableWizardGenerateAndReplaceTable")
    .toggle(isReplacing)
    .text(visualEditor?.isNew ? "Add Table" : "Save Changes");
  if (visualEditor) {
    $("#wikitableWizardGenerateAndReplaceTable").attr("title", "Put this table in the Visual Editor");
  }
  $("#wikitableWizardGenerateAndCopyTable")
    .toggleClass("btn-primary", !isReplacing)
    .toggleClass("btn-secondary", isReplacing);
}

// Count the spaces that start a token and are not the last space of a four-space run.
//
// This replaces a regex that used a negative lookbehind. Lookbehind cannot be used anywhere in this
// codebase: Safari only supports it from 16.4, and our iOS deployment target is 15.0. On anything
// older the regex literal fails to compile while the surrounding function is parsed, and since the
// bundle is one big anonymous IIFE that takes down the whole content script, not just this feature.
// scripts/check-legacy-safari.mjs fails the build if one reappears.
function countSingleSpaceDelimiters(line) {
  let count = 0;
  for (let i = 0; i < line.length; i++) {
    if (line[i] !== " ") continue;
    // Must be followed by a non-whitespace character: a tab or newline after the space disqualifies
    // it just as a second space does.
    if (i + 1 >= line.length || /\s/.test(line[i + 1])) continue;
    // Must not be preceded by three spaces. A short slice near the start of the line can never equal
    // three spaces, which is what the old lookbehind did there too: it failed, so the space counted.
    if (line.slice(Math.max(0, i - 3), i) === "   ") continue;
    count++;
  }
  return count;
}

function detectDelimiter(data) {
  // Split the data by lines and trim whitespace
  const lines = data.split("\n").map((line) => line.trim());

  // Define how many lines you want to check for consistency
  const linesToCheck = 3;

  // Check if lines with tabs have a consistent number of tabs.
  // Ignore heading lines that have no delimiter so mixed list/table input still parses.
  const tabCounts = lines.slice(0, linesToCheck).map((line) => (line.match(/\t/g) || []).length);
  const tabCountsWithDelimiter = tabCounts.filter((count) => count > 0);
  const allTabsConsistent =
    tabCountsWithDelimiter.length >= 1 && tabCountsWithDelimiter.every((count) => count === tabCountsWithDelimiter[0]);

  if (allTabsConsistent) {
    console.log("Detected tab delimiter");
    return "\t"; // Return tab as the detected delimiter
  }

  // Function to count the parts after splitting by sequences of 4 spaces or non-breaking spaces
  function countPartsAfterSplitting(line) {
    console.log(`Counting parts after splitting line: "${line}"`);

    // Regular expression to match sequences of exactly 4 spaces or non-breaking spaces
    const parts = line.split(/[\s\u00A0]{4}/);

    console.log(`Parts after splitting:`, parts);
    return parts.length; // Return the number of parts
  }

  // Check if the first few lines have a consistent number of parts when split by sequences of 4 spaces
  const fourSpaceCounts = lines.slice(0, linesToCheck).map((line) => countPartsAfterSplitting(line) - 1);
  console.log(`Four-space counts for the first ${linesToCheck} lines:`, fourSpaceCounts);
  const fourSpaceCountsWithDelimiter = fourSpaceCounts.filter((count) => count > 0);
  const allFourSpacesConsistent =
    fourSpaceCountsWithDelimiter.length >= 1 &&
    fourSpaceCountsWithDelimiter.every((count) => count === fourSpaceCountsWithDelimiter[0]);
  console.log(`All four-space counts consistent: ${allFourSpacesConsistent}`);

  if (allFourSpacesConsistent) {
    console.log("Detected four-space delimiter");
    return "    "; // Return four-space delimiter
  }

  // Now fallback to checking other delimiters (comma, single space, etc.)
  const commaCount = (lines[0].match(/,/g) || []).length;
  const singleSpaceCount = countSingleSpaceDelimiters(lines[0]);

  console.log(`Comma count: ${commaCount}, Single-space count: ${singleSpaceCount}`);

  if (singleSpaceCount > commaCount) {
    console.log("Detected single-space delimiter");
    return " "; // Single space delimiter
  } else if (commaCount > 0) {
    console.log("Detected comma delimiter");
    return ","; // Comma delimiter
  }

  return null; // Fallback in case no clear delimiter is found
}

function detectLineDelimiter(line) {
  if ((line.match(/\t/g) || []).length > 0) {
    return "\t";
  }

  if ((line.match(/(?:\u00A0| ) {3,}|\u00A0{4}/g) || []).length > 0 || /(?:\u00A0| ) {3,}/.test(line)) {
    return "    ";
  }

  if ((line.match(/,/g) || []).length > 0) {
    return ",";
  }

  return null;
}

function parseLine(line, delimiter) {
  console.log(`Parsing line with delimiter '${delimiter}': ${line}`);
  line = line.replace(/^[:*#]+/, ""); // Remove any leading colons, asterisks, or hash characters

  if (!delimiter) return [line];
  let fields;
  if (delimiter === "    ") {
    // Preserve leading indentation so an indented row starts with an empty first cell.
    fields = line.split(/[ \u00A0]{4,}/);
  } else {
    fields = line.split(delimiter);
  }
  fields = fields.map((field) => (field || "").trim());
  console.log(`Parsed fields:`, fields);
  return fields;
}

function parseDelimitedText(data) {
  const delimiter = detectDelimiter(data);
  console.log(`Detected delimiter: ${delimiter}`);

  if (delimiter === "\t") {
    return parseSeparatedValues(data, "\t");
  } else if (delimiter === " ") {
    const theData = data.split("\n").map((line) => splitLineIntoColumns(line));
    console.log(`Parsed space-separated data:`, theData);
    return theData;
  } else {
    const parsedData = data
      .split("\n")
      .filter((line) => typeof line === "string" && line.trim() !== "")
      .map((line) => parseLine(line, delimiter || detectLineDelimiter(line)));
    console.log(`Parsed delimited data:`, parsedData);
    return parsedData;
  }
}

function splitLineIntoColumns(line) {
  // Remove leading ":: " and split the line by spaces to start analyzing parts
  if (!line || typeof line !== "string") return [];
  let cleanLine = (line.replace(/^[#*:]+/, "") + " ").trim();
  let parts = cleanLine.split(" ");

  // Find the index where gender (M or F) is present
  let genderIndex = parts.findIndex((part) => part === "M" || part === "F");

  // Extract the name, assuming it's everything before the gender
  const name = parts.slice(0, genderIndex).join(" ");

  // Directly extracting gender, age
  const gender = parts[genderIndex];
  const age = parts[genderIndex + 1]; // Assuming age follows gender
  const maritalStatus = parts[genderIndex + 2]; // Assuming marital status is right before gender
  const relation = parts[genderIndex + 3]; // Assuming relation is after age

  // Rejoin the remaining parts to form a string for further processing
  let remainingString = parts.slice(genderIndex + 4).join(" ");

  // Identify the location using stateInfo
  let locationIdentified = "";
  for (const state of stateInfo) {
    if (
      remainingString.includes(`${state.name}, United States`) ||
      remainingString.includes(`${state.abbreviation}, United States`)
    ) {
      locationIdentified = `${state.name}, United States`;
      break;
    }
  }

  // Extract occupation by removing the location from the remaining string
  let occupation = "";
  if (remainingString) {
    occupation = (remainingString.replace(locationIdentified, "") + " ").trim();
  }
  // Assemble and return the structured data
  return [name, relation, maritalStatus, gender, age, occupation, locationIdentified];
}

// Assume this function is called after the table is imported and parsed
function addHashesToRows(parsedRows) {
  parsedRows.forEach((row) => {
    // Generate a hash for the row
    const hash = generateRowHash(row.cells);
    // Store the hash with the row's data
    row.hash = hash;
  });
}

// Shows a table's wikitext, or a list of values, in the grid
function openText(text) {
  const tables = findTables(text);
  // (a table with its end missing is worth a try)
  const table = tables[0] || (/^\{\|/.test(text) ? text : "");
  if (table) {
    const wikiTableData = parseWikiTableData(table);
    renderTableFromData(null, wikiTableData);

    const losses = findLosses(readTable(table), readTable(getTableWikitext()));
    if (losses.length) {
      showWarning("The Wizard can't keep everything in this table. If you use the new one, these will be lost or changed:", losses);
    } else if (text !== table) {
      showWarning("Only the first table was opened. Any other text or tables you copied with it were left out.");
    }
    tableHistory.states[tableHistory.at].warning = $("#wikitableWizardWarning").html();
  } else {
    renderTableFromData(parseDelimitedText(text));
  }
}

let visualEditor = null; // {isNew, save(wikitext)} when the Visual Editor opened the popup

/**
 * Opens the popup over the Visual Editor: with a table from it, or empty for a new one. onSave gets the finished
 * table's wikitext and returns whether it went in.
 */
export function openWizardForVisualEditor({ table = "", onSave }) {
  window.selectedTable = null;
  $("#wikitableWizardModal").remove();
  visualEditor = { isNew: !table, save: onSave };
  createWikitableWizard();
  // (out of the edit form, which is under the Visual Editor)
  $("#wikitableWizardModal").appendTo(document.body);
  if (table) openText(table.trim());
  $("#wikitableWizardTable .cell").first().trigger("focus");
}

/** The Visual Editor has closed: its table has nowhere to go now. */
export function closeWizardForVisualEditor() {
  if (!visualEditor) return;
  visualEditor = null;
  $("#wikitableWizardModal, #wikitableContextMenu").remove();
}

function createwikitableWizardModal() {
  const modalHtml = `
    <div id="wikitableWizardModal" style="display:none">
      <div class="wtw-title-bar">
        <h2>Wikitable Wizard</h2>
        <button type="button" id="wikitableWizardHelpButton" class="wtw-title-button" title="Help" aria-label="Help">?</button>
        <button type="button" class="wikitable-wizard-close wtw-title-button" title="Close" aria-label="Close">&times;</button>
      </div>
      <div id="wikitableWizardDropHere" aria-hidden="true" style="display:none"><span>Drop your file here</span></div>
      <div class="wtw-body">
      <div id="wikitableWizardHelp">
      <button type="button" class="wtw-help-close wtw-title-button" title="Close" aria-label="Close help">&times;</button>
        <h3>Notes:</h3>
        <p>You can copy a wikitable or a census list created by Sourcer, and click the "Paste Table or List" button to edit it and produce a new table. 
        Census lists produced by Sourcer can be converted to tables, and the Wizard will try to produce an appropriate header row based on the content of the columns.</p>
        <p>Alternatively, you can paste a different list of values. Each row should be on a new line, and values within rows should be separated by one of the following: a comma, a tab, or four spaces.</p>
        <p>Copying and pasting (via the "Paste Table or List" button) a regular Excel or Sheets table should work fine.</p>
        <p>In the profile editor, you can select a unique portion of a table to get a "Wikitable Wizard" button.  Click this to import the table into the Wizard. </p> 
        <p>When you're done, click the "Generate and Copy Table" button to copy the table to your clipboard, or (when you've started by selecting a table in the profile editor) the "Save Changes" button to replace the current table with the new one.</p>
        <p>Other points to note:</p>
        <ul>
          <li>Columns and rows can be moved by dragging the dotted handles: above each column, and at the left of each row.</li>
          <li>With the keyboard: go to a handle (Tab, or click it) and press the arrow keys to move its row or column.</li>
          <li>The arrows button above a column sorts the rows by it. Click it again to reverse the order.</li>
          <li>Right-clicking in a cell will give you a menu of actions including copy/paste, row and column insertion or deletion, plus Merge Right, Merge Down, and Unmerge Cell. You can also align the column there, and give that one cell its own colors.</li>
          <li>Enter goes down a row. Tab in the last cell adds a row. &crarr; in a cell is a line break: press Shift and Enter to add one.</li>
          <li>Preview shows about how the table will look on the page.</li>
          <li>The 'sortable' class will make the table sortable.</li>
          <li>The 'wikitable' class will make the table look like a wikitable.  It will also make it available to the WBE's Table Filters and Sorting feature.</li>
          <li>Each row has two color boxes: its background and its text. Click one to pick a standard color or any other. White background and black text mean no color. The &times; next to a row's colors removes its text color. Text color uses inline styling, which WikiTree <a href="https://${mainDomain}/wiki/Help:HTML_and_Inline_CSS" target="_blank">strongly recommends against</a> on Open profiles.</li>
          <li>Use Add Row Numbers to insert an auto-updating number column on the left; click Remove Row Numbers to take it out.</li>
          <li>While merged cells are present, row and column dragging is disabled so merges do not get corrupted.</li>
          <li>You can move this popup window by dragging the title bar.</li>
          <li>There are four ways to close this Notes section: ?, Escape, &times;, and double-click.</li>
          </ul>
        <p>Please <a href="https://${mainDomain}/wiki/Beacall-6">let me know</a> if you find any bugs.</p>
        </div>
      <div class="wtw-tools">
      <button type="button" id="wikitableWizardPaste" class="btn btn-secondary btn-sm" title="Copy a wikitable or a census list created by Sourcer, and click here to edit it and produce a new table">Paste Table or List</button>
      <button type="button" class="btn btn-secondary btn-sm" id="wikitableWizardOpenFile" title="Choose a spreadsheet, CSV or text file. You can also drop one anywhere on this popup.">Open a File</button><input type="file" id="wikitableWizardFileInput" accept=".xlsx,.xls,.ods,.csv,.tsv,.txt" style="display:none;">
      <button type="button" id="wikitableWizardAddRow" class="btn btn-secondary btn-sm">Add Row</button>
      <button type="button" id="wikitableWizardAddColumn" class="btn btn-secondary btn-sm">Add Column</button>
      <button type="button" id="wikitableWizardRowNumbers" class="btn btn-secondary btn-sm" title="Add a row numbers column on the left">Add Row Numbers</button>
      </div>
      <div class="wtw-options">
      <label for="wikitableWizardHeaderRow">
      <input type="checkbox" id="wikitableWizardHeaderRow">
      Use first row as headers
      </label>
      <label for="addGeneratedHeaders" id="addGeneratedHeadersLabel">
      <input type="checkbox" id="addGeneratedHeaders" checked>
      Add generated headers
      </label>
      <label><input type="checkbox" id="wikitableWizardFullWidth"> Full Width</label> 
      <label>Border Width: <input type="number" id="wikitableWizardBorderWidth" min="0"></label>
      <label>Cell Padding: <input type="number" id="wikitableWizardCellPadding" min="0"></label>
      <fieldset id='classes'>Classes:
        <label><input type="checkbox" id="wikitableWizardSortable"> sortable</label>
        <label><input type="checkbox" id="wikitableWizardWikitableClass"> wikitable</label>
      </fieldset>  
      <small class="wtw-tips">Drop a file anywhere on this popup to open it. Right-click in a cell for more actions.</small>
      </div>
      <div id="wikitableWizardWarning" role="alert" style="display:none"></div>
      ${getColorListHtml("wikitableWizardBgColors", bgColors)}
      ${getColorListHtml("wikitableWizardTextColors", textColors)}
      <table id="wikitableWizardTable"></table>
      <div id="wikitableWizardAdvice" role="status" style="display:none"></div>
      <div class="wtw-tools">
      <button type="button" id="wikitableWizardGenerateAndCopyTable" class="btn btn-secondary btn-sm">Generate and Copy Table</button>
      <button type="button" id="wikitableWizardGenerateAndReplaceTable" title="Generate the table and replace the table in the profile editor with the generated table" class="btn btn-primary btn-sm">Save Changes</button>
      <button type="button" id="wikitableWizardPreviewButton" class="btn btn-secondary btn-sm" title="Show the finished table" aria-expanded="false">Preview</button>
      <button type="button" id="wikitableWizardReset" class="btn btn-secondary btn-sm" title="Return to an empty 5x5 grid">Reset</button>
      <button type="button" id="wikitableWizardUndo" class="btn btn-secondary btn-sm" title="Undo the latest change" style="display:none">Undo</button>
      <button type="button" id="wikitableWizardRedo" class="btn btn-secondary btn-sm" title="Put back what was undone" style="display:none">Redo</button>
      </div>
      <div id="wikitableWizardPreview" style="display:none"><p>About how it will look. Templates and images show as text.</p><div></div></div>
      <div id="wikitableWizardStatus" role="status"></div>
      <textarea id="wikitableWizardWikitable"></textarea>
      </div>
    </div>
  `;

  $("#toolbar").after(modalHtml);
  // The CSS keeps the popup in the middle; from the first drag it stays where it's put
  $("#wikitableWizardModal .wtw-title-bar").on("mousedown", function () {
    const modal = $("#wikitableWizardModal");
    const { left, top } = modal.get(0).getBoundingClientRect();
    modal.css({ left, top, right: "auto", margin: 0 });
  });
  $("#wikitableWizardModal").draggable({
    handle: ".wtw-title-bar",
    containment: "window",
    scroll: false,
  });
  // The closed hand stays for the whole drag, whatever the pointer passes over
  const setGrabbing = (isGrabbing) => $("body").toggleClass("wtw-grabbing", isGrabbing);
  $("#wikitableWizardModal").on(
    "mousedown",
    ".wtw-title-bar, #wikitableWizardTable:not(.wtw-locked) .handle, #wikitableWizardTable:not(.wtw-locked) thead th:not(.wikitableWizardUI)",
    (e) => setGrabbing(e.button === 0 && !$(e.target).is("button"))
  );
  $(document)
    .off("mouseup.wikitableWizard")
    .on("mouseup.wikitableWizard", () => setGrabbing(false));
  updateMainButtons();

  createBasicTable();
  updateRowNumberButtonLabel();

  const theTable = $("#wikitableWizardTable");

  theTable.off("change").on("change", ".rowBold", function () {
    updateRowBold($(this));
  });

  $("#wikitableWizardPaste")
    .off("click")
    .on("click", async function (e) {
      e.preventDefault();

      try {
        let text = await readFromClipboard(); // background-safe read

        if (text && typeof text === "string") {
          text = text.trim();
        } else {
          showCopyMessage("The clipboard is empty...", 1);
          return;
        }

        openText(text);
      } catch (err) {
        console.error("Error reading clipboard:", err);
        showCopyMessage("Failed to read clipboard", 1);
      }

      // Reset the textarea for Wikitable after Paste
      $("#wikitableWizardWikitable").text("").slideUp();
    });

  // The table's wikitext, also shown under the grid; "" when there is nothing in it
  function generateTable() {
    if (!$("#wikitableWizardTable .cell").get().some((input) => input.value)) {
      showCopyMessage("The table is empty...", 1);
      return "";
    }
    const wikitext = getTableWikitext();
    $("#wikitableWizardWikitable")
      .text(wikitext)
      .css("height", `${wikitext.split("\n|-").length * 3.8}em`)
      .slideDown();
    return wikitext;
  }

  $("#wikitableWizardGenerateAndCopyTable")
    .off("click")
    .on("click", async function (e) {
      e.preventDefault();

      const wikitableContent = generateTable();
      if (!wikitableContent) return;

      try {
        await copyToClipboard(wikitableContent); // background-safe
        showCopyMessage("Wikitable");
      } catch (err) {
        console.error("Failed to copy table:", err);
        showCopyMessage("Failed to copy Wikitable");
      }
    });

  $("#wikitableWizardGenerateAndReplaceTable")
    .off("click")
    .on("click", async function (e) {
      e.preventDefault();
      const wikitext = generateTable();
      if (!wikitext) return;

      if (visualEditor ? visualEditor.save(wikitext) : await replaceTableInEditor(window.selectedTable, wikitext)) {
        if (visualEditor) {
          closeWizardForVisualEditor();
          return;
        }
        window.selectedTable = null; // (what it was isn't there now)
        updateMainButtons();
        showWarning();
        $("#wikitableWizardModal").slideUp();
      } else {
        showWarning(
          "Nothing was saved: the table you started from isn't in the editor any more. Has it been changed there? You can use Generate and Copy Table and paste this one in yourself."
        );
        $("#wikitableWizardModal").scrollTop(0);
      }
    });

  $(".wikitable-wizard-close")
    .off("click")
    .on("click", function (e) {
      e.preventDefault();
      $("#wikitableWizardModal").slideUp();
    });

  $("#wikitableWizardOpenModal")
    .off("click")
    .on("click", function (e) {
      e.preventDefault();

      $("#wikitableWizardModal").slideDown();
    });

  $("#wikitableWizardAddRow")
    .off("click")
    .on("click", function (e) {
      e.preventDefault();

      if (tableHasMergedCells()) {
        showCopyMessage("Unmerge cells before adding rows.", 1);
        return;
      }


      let rowHtml = `
      <tr>
      ${rowBoldCell}
      ${rowColorsCell}`;
      $("#wikitableWizardTable tr:first-child td:not(:first-child):not(:nth-child(2))").each(function () {
        rowHtml += `${emptyCell}\n`;
      });
      rowHtml += `</tr>\n`;
      // (looked up now: Reset and Undo replace the tbody)
      theTable.children("tbody").append(rowHtml);
      showExistingStyles();

      // Auto-update row numbers if they exist
      autoUpdateRowNumbers();
    });

  $("#wikitableWizardRowNumbers")
    .off("click")
    .on("click", function (e) {
      e.preventDefault();
      if (tableHasMergedCells()) {
        showCopyMessage("Unmerge cells before changing row numbers.", 1);
        return;
      }
      if (hasRowNumberColumn()) {
        removeRowNumbers();
      } else {
        addOrUpdateRowNumbers();
      }
    });

  $("#wikitableWizardAddColumn")
    .off("click")
    .on("click", function (e) {
      e.preventDefault();

      if (tableHasMergedCells()) {
        showCopyMessage("Unmerge cells before adding columns.", 1);
        return;
      }


      $("#wikitableWizardTable tbody tr").each(function () {
        const row = $(this);
        const isBold = row.find(".rowBold").prop("checked");
        const bgColor = row.find(".rowBgColor").val();
        const newCellHtml = `<td><input type="text" class="cell" style="background-color:${bgColor};${
          isBold ? "font-weight:bold;" : ""
        }"></td>\n`;
        row.append(newCellHtml);
      });

      // Add a new header cell
      const theTableHeadRow = $("#wikitableWizardTable thead tr");
      theTableHeadRow.append(columnHandle);

      // Update the header row
      updateHeaderRow();
      setupSorting();
      showExistingStyles();
    });

  $(document)
    .off("input.wikitableWizard")
    .on("input.wikitableWizard", ".rowBgColor, .rowTextColor", showExistingStyles);

  theTable.off("click.textReset").on("click.textReset", ".rowTextReset", function (e) {
    e.preventDefault();
    removeTextColor($(this).closest("tr"));
  });

  $("#wikitableWizardUndo")
    .off("click")
    .on("click", function (e) {
      e.preventDefault();
      goToState(-1);
    });
  $("#wikitableWizardRedo")
    .off("click")
    .on("click", function (e) {
      e.preventDefault();
      goToState(1);
    });
  // (on the document, so after the handlers that make the changes)
  $(document)
    .off(".wikitableWizardHistory")
    .on(
      "change.wikitableWizardHistory click.wikitableWizardHistory",
      "#wikitableWizardModal, #wikitableContextMenu",
      recordState
    );

  // Attach the reset function to the Reset button
  $("#wikitableWizardReset")
    .off("click")
    .on("click", function (e) {
      e.preventDefault();
      resetTable();
    });

  theTable.off("keydown").on("keydown", "tbody input", handleCellKey);
  theTable.on("keydown", ".handle, th.wtw-col-handle", handleMoveKey);
  // (jQuery UI stops a click from focusing them)
  theTable.on("click", ".handle, th.wtw-col-handle", function () {
    this.focus();
  });
  theTable.on("click", ".wtw-sort", function (e) {
    e.preventDefault();
    e.stopPropagation();
    sortRows($(this).closest("th").index());
    recordState();
  });
  $("#wikitableWizardModal")
    .off("keydown.wikitableWizard")
    // (Enter in a box would submit the edit form that the popup is in)
    .on("keydown.wikitableWizard", "input", (e) => {
      if (e.key === "Enter") e.preventDefault();
    });

  theTable.off("focusin focusout input mouseover");
  theTable.on("focusin input", "input.cell", function () {
    growCell(this);
  });
  theTable.on("focusout", "input.cell", function () {
    shrinkCell(this);
  });
  theTable.on("mouseover", "input.cell", function () {
    const isCut = this.scrollWidth > this.clientWidth || this.value.includes(lineBreak);
    this.title = isCut ? fromBoxText(this.value) : "";
  });

  $("#wikitableWizardPreviewButton")
    .off("click")
    .on("click", function (e) {
      e.preventDefault();
      const panel = $("#wikitableWizardPreview");
      const isOpen = panel.toggleClass("wtw-open").hasClass("wtw-open");
      panel.toggle(isOpen);
      $(this)
        .text(isOpen ? "Hide Preview" : "Preview")
        .attr("aria-expanded", String(isOpen));
      showPreview();
      if (isOpen) panel.get(0).scrollIntoView({ block: "nearest" });
    });

  setupFileDrop();

  $("#wikitableWizardHelpButton")
    .off("click")
    .on("click", function () {
      // (the notes are at the top)
      $("#wikitableWizardModal").scrollTop(0);
      $("#wikitableWizardHelp").slideToggle();
    });

  $("#wikitableWizardHelp")
    .off("dblclick")
    .on("dblclick", function (e) {
      e.preventDefault();
      e.stopPropagation();
      $(this).slideUp();
    });

  $("#wikitableWizardHelp .wtw-help-close")
    .off("click")
    .on("click", function () {
      $("#wikitableWizardHelp").slideUp();
    });

  $("#wikitableWizardModal .wtw-title-bar")
    .off("dblclick")
    .on("dblclick", function (e) {
      if ($(e.target).is("button")) return;
      e.preventDefault();
      e.stopPropagation();
      $("#wikitableWizardModal").slideUp();
    });

  $(function () {
    setupSorting();
  });

  // (Undo and Reset replace what's in the table, so the handlers are on the table itself)
  theTable.on("change", "#wikitableWizardCaptionBold", function () {
      if ($(this).prop("checked")) {
        $("#wikitableWizardCaption").addClass("bold");
      } else {
        $("#wikitableWizardCaption").removeClass("bold");
      }
    });

  recordState();

  if (window.selectedTable) {
    $("#wikitableWizardPaste").trigger("click");
  }

  closeWithEscape();
  $("#wikitableWizardModal").slideDown();
}

// Tells screen readers what a key or a button did
function announce(message) {
  $("#wikitableWizardStatus").text(message);
}

function handleCellKey(e) {
  if (e.originalEvent?.isComposing) return; // (choosing a character, in Japanese for example)
  const input = $(this);
  const row = input.closest("tr");
  const columnIndex = input.closest("td").index();
  const isCell = input.is(".cell");
  const focusRow = (nextRow) => nextRow.children().eq(columnIndex).find("input").first().trigger("focus");

  if (e.key === "Enter" && e.shiftKey && isCell) {
    this.setRangeText(lineBreak, this.selectionStart, this.selectionEnd, "end");
    input.trigger("input").trigger("change");
  } else if (e.key === "ArrowUp") {
    focusRow(row.prev("tr"));
  } else if (e.key === "ArrowDown" || (e.key === "Enter" && isCell)) {
    focusRow(row.next("tr"));
  } else if (e.key === "Tab" && !e.shiftKey && isCell) {
    const isLast = !row.next("tr").length && !input.closest("td").next().length;
    const isEmpty = row.find(".cell").get().every((cell) => !cell.value);
    // (from an empty last row, Tab goes on to the buttons, or it would never leave the grid)
    if (!isLast || isEmpty || tableHasMergedCells()) return;
    e.preventDefault();
    $("#wikitableWizardAddRow").trigger("click");
    // The first cell to fill in, so not a row number
    row.next("tr").find("td:not(.wtw-number-cell) > .cell").first().trigger("focus");
    announce("Row added");
  }
}

// Arrow keys on a handle move its row or column
function handleMoveKey(e) {
  if (e.target !== this || tableHasMergedCells()) return;
  const isRow = $(this).is(".handle");
  const [back, forward] = isRow ? ["ArrowUp", "ArrowDown"] : ["ArrowLeft", "ArrowRight"];
  if (e.key !== back && e.key !== forward) return;
  e.preventDefault();

  if (isRow) {
    const row = $(this).closest("tr");
    const other = e.key === back ? row.prev("tr") : row.next("tr");
    if (!other.length) return;
    if (e.key === back) other.before(row);
    else other.after(row);
    autoUpdateRowNumbers();
    showStyleAdvice(); // (it names rows by number)
    announce(`Row moved to ${row.index() + 1} of ${row.siblings().length + 1}`);
  } else {
    const index = $(this).index();
    const newIndex = index + (e.key === back ? -1 : 1);
    const rows = $("#wikitableWizardTable thead tr, #wikitableWizardTable tbody tr");
    if (newIndex < 2 || newIndex >= rows.first().children().length) return;
    rows.each(function () {
      const cells = $(this).children();
      if (newIndex < index) cells.eq(newIndex).before(cells.eq(index));
      else cells.eq(newIndex).after(cells.eq(index));
    });
    announce(`Column moved to ${newIndex - 1} of ${rows.first().children().length - 2}`);
  }
  this.focus();
  recordState();
}

// Sorts the rows by a column: up, or down when they're in order already. Headings stay at the top.
function sortRows(columnIndex) {
  if (tableHasMergedCells()) {
    showCopyMessage("Unmerge cells before sorting.", 1);
    return;
  }
  const body = $("#wikitableWizardTable tbody");
  let rows = body.children("tr").get();
  const getTexts = (row) => [...row.querySelectorAll("input.cell")].map((input) => fromBoxText(input.value));
  const first = $(rows[0]);
  const hasHeadings =
    $("#wikitableWizardHeaderRow").prop("checked") ||
    first.is(".headerRow") ||
    first.children("[data-header]").length > 0 ||
    looksLikeHeadings(rows.filter((row) => getTexts(row).some(Boolean)).map(getTexts));
  if (hasHeadings) rows = rows.slice(1);

  // Empty rows stay at the end
  const empty = rows.filter((row) => !getTexts(row).some(Boolean));
  rows = rows.filter((row) => !empty.includes(row));
  const order = getSortedOrder(rows.map((row) => getTexts(row)[columnIndex - 2]));
  body.append([...order.map((index) => rows[index]), ...empty]);
  autoUpdateRowNumbers();
  showStyleAdvice(); // (it names rows by number)
  announce("Rows sorted");
}

// While it's being typed in, a cell with a lot in it spreads over its neighbors. The columns stay as they are:
// what is added to its width is taken off its margins.
function growCell(input) {
  shrinkCell(input);
  if (input.scrollWidth <= input.clientWidth) return;
  const box = input.getBoundingClientRect();
  const modal = document.getElementById("wikitableWizardModal").getBoundingClientRect();
  const [left, right] = [Math.max(modal.left, 0) + 16, Math.min(modal.right, window.innerWidth) - 32];
  const wanted = Math.min(input.scrollWidth + 24, right - left);
  if (wanted <= box.width) return;
  const extraLeft = Math.min(Math.max(0, box.left + wanted - right), Math.max(0, box.left - left));
  const extraRight = wanted - box.width - extraLeft;
  input.classList.add("wtw-grown");
  $(input).css({
    width: `${wanted}px`,
    marginLeft: `${-extraLeft}px`,
    marginRight: `${-extraRight}px`,
  });
}

function shrinkCell(input) {
  if (!input.classList.contains("wtw-grown")) return;
  input.classList.remove("wtw-grown");
  $(input).css({ width: "", marginLeft: "", marginRight: "" });
}

// The whole popup takes a dropped file, and says so while one is over it
function setupFileDrop() {
  const modal = $("#wikitableWizardModal");
  const overlay = $("#wikitableWizardDropHere");
  const hasFile = (e) => [...(e.originalEvent.dataTransfer?.types || [])].includes("Files");
  modal
    .off(".wikitableWizardDrop")
    .on("dragenter.wikitableWizardDrop dragover.wikitableWizardDrop", function (e) {
      if (!hasFile(e)) return;
      e.preventDefault();
      e.originalEvent.dataTransfer.dropEffect = "copy";
      const { left, top, width, height } = this.getBoundingClientRect();
      overlay.css({ left, top, width, height, display: "flex" });
    })
    .on("dragleave.wikitableWizardDrop", function (e) {
      if (!this.contains(e.originalEvent.relatedTarget)) overlay.hide();
    })
    .on("drop.wikitableWizardDrop", function (e) {
      overlay.hide();
      if (!hasFile(e)) return;
      e.preventDefault();
      const file = e.originalEvent.dataTransfer.files[0];
      if (file) handleFile(file);
    });
}

function alignColumn(columnIndex, align) {
  $("#wikitableWizardTable tbody tr").each(function (rowIndex) {
    const cell = $(this).children().eq(columnIndex);
    if (!cell.length || isMergedPlaceholder(cell)) return;
    // Left is how cells are anyway, except in headers and where the row or the table says otherwise
    const isHeader =
      cell.attr("data-header") === "true" || (rowIndex === 0 && $("#wikitableWizardHeaderRow").prop("checked"));
    const isAligned = [getCurrentRowAttributes($(this)), tableExtras.attributes].some(
      (attributes) => getTextStyles(attributes)["text-align"]
    );
    const isWritten = align !== "left" || isHeader || isAligned;
    cell.attr("data-cell-attributes", setAlignment(cell.attr("data-cell-attributes") || "", isWritten ? align : ""));
  });
  showExistingStyles();
}

// Gives one cell its own background or text color ("" takes it away)
function setCellColor(cell, isText, color) {
  const attributes = cell.attr("data-cell-attributes") || "";
  cell.attr("data-cell-attributes", isText ? setTextColor(attributes, color) : setBackground(attributes, color));
  showExistingStyles();
}

function swapColumns(oldIndex, newIndex) {
  // Swap the header columns

  // Note: there is an extra th element in the draggable so ignore that with precise selector
  let numCols = $("#wikitableWizardTable thead > tr > th").length;
  let addAfter = false;
  if (newIndex >= numCols - 1) {
    // index is last column so we need insert dragging column after rather than before
    addAfter = true;
    newIndex = numCols - 2;
  }

  let draggedTH = $("#wikitableWizardTable thead th").eq(oldIndex).detach();
  if (addAfter) {
    $("#wikitableWizardTable thead th").eq(newIndex).after(draggedTH);
  } else {
    $("#wikitableWizardTable thead th").eq(newIndex).before(draggedTH);
  }

  // Swap the data columns
  $("#wikitableWizardTable tbody tr").each(function () {
    let draggedTD = $(this).find("td").eq(oldIndex).detach();

    if (addAfter) {
      $(this).find("td").eq(newIndex).after(draggedTD);
    } else {
      $(this).find("td").eq(newIndex).before(draggedTD);
    }
  });
}

function setupSorting() {
  const isLocked = tableHasMergedCells();
  const getTitle = (what) =>
    isLocked
      ? "Unmerge cells to move rows and columns"
      : `Drag to move this ${what}, or click here and use the arrow keys`;
  $("#wikitableWizardTable").toggleClass("wtw-locked", isLocked);
  $("#wikitableWizardTable .handle").attr({ title: getTitle("row"), "aria-label": "Move row", tabindex: isLocked ? null : 0 });
  $("#wikitableWizardTable thead th:not(.wikitableWizardUI)").attr({
    title: getTitle("column"),
    tabindex: isLocked ? null : 0,
  });

  if (isLocked) {
    return;
  }

  // Enable sorting for table rows
  $("#wikitableWizardTable tbody").sortable({
    axis: "y", // Limit dragging to vertical axis
    handle: ".handle", // Handle to initiate drag
    helper: function (event, row) {
      // Out of the table's layout, the cells would shrink
      row.children().each(function () {
        $(this).css("width", `${this.getBoundingClientRect().width}px`);
      });
      return row;
    },
    stop: function (event, ui) {
      ui.item.children().css("width", "");
      showStyleAdvice(); // (it names rows by number)
      recordState();
    },
    update: function () {
      // Auto-update row numbers after a move
      autoUpdateRowNumbers();
    },
  });

  let dragIndex, dropIndex;
  let lastDragX = null;

  $("#wikitableWizardTable th:not(.wikitableWizardUI)").draggable({
    containment: "#wikitableWizardTable",
    helper: function () {
      const helper = $("<div></div>").css({
        display: "flex",
        "flex-direction": "column",
        "align-items": "center",
        "background-color": "#ffffff",
      });
      const originalIndex = $(this).index();

      const originalColumnWidth = $(this).outerWidth(); // Get the width of the original TH element
      helper.css("width", originalColumnWidth + "px"); // Set the helper div width

      $("#wikitableWizardTable tr").each((i, row) => {
        const cell = $(row).find("td, th").eq(originalIndex).clone();
        cell.css({
          visibility: "visible",
          opacity: 1,
        });

        cell.removeClass("dragging");
        helper.append(cell);
      });
      return helper;
    },
    drag: function (event, ui) {
      const dragCenterX = ui.position.left + ui.helper.width() / 2;
      const movingLeft = lastDragX !== null && dragCenterX < lastDragX;
      lastDragX = dragCenterX;

      // Note: there is an extra th element in the draggable so ignore that with precise selector
      $("#wikitableWizardTable thead > tr > th").each(function (index) {
        if (index < 2) return; // Skip first two columns

        const thLeft = $(this).position().left;
        const thRight = thLeft + $(this).width();

        if (dragCenterX > thLeft && dragCenterX < thRight) {
          if (movingLeft) {
            // Perform the column swap when the dragCenterX crosses the left boundary
            if (dragCenterX < thLeft + $(this).width() / 2) {
              swapColumns(dragIndex, index);
              dragIndex = index;
            }
          } else {
            // Existing logic for moving right
            if (index !== dragIndex) {
              swapColumns(dragIndex, index);
              dragIndex = index;
            }
          }
          return false;
        }
      });
    },
    start: function () {
      dragIndex = $(this).index();
      // Hide the entire column

      $("#wikitableWizardTable th").eq(dragIndex).addClass("dragging");
      $("#wikitableWizardTable tr").each(function () {
        $(this).find("td").eq(dragIndex).addClass("dragging");
      });
    },
    stop: function () {
      // Show the entire column back
      $("#wikitableWizardTable th").eq(dragIndex).removeClass("dragging");
      $("#wikitableWizardTable tr").each(function () {
        $(this).find("td").eq(dragIndex).removeClass("dragging");
      });
      recordState();
    },
  });

  $("#wikitableWizardTable th").droppable({
    accept: "th",
    drop: function (event, ui) {
      dropIndex = $(this).index();

      // Boundary check
      const maxIndex = $("#wikitableWizardTable th").length - 1;
      dropIndex = Math.min(Math.max(dropIndex, 2), maxIndex);

      if (dragIndex < 2 || dropIndex < 2) {
        return; // Don't move the first two columns
      }

      // Reorder th
      let draggedTH = $("#wikitableWizardTable thead th").eq(dragIndex).detach();
      $("#wikitableWizardTable thead th").eq(dropIndex).before(draggedTH);

      // Reorder each td in the column
      $("#wikitableWizardTable tbody tr").each(function () {
        let draggedTD = $(this).find("td").eq(dragIndex).detach();

        // Additional check to prevent td from disappearing
        let targetIndex = Math.min($(this).find("td").length - 1, dropIndex);

        $(this).find("td").eq(targetIndex).before(draggedTD);
      });
    },
  });
}

function refreshSorting() {
  // Destroy existing sortable, draggable, and droppable if they are already initialized
  try {
    $("#wikitableWizardTable tbody").sortable("destroy");
  } catch (e) {}

  try {
    $("#wikitableWizardTable th:not(.wikitableWizardUI)").draggable("destroy");
  } catch (e) {}

  try {
    $("#wikitableWizardTable th").droppable("destroy");
  } catch (e) {}

  // Re-initialize sorting, dragging, and dropping
  setupSorting();
  showExistingStyles();
  scheduleMergedCellInputSync();
}

// Create custom context menu

let currentCell = null; // Variable to store the current cell

/**
 * Checks if two arrays share at least `n` common elements.
 *
 * @param {Array} arr1 - The first array to be checked.
 * @param {Array} arr2 - The second array to be checked.
 * @param {number} n - The minimum number of common elements required.
 * @returns {boolean} Returns `true` if the two arrays share at least `n` common elements, otherwise `false`.
 * @example
 * const result = includesAtLeastN([1, 2, 3], [3, 4, 5], 1);  // Returns true
 * const result = includesAtLeastN([1, 2, 3], [4, 5, 6], 1);  // Returns false
 */
function includesAtLeastN(arr1, arr2, n) {
  const commonElements = arr1.filter((element) => arr2.includes(element));
  return commonElements.length >= n;
}

// Only the wizard's own handler is removed: a bare .off("contextmenu") would also drop other features' handlers
// (My Menu's Random Profile one, for example).
$(document)
  .off("contextmenu", "#wikitableWizardTable td input[type=text]")
  .on("contextmenu", "#wikitableWizardTable td input[type=text]", function (e) {
    e.preventDefault();

    // Create context menu
    const menuHtml = `
  <div id="wikitableContextMenu">
  <a href="#" class="wikitable-context-option" data-action="copy">Copy</a>
  <a href="#" class="wikitable-context-option" data-action="paste">Paste</a>
  <a href="#" class="wikitable-context-option" data-action="delete-row">Delete Row</a>
  <a href="#" class="wikitable-context-option" data-action="delete-column">Delete Column</a>
  <a href="#" class="wikitable-context-option" data-action="insert-row-above">Insert Row Above</a>
  <a href="#" class="wikitable-context-option" data-action="insert-row-below">Insert Row Below</a>
  <a href="#" class="wikitable-context-option" data-action="insert-column-left">Insert Column Left</a>
  <a href="#" class="wikitable-context-option" data-action="insert-column-right">Insert Column Right</a>
  <div class="wikitable-context-submenu-group" data-submenu-group="merge-right">
    <a href="#" class="wikitable-context-option wikitable-context-parent" data-action="merge-right">Merge Right</a>
    <div class="wikitable-context-submenu" data-submenu-options="merge-right"></div>
  </div>
  <div class="wikitable-context-submenu-group" data-submenu-group="merge-down">
    <a href="#" class="wikitable-context-option wikitable-context-parent" data-action="merge-down">Merge Down</a>
    <div class="wikitable-context-submenu" data-submenu-options="merge-down"></div>
  </div>
  <a href="#" class="wikitable-context-option" data-action="unmerge">Unmerge Cell</a>
  <div class="wikitable-context-submenu-group">
    <a href="#" class="wikitable-context-option wikitable-context-parent" data-action="align">Align Column</a>
    <div class="wikitable-context-submenu">
      <a href="#" class="wikitable-context-option" data-action="align-left">Left</a>
      <a href="#" class="wikitable-context-option" data-action="align-center">Center</a>
      <a href="#" class="wikitable-context-option" data-action="align-right">Right</a>
    </div>
  </div>
  <div class="wtw-cell-colors">
    Cell color
    <input type="color" class="wtw-cell-bg" list="wikitableWizardBgColors" title="Background color of this cell" aria-label="Background color of this cell">
    <input type="color" class="wtw-cell-text" list="wikitableWizardTextColors" title="Text color of this cell" aria-label="Text color of this cell">
    <button type="button" class="wtw-cell-reset" title="Remove this cell's own colors" aria-label="Remove this cell's own colors">&times;</button>
  </div>
</div>
    `;
    currentCell = $(this);
    const currentTableCell = currentCell.closest("td");

    // Append context menu to body
    $("#wikitableContextMenu").remove();
    $("body").append(menuHtml);

    // Show context menu
    $("#wikitableContextMenu").css({
      top: e.pageY + "px",
      left: e.pageX + "px",
      display: "block", // Show the context menu
    });

    const mergeRightCount = getMaxMergeRightCells(currentTableCell);
    const mergeDownCount = getMaxMergeDownCells(currentTableCell);
    const mergeRightOption = $("#wikitableContextMenu [data-action='merge-right']");
    const mergeDownOption = $("#wikitableContextMenu [data-action='merge-down']");
    const mergeRightGroup = $("#wikitableContextMenu [data-submenu-group='merge-right']");
    const mergeDownGroup = $("#wikitableContextMenu [data-submenu-group='merge-down']");
    const mergeRightSubmenu = $("#wikitableContextMenu [data-submenu-options='merge-right']");
    const mergeDownSubmenu = $("#wikitableContextMenu [data-submenu-options='merge-down']");
    const unmergeOption = $("#wikitableContextMenu [data-action='unmerge']");

    const addMergeCountOptions = (submenuElem, directionAction, mergeCount) => {
      submenuElem.empty();
      for (let i = 1; i <= mergeCount; i++) {
        submenuElem.append(
          `<a href="#" class="wikitable-context-option wikitable-context-sub-option" data-action="${directionAction}-count" data-count="${i}">${i}</a>`
        );
      }
    };

    mergeRightOption.attr(
      "title",
      `Can merge ${mergeRightCount} additional cell${mergeRightCount === 1 ? "" : "s"} to the right`
    );
    mergeDownOption.attr(
      "title",
      `Can merge ${mergeDownCount} additional cell${mergeDownCount === 1 ? "" : "s"} downward`
    );

    if (mergeRightCount <= 0) {
      mergeRightOption.addClass("disabled");
      mergeRightGroup.addClass("disabled");
    } else {
      addMergeCountOptions(mergeRightSubmenu, "merge-right", mergeRightCount);
    }
    if (mergeDownCount <= 0) {
      mergeDownOption.addClass("disabled");
      mergeDownGroup.addClass("disabled");
    } else {
      addMergeCountOptions(mergeDownSubmenu, "merge-down", mergeDownCount);
    }

    if (!hasCellSpan(currentTableCell)) {
      unmergeOption.hide();
    }

    const cellColors = $("#wikitableContextMenu .wtw-cell-colors input");
    const showCellColors = () => {
      const row = currentTableCell.closest("tr");
      const attributes = currentTableCell.attr("data-cell-attributes");
      const textColor = getTextStyles(attributes).color || getTextStyles(getCurrentRowAttributes(row)).color;
      cellColors.eq(0).val(getBackground(attributes) || row.find(".rowBgColor").val());
      cellColors.eq(1).val(toHexColor(textColor) || noTextColor);
    };
    showCellColors();
    cellColors.on("input change", function () {
      const isText = $(this).is(".wtw-cell-text");
      const row = currentTableCell.closest("tr");
      // White and black mean no color, unless the row or the table has one for the cell to differ from
      const isPlain = this.value === (isText ? noTextColor : noBgColor);
      const isUnderColor = isText
        ? [getCurrentRowAttributes(row), tableExtras.attributes].some((attributes) => getTextStyles(attributes).color)
        : row.find(".rowBgColor").val() !== noBgColor || getBackground(tableExtras.attributes);
      setCellColor(currentTableCell, isText, isPlain && !isUnderColor ? "" : this.value);
    });
    $("#wikitableContextMenu .wtw-cell-reset").on("click", function () {
      setCellColor(currentTableCell, true, "");
      setCellColor(currentTableCell, false, "");
      showCellColors();
    });

    // Keep it all in the window
    const menuBox = $("#wikitableContextMenu").get(0).getBoundingClientRect();
    $("#wikitableContextMenu")
      .css({
        top: `${e.pageY - Math.max(0, menuBox.bottom - window.innerHeight + 4)}px`,
        left: `${e.pageX - Math.max(0, menuBox.right - window.innerWidth + 4)}px`,
      })
      .toggleClass("wtw-menu-left", menuBox.right + 110 > window.innerWidth);

    // Click handlers for context menu options
    $(".wikitable-context-option")
      .off("click")
      .on("click", async function (e) {
        e.preventDefault();

        if ($(this).hasClass("disabled") || $(this).data("action") === "align") {
          return;
        }

        function manualCloneStructureAndReset(originalRow) {
          // Create a new empty row
          const newRow = $("<tr></tr>");

          // Manually clone each cell's structure and reset its content
          originalRow.find("td").each(function () {
            const newCell = $("<td></td>");

            // Preserve TD classes (e.g., rowBoldCell, wtw-number-cell)
            const tdClasses = $(this).attr("class");
            if (tdClasses) {
              newCell.attr("class", tdClasses);
            }

            if ($(this).find("input[type='text']").length > 0) {
              const newText = $('<input type="text" class="cell">').css({
                "font-weight": "normal",
                "background-color": "#ffffff",
              });
              // Preserve input classes (e.g., wtw-number-input)
              const originalInput = $(this).find("input[type='text']");
              const inputClasses = originalInput.attr("class");
              if (inputClasses) {
                newText.attr("class", inputClasses);
              }
              newCell.append(newText);
            }

            if ($(this).find("input[type='checkbox']").length > 0) {
              const newCheckbox = $(`${rowHandle}<input type="checkbox" class="rowBold">`);
              newCell.append(newCheckbox);
            }

            if ($(this).find("input[type='color']").length > 0) {
              const newColor = $(getRowColorInputsHtml());
              newCell.append(newColor);
            }

            newRow.append(newCell);
          });

          return newRow;
        }

        function insertRow(row, aboveOrBelow) {
          const newRow = manualCloneStructureAndReset(row);

          if (aboveOrBelow === "above") {
            row.before(newRow);
          } else {
            row.after(newRow);
          }
          showExistingStyles();

          // Auto-update row numbers if they exist
          autoUpdateRowNumbers();
        }

        function manualCloneColumnAndReset(colIndex) {
          const newColumn = [];

          $("#wikitableWizardTable tbody tr").each(function () {
            const cell = $(this).find("td").eq(colIndex);
            const newCell = $("<td></td>");

            // Preserve TD classes (e.g., wtw-number-cell)
            const tdClasses = cell.attr("class");
            if (tdClasses) {
              newCell.attr("class", tdClasses);
            }

            if (cell.find("input[type='text']").length > 0) {
              const newText = $('<input type="text" class="cell">');
              // Get the CSS properties from the original cell's text input
              const originalText = cell.find("input[type='text']");
              const fontWeight = originalText.css("font-weight");
              const backgroundColor = originalText.css("background-color");
              // Preserve input classes (e.g., wtw-number-input)
              const inputClasses = originalText.attr("class");
              if (inputClasses) {
                newText.attr("class", inputClasses);
              }
              // Apply the copied CSS properties to the new text input
              newText.css({
                "font-weight": fontWeight,
                "background-color": backgroundColor,
              });
              newCell.append(newText);
            }

            if (cell.find("input[type='checkbox']").length > 0) {
              const newCheckbox = $('<input type="checkbox">').prop("checked", false);
              newCell.append(newCheckbox);
            }

            if (cell.find("input[type='color']").length > 0) {
              const newColor = $(getRowColorInputsHtml());
              newCell.append(newColor);
            }

            newColumn.push(newCell);
          });

          return newColumn;
        }

        function insertColumn(colIndex, leftOrRight) {
          const newColumn = manualCloneColumnAndReset(colIndex);

          $("#wikitableWizardTable tbody tr").each(function (rowIndex) {
            const cell = $(this).find("td").eq(colIndex);
            const newCell = newColumn[rowIndex];

            if (leftOrRight === "left") {
              cell.before(newCell);
            } else {
              cell.after(newCell);
            }
          });

          // Add a new header cell
          const theTableHeadRow = $("#wikitableWizardTable thead tr");
          if (leftOrRight === "left") {
            theTableHeadRow.find("th").eq(colIndex).before(columnHandle);
          } else {
            theTableHeadRow.find("th").eq(colIndex).after(columnHandle);
          }
          updateHeaderRow();
          setupSorting();
          showExistingStyles();
        }

        const action = $(this).data("action");
        const selectedMergeCount = parseInt($(this).data("count"), 10) || 1;
        if (action === "copy") {
          const cellValue = currentCell.val();
          try {
            await copyToClipboard(fromBoxText(cellValue));
            console.log("Cell value copied successfully");
          } catch (err) {
            console.error("Failed to copy text:", err);
          }
        } else if (action === "paste") {
          try {
            const text = await readFromClipboard();
            currentCell.val(toBoxText(text));
          } catch (err) {
            console.error("Failed to read clipboard contents:", err);
          }
        } else if (action === "delete-row") {
          // Delete the row
          const row = currentCell.closest("tr");
          if (rowHasMergedCoverage(row)) {
            showCopyMessage("Unmerge cells in this row first.", 1);
            $("#wikitableContextMenu").remove();
            return;
          }
          row.remove();

          // Auto-update row numbers if they exist
          autoUpdateRowNumbers();
        } else if (action === "delete-column") {
          // Delete the column
          const colIndex = currentCell.closest("td").index();
          if (columnHasMergedCoverage(colIndex)) {
            showCopyMessage("Unmerge cells in this column first.", 1);
            $("#wikitableContextMenu").remove();
            return;
          }
          $("#wikitableWizardTable tbody tr").each(function () {
            $(this).find("td").eq(colIndex).remove();
          });
          const theTableHead = $("#wikitableWizardTable thead");
          theTableHead.find("th").eq(colIndex).remove();

          updateHeaderRow();
          setupSorting();
        } else if (action === "insert-row-above") {
          const row = currentCell.closest("tr");
          if (rowHasMergedCoverage(row)) {
            showCopyMessage("Unmerge cells in this row first.", 1);
            $("#wikitableContextMenu").remove();
            return;
          }
          insertRow(row, "above");
        } else if (action === "insert-row-below") {
          const row = currentCell.closest("tr");
          if (rowHasMergedCoverage(row)) {
            showCopyMessage("Unmerge cells in this row first.", 1);
            $("#wikitableContextMenu").remove();
            return;
          }
          insertRow(row, "below");
        } else if (action === "insert-column-left") {
          const colIndex = currentCell.closest("td").index();
          if (columnHasMergedCoverage(colIndex)) {
            showCopyMessage("Unmerge cells in this column first.", 1);
            $("#wikitableContextMenu").remove();
            return;
          }
          insertColumn(colIndex, "left");
        } else if (action === "insert-column-right") {
          const colIndex = currentCell.closest("td").index();
          if (columnHasMergedCoverage(colIndex)) {
            showCopyMessage("Unmerge cells in this column first.", 1);
            $("#wikitableContextMenu").remove();
            return;
          }
          insertColumn(colIndex, "right");
        } else if (action === "merge-right") {
          return;
        } else if (action === "merge-down") {
          return;
        } else if (action === "merge-right-count") {
          if (!mergeCellRightByCount(currentCell.closest("td"), selectedMergeCount)) {
            showCopyMessage("That cell can't be merged to the right.", 1);
          }
          refreshSorting();
        } else if (action === "merge-down-count") {
          if (!mergeCellDownByCount(currentCell.closest("td"), selectedMergeCount)) {
            showCopyMessage("That cell can't be merged downward.", 1);
          }
          refreshSorting();
        } else if (action === "unmerge") {
          if (!unmergeCell(currentCell.closest("td"))) {
            showCopyMessage("That cell is not merged.", 1);
          }
          refreshSorting();
        } else if (action.startsWith("align-")) {
          alignColumn(currentCell.closest("td").index(), action.replace("align-", ""));
        }

        // Close context menu
        $("#wikitableContextMenu").remove();
        recordState(); // (Paste has to wait for the clipboard)
      });
  });

function updateHeaderRow() {
  const columnCount = $("#wikitableWizardTable tbody tr:first-child td").length - 2;

  // Get the header row and its current number of columns
  const theTableHeadRow = $("#wikitableWizardTable thead tr");
  const currentHeaderCount = theTableHeadRow.find("th").length - 2; // Exclude the first two UI columns

  // Add or remove columns to match the data

  const theTableHeadTH = theTableHeadRow.find("th");
  theTableHeadTH.slice(2).remove();
  for (let i = 3; i <= columnCount + 2; i++) {
    theTableHeadRow.append(columnHandle);
  }

  // Sort the headers
  const headers = theTableHeadRow.find("th").slice(2).get();
  headers.sort(function (a, b) {
    const numA = parseInt($(a).text(), 10);
    const numB = parseInt($(b).text(), 10);
    return numA - numB;
  });
  theTableHeadRow.find("th").slice(2).remove();
  theTableHeadRow.append(headers);

  const numberColIndex = findRowNumberColumnIndex();
  if (numberColIndex !== -1) {
    const numberHeader = theTableHeadRow.find("th").eq(numberColIndex);
    numberHeader.text("#").addClass("wtw-number-header");
  }
}

// A row's attributes as they'll be written: as they were, unless a different color was picked.
function getCurrentRowAttributes(row) {
  let attributes = row.attr("data-row-attributes") || "";
  const bgColor = row.find(".rowBgColor").val() || noBgColor;
  if (bgColor !== (row.attr("data-row-bg") || noBgColor)) {
    attributes = setBackground(attributes, bgColor === noBgColor ? "" : bgColor);
  }
  const textColor = row.find(".rowTextColor").val() || noTextColor;
  if (textColor !== (row.attr("data-row-text") || noTextColor)) {
    // Black is no color of the row's own, but it has to be written when the whole table has another color
    const needsColor = textColor !== noTextColor || getTextStyles(tableExtras.attributes).color;
    attributes = setTextColor(attributes, needsColor ? textColor : "");
  }
  return attributes;
}

function getCellsWithTextColor(row) {
  return row.children("[data-cell-attributes]").filter(function () {
    return Boolean(getTextStyles($(this).attr("data-cell-attributes")).color);
  });
}

// Makes a row's text black again: takes away its own color, and any that its cells have
function removeTextColor(row) {
  const input = row.find(".rowTextColor");
  const cells = getCellsWithTextColor(row);
  input.val(noTextColor);
  cells.each(function () {
    $(this).attr("data-cell-attributes", setTextColor($(this).attr("data-cell-attributes"), ""));
  });
  showExistingStyles();
  input.trigger("focus"); // (the button has just been hidden)
}

// Shows the table's styling in the grid: the table's, then the row's, then the cell's on top.
// A cell's own background covers the row's, as it does on the profile.
function showExistingStyles() {
  const setStyles = (input, styles) =>
    Object.entries(styles).forEach(([name, value]) => input.style.setProperty(name, value));
  const tableStyles = getTextStyles(tableExtras.attributes);

  $("#wikitableWizardTable tbody tr").each(function () {
    const row = $(this);
    const rowStyles = getTextStyles(getCurrentRowAttributes(row));
    const rowColor = row.find(".rowBgColor").val() || noBgColor;
    const hasTextColor = row.find(".rowTextColor").val() !== noTextColor || getCellsWithTextColor(row).length > 0;
    row.find(".rowTextReset").toggleClass("wtw-shown", hasTextColor);
    row.find("td > input[type=text]").each(function () {
      const cellAttributes = $(this).parent().attr("data-cell-attributes");
      const styles = { ...tableStyles, ...rowStyles, ...getTextStyles(cellAttributes) };
      const background = getBackground(cellAttributes) || rowColor;
      this.style.removeProperty("color");
      this.style.removeProperty("text-align");
      setStyles(this, styles);
      this.style.setProperty("background-color", background);
      // Dark mode's own colors would hide the ones chosen here. (A text color too dark for it gets a white box.)
      const textColor = toHexColor(styles.color);
      const isColored = background !== noBgColor;
      const isHidden = !isColored && textColor && contrastRatio(textColor, darkModeBgColor) < 4.5;
      if (isColored || isHidden) this.style.setProperty("background-color", background, "important");
      if (styles.color) this.style.setProperty("color", styles.color, "important");
      $(this).toggleClass("wtw-on-color", isColored && !styles.color);
    });
  });

  const caption = $("#wikitableWizardCaption").removeAttr("style").get(0);
  if (caption) setStyles(caption, getTextStyles(tableExtras.captionAttributes));
  showStyleAdvice();
}

// The rows (counting from 1) with text that's hard to read on its background: under 4.5 to 1, WCAG's minimum.
function findHardToReadRows() {
  const tableColor = getTextStyles(tableExtras.attributes).color;
  const rows = [];
  $("#wikitableWizardTable tbody tr").each(function (index) {
    const row = $(this);
    const rowColor = getTextStyles(getCurrentRowAttributes(row)).color;
    const rowBackground = row.find(".rowBgColor").val() || noBgColor;
    const isHard = row
      .find("td > input[type=text]")
      .get()
      .some((input) => {
        const cellAttributes = $(input).parent().attr("data-cell-attributes");
        const textColor = toHexColor(getTextStyles(cellAttributes).color || rowColor || tableColor || noTextColor);
        return textColor && contrastRatio(textColor, getBackground(cellAttributes) || rowBackground) < 4.5;
      });
    if (isHard) rows.push(index + 1);
  });
  return rows;
}

// Advice under the grid, only when it applies: WikiTree's guidance on inline styling, color and readability.
function showStyleAdvice() {
  const rows = $("#wikitableWizardTable tbody tr").get().map((row) => getCurrentRowAttributes($(row)));
  const cells = $("#wikitableWizardTable td[data-cell-attributes]")
    .get()
    .map((cell) => $(cell).attr("data-cell-attributes"));
  const styled = [tableExtras.attributes, tableExtras.captionAttributes, ...rows, ...cells].filter((attributes) =>
    getAttribute(attributes, "style")
  );
  const advice = [];

  if (styled.length) {
    const rules = `<a href="https://${mainDomain}/wiki/Help:HTML_and_Inline_CSS" target="_blank">WikiTree's guidance</a>`;
    if (isProfileEdit || isProfileAddRelative) {
      advice.push(
        `This table uses inline styling. ${rules} strongly recommends against that on Open profiles, and other members may remove it. There's more freedom on Private profiles and free-space pages.`
      );
    } else if (isSpaceEdit) {
      advice.push(
        `This table uses inline styling. ${rules} allows more freedom on free-space pages, but it's still non-standard, and not everyone will like it.`
      );
    } else {
      advice.push(`This table uses inline styling, which ${rules} doesn't recommend.`);
    }
  }
  if (styled.some((attributes) => getTextStyles(attributes).color)) {
    advice.push(
      "Some readers can't tell certain colors apart, so don't rely on color alone to show what something means. Say it in words too."
    );
  }
  const hardRows = findHardToReadRows();
  if (hardRows.length) {
    advice.push(
      `The text in row${hardRows.length > 1 ? "s" : ""} ${hardRows.join(
        ", "
      )} may be hard to read. Try a darker text color or a lighter background, or the other way round.`
    );
  }

  // (rewritten only when it changes, so screen readers don't repeat it)
  const html = advice.length ? `<ul>${advice.map((item) => `<li>${item}</li>`).join("")}</ul>` : "";
  const panel = $("#wikitableWizardAdvice");
  if (panel.data("advice") !== html) panel.data("advice", html).html(html).toggle(Boolean(html));
}

function updateRowBold(el) {
  const isChecked = el.prop("checked");
  const row = el.closest("tr");
  row
    .find("td:not(:first-child):not(:nth-child(2)) input[type=text]")
    .css("font-weight", isChecked ? "bold" : "normal");
  if (!isChecked) showExistingStyles();
}

// Identify an existing row-number column (returns the column index or -1)
function findRowNumberColumnIndex() {
  const rows = $("#wikitableWizardTable tbody tr");
  if (rows.length === 0) return -1;

  // Prefer explicit marker classes on header or cells
  const headerHandles = $("#wikitableWizardTable thead tr th.wtw-number-header");
  if (headerHandles.length > 0) {
    return headerHandles.first().index();
  }
  const markedCells = $("#wikitableWizardTable tbody tr:first td.wtw-number-cell");
  if (markedCells.length > 0) {
    return markedCells.first().index();
  }

  const hasHeaderRow =
    $("#wikitableWizardHeaderRow").prop("checked") ||
    rows.first().hasClass("useHeaderRow") ||
    rows.first().hasClass("headerRow");

  // Assume all body rows have the same number of cells
  const columnCount = rows.first().find("td").length;
  for (let col = 2; col < columnCount; col++) {
    let isNumberCol = true;
    // Validate header row (if present) is empty for this column
    if (hasHeaderRow) {
      const headerCell = rows.first().find("td").eq(col).find("input[type=text]");
      if (headerCell.length === 0 || (headerCell.val() || "").trim() !== "") {
        isNumberCol = false;
      }
    }

    if (!isNumberCol) continue;

    // Validate sequential numbering for data rows
    for (let i = hasHeaderRow ? 1 : 0; i < rows.length; i++) {
      const expectedNumber = i - (hasHeaderRow ? 1 : 0) + 1;
      const cell = $(rows[i]).find("td").eq(col).find("input[type=text]");
      if (cell.length === 0) {
        isNumberCol = false;
        break;
      }
      const value = (cell.val() || "").trim();
      if (!matchesRowNumberValue(value, expectedNumber)) {
        isNumberCol = false;
        break;
      }
    }

    if (isNumberCol) {
      return col;
    }
  }

  return -1;
}

function hasRowNumberColumn() {
  return findRowNumberColumnIndex() !== -1;
}

function formatRowNumberValue(num) {
  if (num === "" || num === null || num === undefined) return "";
  return `${num}.`;
}

function matchesRowNumberValue(value, expectedNumber) {
  return value === String(expectedNumber) || value === `${expectedNumber}.`;
}

function updateRowNumberButtonLabel() {
  const button = $("#wikitableWizardRowNumbers");
  if (!button.length) return;
  if (hasRowNumberColumn()) {
    button.text("Remove Row Numbers").attr("title", "Remove the row numbers column");
  } else {
    button.text("Add Row Numbers").attr("title", "Add a row numbers column on the left");
  }
}

function removeRowNumbers() {
  const theTable = $("#wikitableWizardTable");
  const rows = $("#wikitableWizardTable tbody tr");
  const numberColIndex = findRowNumberColumnIndex();

  if (rows.length === 0 || numberColIndex === -1) return;


  // Remove header cell and column cells
  $("#wikitableWizardTable thead tr th").eq(numberColIndex).remove();
  rows.each(function () {
    $(this).find("td").eq(numberColIndex).remove();
  });

  updateHeaderRow();
  setupSorting();
  showExistingStyles();
  updateRowNumberButtonLabel();
}

// Add or update row numbers in the first data column
function addOrUpdateRowNumbers() {
  const theTable = $("#wikitableWizardTable");
  const rows = $("#wikitableWizardTable tbody tr");

  if (rows.length === 0) return;

  const hasHeaderRow =
    $("#wikitableWizardHeaderRow").prop("checked") ||
    rows.first().hasClass("useHeaderRow") ||
    rows.first().hasClass("headerRow");


  const numberColIndex = findRowNumberColumnIndex();

  const styleRowNumberCell = (cell, isBold, bgColor) => {
    cell.css({
      "background-color": bgColor,
      "font-weight": isBold ? "bold" : "normal",
    });
    cell.addClass("wtw-number-input");
    cell.closest("td").addClass("wtw-number-cell");
  };

  const styleRowNumberHeader = () => {
    const numberColIndex = findRowNumberColumnIndex();
    if (numberColIndex === -1) return;
    const numberHeader = $("#wikitableWizardTable thead tr th").eq(numberColIndex);
    numberHeader.text("#").addClass("wtw-number-header");
  };

  if (numberColIndex !== -1) {
    // Update existing row numbers in the detected column
    rows.each(function (index) {
      const cell = $(this).find("td").eq(numberColIndex).find("input[type=text]");
      const isBold = $(this).find(".rowBold").prop("checked");
      const bgColor = $(this).find(".rowBgColor").val();
      if (hasHeaderRow && index === 0) {
        cell.val("");
      } else {
        const displayIndex = hasHeaderRow ? index : index + 1;
        cell.val(formatRowNumberValue(displayIndex));
      }
      styleRowNumberCell(cell, isBold, bgColor);
    });
  } else {
    // Add a new row number column at the beginning
    rows.each(function (index) {
      const row = $(this);
      const isBold = row.find(".rowBold").prop("checked");
      const bgColor = row.find(".rowBgColor").val();
      const displayIndex = hasHeaderRow ? (index === 0 ? "" : index) : index + 1;
      const newCellHtml = `<td class="wtw-number-cell"><input type="text" class="cell wtw-number-input" value="${formatRowNumberValue(
        displayIndex
      )}" style="background-color:${bgColor};${isBold ? "font-weight:bold;" : ""};"></td>`;
      // Insert after the first two UI columns (Bold checkbox and BG color)
      row.find("td").eq(1).after(newCellHtml);
    });

    // Add header cell
    const theTableHeadRow = $("#wikitableWizardTable thead tr");
    theTableHeadRow.find("th").eq(1).after('<th class="wtw-number-header">#</th>');

    updateHeaderRow();
    styleRowNumberHeader();
    setupSorting();
  }

  styleRowNumberHeader();
  showExistingStyles();
  updateRowNumberButtonLabel();
}

// Auto-update row numbers when they exist
function autoUpdateRowNumbers() {
  const numberColIndex = findRowNumberColumnIndex();
  if (numberColIndex === -1) return;

  const rows = $("#wikitableWizardTable tbody tr");
  const hasHeaderRow =
    $("#wikitableWizardHeaderRow").prop("checked") ||
    rows.first().hasClass("useHeaderRow") ||
    rows.first().hasClass("headerRow");

  rows.each(function (index) {
    const cell = $(this).find("td").eq(numberColIndex).find("input[type=text]");
    if (cell.length === 0) return;
    if (hasHeaderRow && index === 0) {
      cell.val("");
    } else {
      const displayIndex = hasHeaderRow ? index : index + 1;
      cell.val(formatRowNumberValue(displayIndex));
    }
    const isBold = $(this).find(".rowBold").prop("checked");
    const bgColor = $(this).find(".rowBgColor").val();
    cell.css({
      "background-color": bgColor,
      "font-weight": isBold ? "bold" : "normal",
    });
    cell.addClass("wtw-number-input");
    cell.closest("td").addClass("wtw-number-cell");
  });

  updateRowNumberButtonLabel();
}

export function createWikitableWizard() {
  const theModal = $("#wikitableWizardModal");
  if (theModal.length === 0) {
    createwikitableWizardModal();
  } else {
    theModal.toggle();
  }

  // Close context menu on outside click
  $(document)
    .off("click.wikitable")
    .on("click.wikitable", function (e) {
      if (!$(e.target).closest(".wikitable-context-option, .wtw-cell-colors").length) {
        $("#wikitableContextMenu").remove();
      }
    });
}

function findAListMatch(escapedSelectedText, allLists) {
  let listMatch = null;
  if (allLists) {
    // Loop through each list to find the one that contains the selected text
    for (const list of allLists) {
      const normalizedList = list.replace(/\s+/g, " ");
      const normalizedSelectedText = escapedSelectedText.replace(/\s+/g, " ");
      if (normalizedList.replace(/\\/g, "").includes(normalizedSelectedText.replace(/\\/g, ""))) {
        if (listMatch) {
          // If we already found a match, this one isn't unique
          listMatch = false;
          break;
        } else {
          // This is the first match we've found
          listMatch = list;
        }
      }
    }
  }
  return listMatch;
}

function normalizeSelectionText(text) {
  return (text || "")
    .replace(/\u00A0/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function findUniqueWikitableMatch(currentBio, selectedText) {
  const tableBlocks = findTables(currentBio);
  if (!tableBlocks.length) {
    return null;
  }

  const normalizedSelectedText = normalizeSelectionText(selectedText);
  if (!normalizedSelectedText) {
    return null;
  }

  const matchingTables = tableBlocks.filter((tableBlock) =>
    normalizeSelectionText(tableBlock).includes(normalizedSelectedText)
  );

  return matchingTables.length === 1 ? matchingTables[0] : null;
}

// The closeWithEscape function
function closeWithEscape() {
  let helpIsOpen = false;
  $(document).on("keydown", (e) => {
    // Define your Popup and Help elements here
    const popupEl = $("#wikitableWizardModal");
    const helpEl = $("#wikitableWizardHelp");
    if (helpEl.css("display") === "block") {
      helpIsOpen = true;
    }
    if (e.key === "Escape") {
      if (helpIsOpen) {
        helpEl.slideUp();
        helpIsOpen = false;
      } else {
        popupEl.slideUp();
      }
    }
  });
}

function selectToLaunchWikiTableWizard() {
  let selectionTimeout;

  let mouseX = 0,
    mouseY = 0;
  document.addEventListener("mouseup", function (e) {
    mouseX = e.clientX;
    mouseY = e.clientY;
  });

  $(document).on("selectionchange", function () {
    const selection = window.getSelection();
    const anchorNode = $(selection.anchorNode);
    if (anchorNode.length > 0) {
      let isInsideTargetElement =
        anchorNode.closest("#wpTextbox1, .CodeMirror").length > 0 || anchorNode.children("#wpTextbox1").length;
      if (isInsideTargetElement) {
        clearTimeout(selectionTimeout);
        selectionTimeout = setTimeout(async function () {
          const selection = window.getSelection();
          const selectedText = selection ? (selection.toString() + " ").trim() : "";

          if (selectedText.length > 0) {
            // (with the Enhanced Editor on, the box has the text as it was before)
            const editor = enhancedEditorOn() ? await readEnhancedEditor().catch(() => null) : null;
            const currentBio = editor ? editor.text : $("#wpTextbox1").val();
            const escapedSelectedText = selectedText.replace(/[-\/\\^$*+?.()|[\]{}]/g, "\\$&");
            const tableMatch = findUniqueWikitableMatch(currentBio, selectedText);

            // Regex to match each list
            const allListsRegex =
              /(^|\n)([*#:]+.*(?:Head|Son|Daughter|Wife|Mother|Father|Brother|Sister|Other|Boarder|Lodger|Visitor|Guest) {4}.*\n)+/gm;

            // Find all lists in the currentBio
            let allLists = currentBio.match(allListsRegex);

            let listMatch = findAListMatch(escapedSelectedText, allLists);
            const singleSpaceListsRegex =
              /(^|\n)([*#:]+.*(?:Head|Son|Daughter|Wife|Mother|Father|Brother|Sister|Other|Boarder|Lodger|Visitor|Guest).*\n)+/gm;

            // Find all single space lists
            allLists = currentBio.match(singleSpaceListsRegex);
            if (!listMatch) {
              listMatch = findAListMatch(escapedSelectedText, allLists);
            }

            const selectedTable = tableMatch || listMatch;
            if (selectedTable) {
              const btn = document.createElement("button");
              btn.innerHTML = "Wikitable Wizard";
              btn.type = "button";
              btn.className = "btn btn-secondary btn-sm";
              btn.style.position = "fixed";
              btn.style.left = parseInt(mouseX + 50) + "px";
              btn.style.top = mouseY + "px";
              btn.style.zIndex = 1000;
              document.body.appendChild(btn);

              btn.addEventListener("click", async function () {
                try {
                  // (only now: until then, Save Changes is for the table that's in the popup)
                  window.selectedTable = selectedTable;
                  await copyToClipboard(selectedTable); // background-safe copy

                  if ($("#wikitableWizardModal").length) {
                    $("#wikitableWizardModal").show();
                    updateMainButtons();
                    $("#wikitableWizardPaste").trigger("click");
                  } else {
                    createWikitableWizard();
                  }

                  document.body.removeChild(btn);
                } catch (err) {
                  console.error("Failed to copy text:", err);
                }
              });

              setTimeout(function () {
                if (document.body.contains(btn)) {
                  $(btn).fadeOut(500);
                }
              }, 2000);
            }
          }
        }, 500);
      }
    }
  });
}

shouldInitializeFeature("wikitableWizard").then((result) => {
  if (result) {
    getFeatureOptions("wikitableWizard").then((options) => {
      if (options.selectToLaunch) {
        selectToLaunchWikiTableWizard();
      }
    });
    // Listen for messages from the background script
    chrome.runtime.onMessage.addListener(function (request, sender, sendResponse) {
      if (request.action === "launchWikitableWizard") {
        createWikitableWizard();
      }
    });
  }
});
