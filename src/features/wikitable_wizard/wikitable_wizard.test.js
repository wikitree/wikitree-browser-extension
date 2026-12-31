// Webpack loads each jQuery UI part with what it depends on; here the one-file build stands in for all three.
jest.mock("jquery-ui/ui/widgets/draggable", () => {
  global.jQuery = require("jquery");
  return jest.requireActual("jquery-ui-dist/jquery-ui");
});
jest.mock("jquery-ui/ui/widgets/sortable", () => ({}));
jest.mock("jquery-ui/ui/widgets/droppable", () => ({}));
jest.mock("../../core/clipboard.js", () => ({ readFromClipboard: jest.fn(), copyToClipboard: jest.fn() }));
jest.mock("../../core/enhancedEditor.js", () => ({
  enhancedEditorOn: jest.fn(() => false),
  readEnhancedEditor: jest.fn(),
  writeEnhancedEditor: jest.fn(),
}));
jest.mock("../../core/options/options_storage", () => ({
  shouldInitializeFeature: jest.fn(() => Promise.resolve(false)),
  getFeatureOptions: jest.fn(() => Promise.resolve({})),
}));
jest.mock("../../core/pageType", () => ({
  __esModule: true,
  mainDomain: "www.wikitree.com",
  isProfileEdit: true,
  isSpaceEdit: false,
}));
jest.mock("../access_keys/access_keys", () => ({ showCopyMessage: jest.fn() }));
jest.mock("../auto_bio/columnAnalysisUtils", () => ({ analyzeColumns: jest.fn(() => ({})) }));

import $ from "jquery";
import { readFromClipboard, copyToClipboard } from "../../core/clipboard.js";
import { enhancedEditorOn, readEnhancedEditor, writeEnhancedEditor } from "../../core/enhancedEditor.js";
import * as pageType from "../../core/pageType";
import { contrastRatio } from "./wikiAttributes.js";
import { getSortedOrder } from "./columnSort.js";
import { buildTable } from "./tablePreview.js";
import { createWikitableWizard } from "./wikitable_wizard.js";

const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

async function loadTable(text) {
  readFromClipboard.mockResolvedValue(text);
  $("#wikitableWizardPaste").trigger("click");
  await settle();
}

async function copiedTable() {
  copyToClipboard.mockClear();
  $("#wikitableWizardGenerateAndCopyTable").trigger("click");
  await settle();
  return copyToClipboard.mock.calls[0][0];
}

const rowLines = (table) => table.split("\n").filter((line) => line.startsWith("|-"));

const styledTable = `{| class="wikitable"
|-
| Ann || 1881
|- style="color:red; font-size:90%"
| Bob || 1891
|- style="color:blue"
| Cat || 1901
|}`;

describe("Wikitable Wizard row styles", () => {
  beforeAll(() => {
    $.fx.off = true;
    window.scrollTo = jest.fn();
    Element.prototype.scrollIntoView = jest.fn();
    jest.spyOn(console, "log").mockImplementation(() => {});
    document.body.innerHTML = `<div id="toolbar"></div><textarea id="wpTextbox1"></textarea>`;
    createWikitableWizard();
  });

  test("come back as valid style attributes", async () => {
    await loadTable(styledTable);
    expect(rowLines(await copiedTable())).toEqual([
      "|-",
      '|- style="color:red; font-size:90%"',
      '|- style="color:blue"',
    ]);
  });

  test("survive a second trip through the Wizard", async () => {
    await loadTable(styledTable);
    const first = await copiedTable();
    await loadTable(first);
    expect(await copiedTable()).toBe(first);
  });

  test("sit alongside a background colour", async () => {
    await loadTable(`{|\n|- style="color:red" bgcolor=#ffff00\n| Ann || 1881\n|}`);
    expect(rowLines(await copiedTable())).toEqual(['|- style="color:red" bgcolor=#ffff00']);
  });

  test("keep single-quoted styles, including ones holding double quotes", async () => {
    await loadTable(`{|\n|- style='color:red'\n| Ann\n|- style='font-family:"Times New Roman"'\n| Bob\n|}`);
    expect(rowLines(await copiedTable())).toEqual([
      "|- style='color:red'",
      `|- style='font-family:"Times New Roman"'`,
    ]);
  });

  test("move with their row", async () => {
    await loadTable(styledTable);
    const rows = $("#wikitableWizardTable tbody tr");
    rows.eq(0).before(rows.eq(2));
    expect(rowLines(await copiedTable())).toEqual([
      '|- style="color:blue"',
      "|-",
      '|- style="color:red; font-size:90%"',
    ]);
  });

  test("stay with their rows when another row is deleted, and return on undo", async () => {
    await loadTable(styledTable);
    const deleteRow = (index) => {
      $("#wikitableWizardTable tbody tr").eq(index).find("input.cell").first().trigger("contextmenu");
      $("#wikitableContextMenu [data-action='delete-row']").trigger("click");
    };
    deleteRow(1);
    expect(rowLines(await copiedTable())).toEqual(["|-", '|- style="color:blue"']);
    $("#wikitableWizardUndo").trigger("click");
    expect(rowLines(await copiedTable())).toEqual([
      "|-",
      '|- style="color:red; font-size:90%"',
      '|- style="color:blue"',
    ]);
  });

  test("do not carry over to a new table after Reset", async () => {
    await loadTable(styledTable);
    $("#wikitableWizardReset").trigger("click");
    $("#wikitableWizardTable tbody tr").each((i, row) => $(row).find("input.cell").first().val(`Row ${i + 1}`));
    expect(rowLines(await copiedTable())).toEqual(["|-", "|-", "|-", "|-", "|-"]);
  });

  test("written by the Wizard before the fix are repaired", async () => {
    await loadTable(`{|\n|-color:red; font-size:90% bgcolor=#ffff00\n| Ann\n|}`);
    expect(rowLines(await copiedTable())).toEqual(['|- style="color:red; font-size:90%" bgcolor=#ffff00']);
  });
});

