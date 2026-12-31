/** @jest-environment jsdom */
const mockEnhanced = { isOn: false, canRead: true, canWrite: true, text: "" };
jest.mock("../../core/enhancedEditor.js", () => ({
  enhancedEditorOn: () => mockEnhanced.isOn,
  readEnhancedEditor: async () => (mockEnhanced.canRead ? { text: mockEnhanced.text } : null),
  writeEnhancedEditor: async (text) => {
    if (mockEnhanced.canWrite) mockEnhanced.text = text;
    return mockEnhanced.canWrite;
  },
  revealInBiography: jest.fn(async () => true),
}));
jest.mock("../../core/options/options_storage.js", () => ({
  checkIfFeatureEnabled: async () => false,
  getEnabledStateForAllFeatures: async () => ({}),
  getFeatureOptions: async () => ({}),
}));
jest.mock("../../core/API/wtPlusData.js", () => ({ dataTables: {}, dataTablesLoad: async () => {}, dataTableTemplateFindByName: () => undefined }));
jest.mock("../../core/pageType.js", () => ({ isProfileEdit: true, mainDomain: "www.wikitree.com" }));
jest.mock("../../core/common.js", () => ({ profilePerson: {} }));
jest.mock("../../core/API/WikiTreeAPI.js", () => ({ WikiTreeAPI: {} }));
jest.mock("../auto_bio/auto_bio_loader.js", () => ({}));
jest.mock("../chat/load_genie.js", () => ({}));
jest.mock("../../core/ai_slow_notice.js", () => ({ listenForSlowAi: () => {} }));
jest.mock("../../core/editToolbar/editToolbarProfileOptions.js", () => ({ __esModule: true, default: [] }));
jest.mock("../../core/editToolbar/editToolbarSpaceOptions.js", () => ({ __esModule: true, default: [] }));
jest.mock("../wikitable_wizard/wikitable_wizard_loader.js", () => ({ closeWizardForVisualEditor: () => {} }));

const BIO = "== Biography ==\nAnn was born in Ohio.<ref>1880 census</ref>\n\n== Sources ==\n<references />\n";
const box = () => document.getElementById("wpTextbox1");
const popup = () => document.getElementById("wbeVisualEditor");
const press = (name) => [...popup().querySelectorAll("button")].reverse().find((button) => button.textContent === name).click();
const settle = () => new Promise((resolve) => setTimeout(resolve, 30));

let createEditor;
let view;
async function open() {
  const setup = require("./editorSetup");
  createEditor = jest.spyOn(setup, "createEditor");
  await require("./visual_editor").openVisualEditor();
  view = createEditor.mock.results[0]?.value;
}
async function typeAndPressDone() {
  window.wbeOpenEditor.insert("New ");
  press("Done");
  press("Put in the edit box");
  await settle();
}
/** Selects the first item of a kind, as the arrow keys do, and presses a key. */
function pressOn(kind, key) {
  const { NodeSelection } = require("prosemirror-state");
  let at = null;
  view.state.doc.descendants((node, pos) => {
    if (at === null && node.attrs.kind === kind) at = pos;
  });
  view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, at)));
  const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
  view.dom.dispatchEvent(event);
}

beforeEach(() => {
  jest.resetModules();
  Object.assign(mockEnhanced, { isOn: false, canRead: true, canWrite: true, text: "" });
  document.body.innerHTML = `<button id="previewButton" accesskey="p"></button><button id="wbeVisualEditorButton"></button>
    <input type="button" id="toggleMarkupColor" value=""><textarea id="wpTextbox1"></textarea>`;
  box().value = BIO;
  global.chrome = { runtime: { getURL: (path) => path } };
  window.matchMedia = () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} });
  window.alert = jest.fn();
  window.prompt = jest.fn();
  Range.prototype.getClientRects = () => [];
  Range.prototype.getBoundingClientRect = () => ({ top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0 });
  Element.prototype.scrollIntoView = () => {};
  document.elementFromPoint = () => null;
  document.execCommand = () => false;
  jest.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  jest.restoreAllMocks();
  delete window.wbeOpenEditor;
});

