/*
Reads and writes the page's edit box for the visual editor. With WikiTree's enhanced editor on, the box itself is hidden
and out of date, so its text is never used as it is: the enhanced editor is asked, or else switched off for the moment,
which brings the box up to date.
*/
import { enhancedEditorOn, readEnhancedEditor, writeEnhancedEditor } from "../../core/enhancedEditor";

const boxOf = () => document.getElementById("wpTextbox1");

/** Runs something on the box with the enhanced editor off, then turns it on again. Null if it can't be turned off. */
function withEditorOff(run) {
  const press = () => document.getElementById("toggleMarkupColor")?.click();
  press();
  if (enhancedEditorOn()) return null;
  try {
    return run(boxOf());
  } finally {
    press();
  }
}

/** The text on the page now, or null if it can't be read. */
export async function readEditBox() {
  if (!enhancedEditorOn()) return boxOf().value;
  const editor = await readEnhancedEditor().catch(() => null);
  return editor ? editor.text : withEditorOff((box) => box.value);
}

/** Where two texts start to differ, and where the differing part ends in each. */
function differingPart(before, after) {
  let start = 0;
  const shortest = Math.min(before.length, after.length);
  while (start < shortest && before[start] === after[start]) start++;
  let same = 0;
  while (same < shortest - start && before[before.length - 1 - same] === after[after.length - 1 - same]) same++;
  return { start, beforeEnd: before.length - same, afterEnd: after.length - same };
}

function writePlainBox(text) {
  const box = boxOf();
  const { start, beforeEnd, afterEnd } = differingPart(box.value, text);
  const part = text.slice(start, afterEnd);
  let isDone = false;
  if (box.offsetParent) {
    // Typed in, so that the browser's own Undo works
    box.focus({ preventScroll: true });
    box.setSelectionRange(start, beforeEnd);
    try {
      isDone = document.execCommand(part ? "insertText" : "delete", false, part) && box.value === text;
    } catch {
      isDone = false;
    }
  }
  if (!isDone) {
    box.value = text;
    box.dispatchEvent(new Event("input", { bubbles: true }));
  }
  box.dispatchEvent(new Event("change", { bubbles: true }));
  box.setSelectionRange(start, start);
  return box.value === text;
}

/** Puts the text on the page. isDone is false if it isn't there afterward; start is where the change starts. */
export async function writeEditBox(text) {
  const before = await readEditBox();
  if (before === null) return { start: 0, isDone: false };
  const { start } = differingPart(before, text);
  if (before === text) return { start, isDone: true };
  if (!enhancedEditorOn()) return { start, isDone: writePlainBox(text) };
  const isWritten = await writeEnhancedEditor(text, start).catch(() => false);
  if (isWritten && (await readEditBox()) === text) return { start, isDone: true };
  // The enhanced editor is off while the box changes, so that it picks up the change
  return { start, isDone: Boolean(withEditorOff(() => writePlainBox(text))) };
}