describe("Wikitable Wizard existing attributes", () => {
  const pickColor = (row, color) =>
    $("#wikitableWizardTable tbody tr").eq(row).find(".rowBgColor").val(color).trigger("input").trigger("change");

  test("a styled table comes back exactly as it was", async () => {
    const table = `{| class="wikitable sortable census" border="1" cellpadding="4" style="width:80%; margin:auto" align="center"
|+ style="color:green" | \'\'\'1881 Census\'\'\'
|- style="background:#eeeeee" valign="top"
! scope="col" | Name !! style="width:5em" | Age
|- bgcolor=yellow align=center
| style="color:red" colspan="2" | Ann
|- class="late" style='font-family:"Times New Roman"'
| [[Smith-1|Bob]]<ref name="b">See [[Smith-2|x]]</ref> || align=right | 1891
|}`;
    await loadTable(table);
    const copied = await copiedTable();
    expect(copied.replace(/ +$/gm, "")).toBe(table);
  });

  test("the BG column shows a row's own background, and replaces it when changed", async () => {
    await loadTable(`{|
|- style="color:red; background:#abc"
| Ann
|- bgcolor="yellow" align=center
| Bob
|- style="color:blue"
| Cat
|}`);
    const shown = $("#wikitableWizardTable .rowBgColor").get().map((input) => input.value);
    expect(shown).toEqual(["#aabbcc", "#ffff00", "#ffffff"]);
    pickColor(0, "#112233");
    pickColor(1, "#ffffff");
    pickColor(2, "#445566");
    expect(rowLines(await copiedTable())).toEqual([
      '|- style="color:red; background-color:#112233"',
      "|- align=center",
      '|- style="color:blue" bgcolor=#445566',
    ]);
  });

  test("a coloured column with no text is kept", async () => {
    const table = `{|\n|-\n| Ann || style="background:red" | \n|}`;
    await loadTable(table);
    expect(await copiedTable()).toBe(table);
  });

  test("one table's attributes don't carry over to the next", async () => {
    await loadTable(`{| class="census" border="2" style="color:red"\n|+ align=left | Cap\n|-\n| Ann\n|}`);
    await loadTable(`{| class="wikitable"\n|+ Cap\n|-\n| Bob\n|}`);
    expect(await copiedTable()).toBe(`{| class="wikitable"\n|+Cap\n|-\n| Bob\n|}`);
  });

  test("existing colours show in the grid", async () => {
    await loadTable(`{| align=center style="font-style:italic"
|-
| Ann || 39
|- style="color:red" bgcolor=#ffff00
| Bob || style="color:blue; background:pink" | 41
|}`);
    const box = (row, column) => $("#wikitableWizardTable tbody tr").eq(row).find("input.cell").get(column).style;
    expect(box(0, 0).color).toBe("");
    expect(box(0, 0).fontStyle).toBe("italic");
    expect(box(1, 0).color).toBe("red");
    expect(box(1, 0).backgroundColor).toBe("rgb(255, 255, 0)");
    expect(box(1, 1).color).toBe("blue");
    expect(box(1, 1).backgroundColor).toBe("rgb(255, 192, 203)");

    pickColor(1, "#112233");
    expect(box(1, 0).backgroundColor).toBe("rgb(17, 34, 51)");
    expect(box(1, 1).backgroundColor).toBe("rgb(255, 192, 203)");

    $("#wikitableWizardAddColumn").trigger("click");
    expect(box(1, 2).color).toBe("red");
    expect(box(0, 2).color).toBe("");
  });
});