describe("putting the text in the edit box", () => {
  test("puts it in the plain box and closes", async () => {
    await open();
    await typeAndPressDone();
    expect(box().value).toContain("New ");
    expect(popup()).toBeNull();
  });

  test("a second press while it's being put in does nothing more", async () => {
    await open();
    window.wbeOpenEditor.insert("New ");
    press("Done");
    press("Put in the edit box");
    press("Put in the edit box");
    await settle();
    expect(popup()).toBeNull();
    expect(box().value.match(/New /g)).toHaveLength(1);
  });

  test("says when the box has changed, and replaces it only on another press", async () => {
    await open();
    box().value = "Changed by something else";
    await typeAndPressDone();
    expect(box().value).toBe("Changed by something else");
    expect(popup().textContent).toContain("The edit box has changed");
    press("Put in the edit box");
    await settle();
    expect(box().value).toContain("New ");
  });

  test("doesn't ask when the box already has the text", async () => {
    await open();
    window.wbeOpenEditor.insert("New ");
    box().value = window.wbeOpenEditor.getText();
    press("Done");
    press("Put in the edit box");
    await settle();
    expect(popup()).toBeNull();
  });

  test("keeps everything open, with the text to copy, when it can't be put in", async () => {
    await open();
    // (a box that doesn't take the text)
    Object.defineProperty(box(), "value", { get: () => BIO, set: () => {}, configurable: true });
    await typeAndPressDone();
    expect(popup().textContent).toContain("couldn't be put in the edit box");
    const copy = [...popup().querySelectorAll("textarea")].pop();
    expect(copy.value).toBe(window.wbeOpenEditor.getText());
    expect(copy.value).toContain("New ");
    expect(window.prompt).not.toHaveBeenCalled();
    // Once the box works again, it can be tried again
    delete box().value;
    press("Close");
    press("Put in the edit box");
    await settle();
    expect(popup()).toBeNull();
    expect(box().value).toContain("New ");
  });
});

describe("with the enhanced editor on", () => {
  /** WikiTree's own button, which copies the enhanced editor's text to the box when it's turned off. */
  const addToggle = () =>
    document.getElementById("toggleMarkupColor").addEventListener("click", () => {
      if (mockEnhanced.isOn) box().value = mockEnhanced.text;
      else mockEnhanced.text = box().value;
      mockEnhanced.isOn = !mockEnhanced.isOn;
    });
  beforeEach(() => {
    Object.assign(mockEnhanced, { isOn: true, text: BIO });
    box().value = "Old text in the hidden box";
  });

  test("reads and writes the enhanced editor", async () => {
    await open();
    await typeAndPressDone();
    expect(mockEnhanced.text).toContain("New ");
    expect(popup()).toBeNull();
  });

  test("never opens the hidden box's old text when the enhanced editor can't be read", async () => {
    mockEnhanced.canRead = false;
    await open();
    expect(popup()).toBeNull();
    expect(window.alert.mock.calls[0][0]).toContain("can't read the text in the enhanced editor");
  });

  test("turns the enhanced editor off for the moment when it can't be read or written", async () => {
    addToggle();
    Object.assign(mockEnhanced, { canRead: false, canWrite: false });
    await open();
    expect(window.wbeOpenEditor.getText()).toBe(BIO);
    await typeAndPressDone();
    expect(mockEnhanced.isOn).toBe(true);
    expect(mockEnhanced.text).toContain("New ");
    expect(popup()).toBeNull();
  });

  test("replaces nothing, and keeps the text, when the enhanced editor stops answering", async () => {
    await open();
    Object.assign(mockEnhanced, { canRead: false, canWrite: false });
    await typeAndPressDone();
    expect(mockEnhanced.text).toBe(BIO);
    expect(popup().textContent).toContain("couldn't be put in the edit box");
  });
});

