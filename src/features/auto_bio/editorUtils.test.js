jest.mock("../../core/common", () => ({ treeImageURL: "" }));
jest.mock("../../core/enhancedEditor", () => ({
  DeactivateEnhancedEditorIfPresent: jest.fn(() => true),
  ReactivateEnhancedEditorIfNeeded: jest.fn(),
  enhancedEditorOn: jest.fn(() => false),
  readEnhancedEditor: jest.fn(),
  writeEnhancedEditor: jest.fn(async () => true),
}));

import $ from "jquery";
import * as editor from "../../core/enhancedEditor";
import { findAutoBioCommentStart, getBioText, setBioText } from "./editorUtils.js";

function setBox(text) {
  document.body.innerHTML = '<textarea id="wpTextbox1"></textarea>';
  $("#wpTextbox1").val(text);
}

beforeEach(() => {
  jest.clearAllMocks();
  editor.enhancedEditorOn.mockReturnValue(false);
});

describe("with the enhanced editor off", () => {
  test("reads and writes the box", async () => {
    setBox("old");
    expect(await getBioText()).toBe("old");
    await setBioText("new\n");
    expect($("#wpTextbox1").val()).toBe("new\nold");
    await setBioText("replaced", "replace");
    expect($("#wpTextbox1").val()).toBe("replaced");
    expect(editor.readEnhancedEditor).not.toHaveBeenCalled();
    expect(editor.DeactivateEnhancedEditorIfPresent).not.toHaveBeenCalled();
  });
});

describe("with the enhanced editor on", () => {
  beforeEach(() => editor.enhancedEditorOn.mockReturnValue(true));

  test("getBioText reads the editor and brings the stale box up to date", async () => {
    setBox("stale");
    editor.readEnhancedEditor.mockResolvedValue({ text: "current", from: 0, to: 0 });
    expect(await getBioText()).toBe("current");
    expect($("#wpTextbox1").val()).toBe("current");
    expect(editor.DeactivateEnhancedEditorIfPresent).not.toHaveBeenCalled();
  });

  test("setBioText puts the text at the top as one write, keeping the cursor with its text", async () => {
    setBox("stale");
    editor.readEnhancedEditor.mockResolvedValue({ text: "old bio", from: 2, to: 4 });
    await setBioText("new\n");
    expect(editor.writeEnhancedEditor).toHaveBeenCalledTimes(1);
    expect(editor.writeEnhancedEditor).toHaveBeenCalledWith("new\nold bio", 6, 8);
    expect(editor.DeactivateEnhancedEditorIfPresent).not.toHaveBeenCalled();
  });

  test("setBioText replace keeps the cursor inside the new text", async () => {
    setBox("stale");
    editor.readEnhancedEditor.mockResolvedValue({ text: "a long old bio", from: 10, to: 12 });
    await setBioText("short", "replace");
    expect(editor.writeEnhancedEditor).toHaveBeenCalledWith("short", 5, 5);
  });

  test("setBioText writes nothing when the text is unchanged", async () => {
    setBox("same");
    editor.readEnhancedEditor.mockResolvedValue({ text: "same", from: 0, to: 0 });
    await setBioText("same", "replace");
    expect(editor.writeEnhancedEditor).not.toHaveBeenCalled();
  });

  test("falls back to the box when the editor can't be written", async () => {
    setBox("stale");
    editor.readEnhancedEditor.mockResolvedValue({ text: "old", from: 0, to: 0 });
    editor.writeEnhancedEditor.mockResolvedValueOnce(false);
    await setBioText("new", "replace");
    expect($("#wpTextbox1").val()).toBe("new");
  });

  test("falls back to switching the editor off when it can't be read", async () => {
    setBox("synced by the toggle");
    editor.readEnhancedEditor.mockResolvedValue(null);
    expect(await getBioText()).toBe("synced by the toggle");
    await setBioText("new\n");
    expect($("#wpTextbox1").val()).toBe("new\nsynced by the toggle");
    expect(editor.DeactivateEnhancedEditorIfPresent).toHaveBeenCalledTimes(2);
    expect(editor.ReactivateEnhancedEditorIfNeeded).toHaveBeenCalledWith(true);
    expect(editor.writeEnhancedEditor).not.toHaveBeenCalled();
  });
});

describe("findAutoBioCommentStart", () => {
  const marker = "<!-- \n--- WikiTree Browser Extension Auto Bio ---\nDelete this. -->\nOld bio";

  test("finds the Auto Bio comment, not an earlier one", () => {
    const newBio = "<!-- Please keep this. -->\n== Biography ==\nNew bio.\n";
    expect(findAutoBioCommentStart(newBio + marker)).toBe(newBio.length);
    expect(findAutoBioCommentStart(marker)).toBe(0);
  });

  test("is -1 without one", () => {
    expect(findAutoBioCommentStart("<!-- A note -->\nWikiTree Browser Extension Auto Bio")).toBe(-1);
  });
});