describe("Wikitable Wizard text color", () => {
  const pick = (kind, row, color) =>
    $("#wikitableWizardTable tbody tr").eq(row).find(`.${kind}`).val(color).trigger("input").trigger("change");
  const cellColor = (row) => $("#wikitableWizardTable tbody tr").eq(row).find("input.cell").get(0).style.color;
  const advice = () => $("#wikitableWizardAdvice").text();
  const plain = `{|\n|-\n| Ann\n|-\n| Bob\n|}`;

  afterEach(() => {
    pageType.isProfileEdit = true;
    pageType.isSpaceEdit = false;
  });

  test("shows a row's color, and can add, change and remove it", async () => {
    await loadTable(`{|
|- valign=top style="color:red; font-size:90%" bgcolor=#ffff00
| Ann
|- style="color:navy"
| Bob
|-
| Cat
|}`);
    expect($("#wikitableWizardTable .rowTextColor").get().map((input) => input.value)).toEqual([
      "#ff0000",
      "#000080",
      "#000000",
    ]);
    pick("rowTextColor", 0, "#006400");
    pick("rowTextColor", 1, "#000000");
    pick("rowTextColor", 2, "#800080");
    expect([cellColor(0), cellColor(1), cellColor(2)]).toEqual(["rgb(0, 100, 0)", "", "rgb(128, 0, 128)"]);
    expect(rowLines(await copiedTable())).toEqual([
      '|- valign=top style="font-size:90%; color:#006400" bgcolor=#ffff00',
      "|-",
      '|- style="color:#800080"',
    ]);
  });

  test("black overrides a color set on the whole table", async () => {
    await loadTable(`{| style="color:red"\n|-\n| Ann\n|-\n| Bob\n|}`);
    pick("rowTextColor", 1, "#000000");
    expect(rowLines(await copiedTable())).toEqual(["|-", '|- style="color:#000000"']);
  });

  test("the × removes a row's text color, and its cells' colors, and undo puts them back", async () => {
    const wikitext = `{|
|- style="color:red; font-size:90%" bgcolor=#ffff00
| Ann
| style="color:blue; font-weight:bold" | 1881
|-
| Bob
| 1891
|}`;
    const resets = () => $("#wikitableWizardTable .rowTextReset");
    const shown = () => resets().get().map((button) => button.classList.contains("wtw-shown"));
    await loadTable(wikitext);
    const before = await copiedTable();
    expect(shown()).toEqual([true, false]);

    resets().first().trigger("click");
    expect(shown()).toEqual([false, false]);
    expect(cellColor(0)).toBe("");
    const after = await copiedTable();
    expect(after).not.toMatch(/color:(red|blue)/);
    expect(after).toContain("font-size:90%");
    expect(after).toContain("font-weight:bold");
    expect(after).toContain("bgcolor=#ffff00");

    $("#wikitableWizardUndo").trigger("click");
    expect(shown()).toEqual([true, false]);
    expect(await copiedTable()).toBe(before);
  });

  test("undo puts back the color that was changed, also in a new row", async () => {
    await loadTable(plain);
    pick("rowBgColor", 0, "#ffff00");
    pick("rowTextColor", 0, "#800080");
    $("#wikitableWizardUndo").trigger("click");
    expect(rowLines(await copiedTable())).toEqual(["|- bgcolor=#ffff00", "|-"]);

    $("#wikitableWizardAddRow").trigger("click");
    pick("rowBgColor", 2, "#ffff00");
    $("#wikitableWizardUndo").trigger("click");
    expect($("#wikitableWizardTable .rowBgColor").get(2).value).toBe("#ffffff");
  });

  test("advice appears only when it applies, and suits the page", async () => {
    await loadTable(plain);
    expect(advice()).toBe("");
    pick("rowBgColor", 0, "#e1f0b4");
    expect(advice()).toBe("");
    pick("rowTextColor", 0, "#800000");
    expect(advice()).toContain("strongly recommends against that on Open profiles");
    expect(advice()).toContain("don't rely on color alone");
    expect(advice()).not.toContain("hard to read");

    pageType.isProfileEdit = false;
    pageType.isSpaceEdit = true;
    pick("rowTextColor", 0, "#800001");
    expect(advice()).toContain("more freedom on free-space pages");
    pick("rowTextColor", 0, "#000000");
    expect(advice()).toBe("");
  });

  test("the color boxes offer palettes that are readable", async () => {
    await loadTable(plain);
    const palette = (selector) =>
      [...$(`#wikitableWizardTable ${selector}`).get(0).list.options].map((option) => option.value);
    const textPalette = palette(".rowTextColor");
    const bgPalette = palette(".rowBgColor");
    expect(textPalette[0]).toBe("#000000");
    expect(bgPalette[0]).toBe("#ffffff");
    textPalette.forEach((color) => expect(contrastRatio(color, "#ffffff")).toBeGreaterThanOrEqual(4.5));
    bgPalette.forEach((color) => expect(contrastRatio("#000000", color)).toBeGreaterThanOrEqual(4.5));
  });

  test("text that is hard to read is pointed out", async () => {
    await loadTable(`{|\n|-\n| Ann\n|- bgcolor=#222222\n| Bob\n|-\n| Cat || style="color:yellow" | Dan\n|}`);
    expect(advice()).toContain("rows 2, 3 may be hard to read");
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21);
    expect(contrastRatio("#ff0000", "#ffffff")).toBeCloseTo(4, 1);
  });
});