describe("when it can't be opened", () => {
  test.each([
    ["the editor can't be made", () => jest.spyOn(require("./editorSetup"), "createEditor").mockImplementation(() => { throw new Error("no"); })],
    ["something fails after that", () => jest.spyOn(require("./checks"), "findIssues").mockImplementation(() => { throw new Error("no"); })],
  ])("leaves nothing behind: %s", async (name, fail) => {
    const listening = new Set();
    for (const target of [window, document]) {
      const { addEventListener, removeEventListener } = target;
      jest.spyOn(target, "addEventListener").mockImplementation(function (type, run, ...rest) {
        if (["beforeunload", "resize", "selectionchange"].includes(type)) listening.add(run);
        return addEventListener.call(this, type, run, ...rest);
      });
      jest.spyOn(target, "removeEventListener").mockImplementation(function (type, run, ...rest) {
        listening.delete(run);
        return removeEventListener.call(this, type, run, ...rest);
      });
    }
    fail();
    await expect(require("./visual_editor").openVisualEditor()).rejects.toThrow("no");
    expect(popup()).toBeNull();
    expect(listening.size).toBe(0);
    expect(window.wbeOpenEditor).toBeUndefined();
    expect(document.body.classList.contains("wbe-ve-open")).toBe(false);
    expect(document.getElementById("previewButton").getAttribute("accesskey")).toBe("p");
    // and it can be opened again
    jest.restoreAllMocks();
    await open();
    expect(popup()).not.toBeNull();
  });
});

describe("with the keyboard", () => {
  test.each([
    ["ref", BIO, "1880 census"],
    ["category", `[[Category: Ohio]]\n${BIO}`, "Ohio"],
    ["template", `{{Unknown Sticker|x=1}}\n${BIO}`, "Unknown Sticker"],
    ["comment", BIO.replace("Ohio.", "Ohio.<!-- a note -->"), "a note"],
  ])("Enter opens a selected %s and leaves the text alone", async (kind, text) => {
    box().value = text;
    await open();
    pressOn(kind, "Enter");
    expect(popup().querySelector("[role=dialog] .wbe-ve-title, .wbe-ve-layer [role=dialog]")).not.toBeNull();
    expect(window.wbeOpenEditor.getText()).toBe(text);
  });

  test("says what's selected and what can be done", async () => {
    await open();
    view.focus();
    popup().dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight" }));
    pressOn("ref", "Shift");
    expect(popup().querySelector(".wbe-ve-status").textContent).toBe("Source 1. Press Enter to change it or Delete to remove it.");
    view.dispatch(view.state.tr.setSelection(require("prosemirror-state").TextSelection.atStart(view.state.doc)));
    expect(popup().querySelector(".wbe-ve-status").textContent).toBe("");
  });

  test("Delete removes a selected sticker", async () => {
    box().value = `{{Unknown Sticker|x=1}}\n${BIO}`;
    await open();
    pressOn("template", "Delete");
    expect(window.wbeOpenEditor.getText()).toBe(BIO);
  });

  test("Enter on the list of sources goes to the first, the arrows go on, and Escape goes back", async () => {
    box().value = BIO.replace("</ref>", "</ref> She lived there.<ref>1890 census</ref>");
    await open();
    pressOn("references", "Enter");
    const key = (name) => document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true }));
    expect(document.activeElement.textContent).toBe("Edit source 1");
    key("ArrowDown");
    expect(document.activeElement.textContent).toBe("Edit source 2");
    key("ArrowDown");
    expect(document.activeElement.textContent).toBe("Edit source 2");
    key("Escape");
    expect(document.activeElement).toBe(view.dom);
    expect(popup()).not.toBeNull();
    pressOn("references", "Enter");
    document.activeElement.click();
    expect(popup().querySelectorAll(".wbe-ve-layer")).toHaveLength(1);
    expect(popup().querySelector(".wbe-ve-layer").textContent).toContain("What the source says");
  });
});