describe("Wikitable Wizard popup", () => {
  test("has its title, help and close buttons in one bar", () => {
    const bar = $("#wikitableWizardModal > .wtw-title-bar");
    expect(bar.find("h2").text()).toBe("Wikitable Wizard");
    expect(bar.find("button").get().map((button) => button.textContent)).toEqual(["?", "×"]);
  });

  test("handles say what they do, and say when merged cells stop them", async () => {
    await loadTable(`{|\n|-\n| Ann || 1881\n|}`);
    const titles = () =>
      $("#wikitableWizardTable .handle, #wikitableWizardTable .wtw-col-handle").get().map((handle) => handle.title);
    expect(titles()).toEqual(["Drag to move this column, or click here and use the arrow keys",
      "Drag to move this column, or click here and use the arrow keys",
      "Drag to move this row, or click here and use the arrow keys",
    ]);
    await loadTable(`{|\n|-\n| colspan="2" | Ann\n|-\n| Bob || 1891\n|}`);
    expect(new Set(titles())).toEqual(new Set(["Unmerge cells to move rows and columns"]));
  });

  test("deleting a column leaves the Bold and color headings alone", async () => {
    await loadTable(`{|\n|-\n| Ann || 1881\n|}`);
    $("#wikitableWizardTable tbody input.cell").first().trigger("contextmenu");
    $("#wikitableContextMenu [data-action='delete-column']").trigger("click");
    expect($("#wikitableWizardTable .wikitableWizardUI").get().map((th) => th.textContent)).toEqual([
      "Bold",
      "BG / Text",
    ]);
    expect($("#wikitableWizardTable .wtw-col-handle")).toHaveLength(1);
  });
});

const cellInput = (row, column) => $("#wikitableWizardTable tbody tr").eq(row).find("input.cell").eq(column);
const menuAction = (row, column, action) => {
  cellInput(row, column).trigger("contextmenu");
  $(`#wikitableContextMenu [data-action='${action}']`).trigger("click");
};
const press = (element, key, options = {}) => element.trigger($.Event("keydown", { key, ...options }));
const gridTexts = () =>
  $("#wikitableWizardTable tbody tr")
    .get()
    .map((row) =>
      $(row)
        .find("input.cell")
        .get()
        .map((input) => input.value)
    );
const warning = () => $("#wikitableWizardWarning").text();

describe("Wikitable Wizard keeps everything in a table", () => {
  test.each([
    ["text on more lines", "{|\n|-\n| Ann\nSmith || 1881\n|-\n|\n* One\n* Two\n| 1891\n|}"],
    ["a styled cell with a list", '{|\n|-\n| style="color:red" |\n* One\n* Two\n| 1891\n|}'],
    ["a ↵ of its own", "{|\n|-\n| Press ↵\nnow || 1891\n|}"],
    ["bold on every line", "{|\n|-\n| '''Ann'''\n'''Smith''' || '''1881'''\n|}"],
    ["row headers", "{|\n|-\n! Name !! Year\n|-\n! Ann\n| 1881\n|-\n! Bob\n| 1891\n|}"],
    ["empty columns and rows", "{|\n|-\n| Ann ||  || 1881\n|-\n| Bob ||  || 1891\n|-\n|  ||  || \n|}"],
    ["templates", "{|\n|-\n| {{Image|file=a.jpg\n|caption=Ann}} || 1881\n|}"],
    ["references and nowiki", '{|\n|-\n| Ann<ref name="a">A || B</ref> || <nowiki>a || b</nowiki>\n|}'],
    ["a table in a cell", "{|\n|-\n| Ann\n{|\n|-\n| In || side\n|}\n| 1881\n|}"],
    ["a partly bold caption", "{|\n|+'''1881''' Census\n|-\n| Ann\n|}"],
    ["cells without a row line", "{|\n| Ann || 1881\n|}"],
    ["quotes and links with pipes", '{|\n|-\n| "Annie" [[Smith-1|Ann]] || 1881\n|}'],
  ])("%s", async (name, table) => {
    await loadTable(table);
    const squeeze = (text) => text.replace(/[ \t]+/g, "");
    const expected = name === "cells without a row line" ? table.replace("{|", "{|\n|-") : table;
    expect(squeeze(await copiedTable())).toBe(squeeze(expected));
    expect(warning()).toBe("");
  });

  test("says so when something would be lost, or when only the first table was opened", async () => {
    await loadTable("{|\nStray words\n|-\n| Ann\n|}");
    expect(warning()).toContain("Stray words");
    await loadTable("{|\n|-\n| Ann\n|}\n\n{|\n|-\n| Bob\n|}");
    expect(warning()).toContain("Only the first table");
    expect(gridTexts()).toEqual([["Ann"]]);
    await loadTable("{|\n|-\n| Ann\n|}");
    expect(warning()).toBe("");
  });

  test("values with quotes in a list aren't cut short", async () => {
    await loadTable('Ann "Annie"\t1881\nBob\t1891');
    expect(gridTexts().flat()).toContain('Ann "Annie"');
  });
});

describe("Wikitable Wizard Save Changes", () => {
  const table = "{|\n|-\n| Ann\n|}";
  const save = async () => {
    $("#wikitableWizardGenerateAndReplaceTable").trigger("click");
    await settle();
  };
  const isOpen = () => $("#wikitableWizardModal").css("display") !== "none";
  beforeEach(async () => {
    $("#wikitableWizardModal").show();
    await loadTable(table);
    window.selectedTable = table;
  });
  afterEach(() => {
    window.selectedTable = null;
    enhancedEditorOn.mockReturnValue(false);
  });

  test("replaces the table and closes", async () => {
    $("#wpTextbox1").val(`Before\n${table}\nAfter`);
    cellInput(0, 0).val("Bob $& $1");
    await save();
    expect($("#wpTextbox1").val()).toBe("Before\n{|\n|-\n| Bob $& $1\n|}\nAfter");
    expect(isOpen()).toBe(false);
  });

  test("stays open and says so when the table isn't there", async () => {
    $("#wpTextbox1").val("Something else");
    await save();
    expect($("#wpTextbox1").val()).toBe("Something else");
    expect(warning()).toContain("Nothing was saved");
    expect(isOpen()).toBe(true);
  });

  test("does nothing with an empty grid", async () => {
    $("#wpTextbox1").val(table);
    cellInput(0, 0).val("");
    await save();
    expect($("#wpTextbox1").val()).toBe(table);
    expect(isOpen()).toBe(true);
  });

  test("uses the Enhanced Editor's own text when it's on", async () => {
    enhancedEditorOn.mockReturnValue(true);
    readEnhancedEditor.mockResolvedValue({ text: `New words\n${table}`, from: 0, to: 0 });
    writeEnhancedEditor.mockResolvedValue(true);
    $("#wpTextbox1").val(table);
    cellInput(0, 0).val("Bob");
    await save();
    expect(writeEnhancedEditor.mock.calls[0][0]).toBe("New words\n{|\n|-\n| Bob\n|}");
    expect($("#wpTextbox1").val()).toBe(table);
  });

  test("keeps the line breaks around a list", async () => {
    window.selectedTable = "\n:Ann,1881\n";
    $("#wpTextbox1").val("Before\n:Ann,1881\nAfter");
    await save();
    expect($("#wpTextbox1").val()).toBe("Before\n{|\n|-\n| Ann\n|}\nAfter");
  });
});

describe("Wikitable Wizard Undo and Redo", () => {
  const undo = () => $("#wikitableWizardUndo").trigger("click");
  const redo = () => $("#wikitableWizardRedo").trigger("click");
  beforeEach(() => loadTable("{|\n|-\n| Ann || 1881\n|-\n| Bob || 1891\n|}"));

  test("undoing Add Row keeps what was typed, and Redo puts the row back", () => {
    cellInput(0, 0).val("Anna").trigger("change");
    $("#wikitableWizardAddRow").trigger("click");
    undo();
    expect(gridTexts()).toEqual([["Anna", "1881"], ["Bob", "1891"]]);
    redo();
    expect(gridTexts()).toHaveLength(3);
    undo();
    undo();
    expect(gridTexts()[0][0]).toBe("Ann");
  });

  test("a new change does away with Redo", () => {
    cellInput(0, 0).val("Anna").trigger("change");
    undo();
    expect($("#wikitableWizardRedo").css("display")).not.toBe("none");
    cellInput(0, 0).val("Annie").trigger("change");
    expect($("#wikitableWizardRedo").css("display")).toBe("none");
  });

  test("Reset, paste and the options can be undone", async () => {
    $("#wikitableWizardReset").trigger("click");
    undo();
    expect(gridTexts()[1]).toEqual(["Bob", "1891"]);

    readFromClipboard.mockResolvedValue("Smith\nJones");
    menuAction(0, 0, "paste");
    await settle();
    expect(gridTexts()[0][0]).toBe("Smith↵Jones");
    undo();
    expect(gridTexts()[0][0]).toBe("Ann");

    $("#wikitableWizardHeaderRow").prop("checked", true).trigger("change");
    undo();
    expect($("#wikitableWizardHeaderRow").prop("checked")).toBe(false);
  });
});

describe("Wikitable Wizard files", () => {
  const drag = (type, files) =>
    $("#wikitableWizardTable").trigger(
      $.Event(type, { originalEvent: { preventDefault: () => {}, dataTransfer: { types: files ? ["Files"] : ["text/plain"], files } } })
    );

  test("can be dropped anywhere on the popup, which says so", async () => {
    drag("dragover", []);
    expect($("#wikitableWizardDropHere").css("display")).toBe("flex");
    expect($("#wikitableWizardDropHere").text()).toContain("Drop your file here");
    drag("drop", [new File(['Name,Year\n"Ann ""Annie""",1881'], "a.csv")]);
    await settle();
    await settle();
    expect($("#wikitableWizardDropHere").css("display")).toBe("none");
    expect(gridTexts().flat()).toContain("1881");
  });

  test("CSV values in quotes can have commas, quotes and lines in them", async () => {
    drag("drop", [new File(['\uFEFFFull Name Here,Place\r\n"Ann ""Annie""","Boston, Massachusetts"\r\nBob,"a\r\nb"\r\n'], "a.CSV")]);
    await settle();
    await settle();
    expect(gridTexts().slice(-2)).toEqual([['Ann "Annie"', "Boston, Massachusetts"], ["Bob", "a<br>b"]]);
  });

  test("dragged text is left alone", () => {
    drag("dragover");
    expect($("#wikitableWizardDropHere").css("display")).toBe("none");
  });
});

describe("Wikitable Wizard sorting", () => {
  const column = (index) => gridTexts().map((row) => row[index]);
  const sort = (index) => $("#wikitableWizardTable .wtw-sort").eq(index).trigger("click");

  test("goes up, then down, with the header row and row styles staying right", async () => {
    await loadTable(
      '{|\n|-\n! Name !! Age\n|- style="color:red"\n| Ann || 10\n|-\n| Bob || 9\n|-\n| Cat || \n|-\n| Dan || 6/12\n|}'
    );
    sort(1);
    expect(column(0)).toEqual(["Name", "Dan", "Bob", "Ann", "Cat"]);
    sort(1);
    expect(column(0)).toEqual(["Name", "Ann", "Bob", "Dan", "Cat"]);
    expect(rowLines(await copiedTable())[1]).toBe('|- style="color:red"');
    $("#wikitableWizardUndo").trigger("click");
    expect(column(0)).toEqual(["Name", "Dan", "Bob", "Ann", "Cat"]);
  });

  test("knows dates, ages, money and links", () => {
    const sorted = (texts) => getSortedOrder(texts).map((index) => texts[index]);
    expect(sorted(["3 Mar 1881", "1880", "Jan 1881", "abt 1879", "1881-02-05"])).toEqual([
      "abt 1879", "1880", "Jan 1881", "1881-02-05", "3 Mar 1881",
    ]);
    expect(sorted(["2", "11 months", "3 days", "1,000"])).toEqual(["3 days", "11 months", "2", "1,000"]);
    expect(sorted(["[[Smith-1|Zoe]]", "'''Ann'''", "", "bob"])).toEqual(["'''Ann'''", "bob", "[[Smith-1|Zoe]]", ""]);
  });

  test("leaves headings at the top without being told", async () => {
    await loadTable("{|\n|-\n| Name || Year\n|-\n| Bob || 1891\n|-\n| Ann || 1881\n|}");
    sort(1);
    expect(column(0)).toEqual(["Name", "Ann", "Bob"]);
  });
});

describe("Wikitable Wizard cells and columns", () => {
  beforeEach(() => loadTable("{|\n|-\n| Ann || 1881\n|-\n| Bob || 1891\n|}"));

  test("one cell can have its own colors, and lose them", async () => {
    cellInput(1, 0).trigger("contextmenu");
    $("#wikitableContextMenu .wtw-cell-bg").val("#e1f0b4").trigger("input").trigger("change");
    $("#wikitableContextMenu .wtw-cell-text").val("#ff0000").trigger("input").trigger("change");
    expect($("#wikitableContextMenu")).toHaveLength(1);
    const table = await copiedTable();
    expect(table).toMatch(/\| (?=.*bgcolor=#e1f0b4)(?=.*style="color:#ff0000").* \| Bob \|\| 1891/);
    expect(table).toContain("| Ann || 1881");
    $("#wikitableContextMenu .wtw-cell-reset").trigger("click");
    expect(await copiedTable()).toContain("| Bob || 1891");
  });

  test("a column can be aligned, and put back", async () => {
    menuAction(0, 1, "align-right");
    expect(cellInput(1, 1).get(0).style.textAlign).toBe("right");
    expect(await copiedTable()).toContain("| Ann || align=right | 1881\n|-\n| Bob || align=right | 1891");
    menuAction(0, 1, "align-left");
    expect(await copiedTable()).toContain("| Ann || 1881\n|-\n| Bob || 1891");
  });

  test("handles move with the arrow keys", () => {
    press($("#wikitableWizardTable .handle").eq(1), "ArrowUp");
    expect(gridTexts()).toEqual([["Bob", "1891"], ["Ann", "1881"]]);
    press($("#wikitableWizardTable .wtw-col-handle").eq(0), "ArrowRight");
    expect(gridTexts()).toEqual([["1891", "Bob"], ["1881", "Ann"]]);
    press($("#wikitableWizardTable .wtw-col-handle").eq(1), "ArrowRight");
    expect(gridTexts()[0]).toEqual(["1891", "Bob"]);
    $("#wikitableWizardUndo").trigger("click");
    expect(gridTexts()[0]).toEqual(["Bob", "1891"]);
  });

  test("Tab in the last cell adds a row, once", () => {
    press(cellInput(0, 1), "Tab");
    expect(gridTexts()).toHaveLength(2);
    press(cellInput(1, 1), "Tab");
    expect(gridTexts()).toHaveLength(3);
    expect(document.activeElement).toBe(cellInput(2, 0).get(0));
    press(cellInput(2, 1), "Tab");
    expect(gridTexts()).toHaveLength(3);
  });

  test("Enter goes down without submitting, and Shift+Enter adds a line", async () => {
    const enter = $.Event("keydown", { key: "Enter" });
    cellInput(0, 0).trigger(enter);
    expect(enter.isDefaultPrevented()).toBe(true);
    expect(document.activeElement).toBe(cellInput(1, 0).get(0));
    cellInput(1, 0).get(0).setSelectionRange(3, 3);
    press(cellInput(1, 0), "Enter", { shiftKey: true });
    cellInput(1, 0).val(`${cellInput(1, 0).val()}Smith`);
    expect(await copiedTable()).toContain("| Bob\nSmith\n| 1891");
  });
});

describe("Wikitable Wizard preview", () => {
  test("opens, and follows the grid", async () => {
    await loadTable("{|\n|-\n! Name\n|-\n| '''Ann'''\n|}");
    $("#wikitableWizardPreviewButton").trigger("click");
    expect($("#wikitableWizardPreview th").text()).toBe("Name");
    expect($("#wikitableWizardPreview td b").text()).toBe("Ann");
    cellInput(1, 0).val("Bob").trigger("change");
    expect($("#wikitableWizardPreview td").text().trim()).toBe("Bob");
    $("#wikitableWizardPreviewButton").trigger("click");
    expect($("#wikitableWizardPreview").css("display")).toBe("none");
  });

  test("shows links, lists and references, and runs nothing", () => {
    const cell = (text) => buildTable(`{|\n|-\n| ${text}\n|}`).querySelector("td").innerHTML;
    expect(cell("[[Smith-1|Ann]]<ref>x</ref>")).toBe(
      '<a href="https://www.wikitree.com/wiki/Smith-1" target="_blank" rel="noopener">Ann</a><sup>[1]</sup>'
    );
    expect(cell("\n* One\n** Two\n* Three")).toBe("<ul><li> One<ul><li> Two</li></ul></li><li> Three</li></ul>");
    expect(cell("<img src=x onerror=alert(1)>")).toContain("&lt;img");
    const table = buildTable('{| onclick="alert(1)" style="color:red; background:url(https://x.test/a)"\n|-\n| A\n|}');
    expect(table.getAttribute("onclick")).toBeNull();
    expect(table.getAttribute("style")).toBe("color:red !important");
  });
});

test("after saving, a reopened Wizard has no table to save over", async () => {
  const table = "{|\n|-\n| Ann\n|}";
  await loadTable(table);
  window.selectedTable = table;
  $("#wpTextbox1").val(table);
  $("#wikitableWizardGenerateAndReplaceTable").show().trigger("click");
  await settle();
  expect(window.selectedTable).toBeNull();
  expect($("#wikitableWizardGenerateAndReplaceTable").css("display")).toBe("none");
});

describe("Rows with fewer cells than others", () => {
  const shortRows = `{| border="1" cellpadding="2"
|-
| Date: || 3 Sep 1855
|-
| Groom: || John Smith || full age || bachelor
|-
| Witnesses: || Ann Brown
|}`;
  const boxCounts = () =>
    $("#wikitableWizardTable tbody tr")
      .get()
      .map((row) => $(row).find("input.cell").length);
  const box = (row, column) => $("#wikitableWizardTable tbody tr").eq(row).find("input.cell").eq(column);

  beforeAll(() => {
    $("#wikitableWizardModal").remove();
    createWikitableWizard();
  });
  beforeEach(() => loadTable(shortRows));

  test("are filled out in the grid, and stay as they were if that isn't used", async () => {
    expect(boxCounts()).toEqual([4, 4, 4]);
    expect($("#wikitableWizardWarning").text()).toBe("");
    expect(await copiedTable()).toBe(shortRows);
  });

  test("keep what's typed in the cells they didn't have, in the right column", async () => {
    box(0, 3).val("by banns").trigger("change");
    expect(await copiedTable()).toBe(shortRows.replace("3 Sep 1855", "3 Sep 1855 ||  || by banns"));
  });

  test("line up with an added column", async () => {
    $("#wikitableWizardAddColumn").trigger("click");
    expect(boxCounts()).toEqual([5, 5, 5]);
    box(2, 4).val("x").trigger("change");
    expect((await copiedTable()).split("\n").find((line) => line.includes("Witnesses"))).toMatch(/Ann Brown( \|\| ){3}x$/);
  });

  test("line up beside a cell that spans rows", async () => {
    const spanning = `{| border="1"
|-
| a || b || rowspan="2" | c
|-
| d
|}`;
    await loadTable(spanning);
    expect(boxCounts()).toEqual([3, 2]);
    expect(await copiedTable()).toBe(spanning);
  });
});
