import $ from "jquery";
import { treeImageURL } from "../../core/common";
import {
  DeactivateEnhancedEditorIfPresent,
  ReactivateEnhancedEditorIfNeeded,
  enhancedEditorOn,
  readEnhancedEditor,
  writeEnhancedEditor,
} from "../../core/enhancedEditor";
import "./editorUtils.css";

export function addWorking() {
  /* The class keeps this rule off the #working image other features show. */
  const working = $("<img id='working' class='autoBioWorking' src='" + treeImageURL + "'>");
  $("#wpTextbox1").before(working);
}

export function removeWorking() {
  $("#working").remove();
  $("#autoBioWorkingNote").remove();
}

// "Still working" under the spinner while a slow AI reply is awaited (src/core/ai_slow_notice.js).
export function showWorkingNote(text) {
  if (!$("#working.autoBioWorking").length) return;
  $("#autoBioWorkingNote").remove();
  $("<div id='autoBioWorkingNote' role='status'></div>").text(text).insertAfter("#working.autoBioWorking");
}

export function removeWorkingNote() {
  $("#autoBioWorkingNote").remove();
}

/*
With WikiTree's enhanced editor (CodeMirror) on, the box (#wpTextbox1) is hidden and out of date. These read and
write the editor itself (core/enhancedEditor.js), instead of switching it off and on, which loses its undo
history, cursor and scroll (2026-12-11). getBioText also copies what it reads into the box, so the Auto Bio
helpers that read the box see current text. If the editor can't be read, they fall back to switching it off
for the moment, as they always did. With the editor off, they use the box.
*/

// Runs fn on the box with the editor switched off, and switches it back on after.
function withEditorOff(fn) {
  const toggled = DeactivateEnhancedEditorIfPresent();
  try {
    return fn();
  } finally {
    ReactivateEnhancedEditorIfNeeded(toggled);
  }
}

/** Puts text at the top of the biography, or (position "replace") in place of it, as one undoable change. */
export async function setBioText(text, position = "top") {
  if (enhancedEditorOn()) {
    const editor = await readEnhancedEditor();
    if (editor) {
      const newText = position === "top" ? text + editor.text : text;
      // (the cursor stays with the text it was in; when everything is replaced, it stays where it was, or at the end)
      const shift = (offset) => (position === "top" ? offset + text.length : Math.min(offset, newText.length));
      if (newText !== editor.text && !(await writeEnhancedEditor(newText, shift(editor.from), shift(editor.to)))) {
        // (the editor went away: the box is what's left)
        $("#wpTextbox1").val(newText);
      }
      return;
    }
    withEditorOff(() => setBoxText(text, position));
    return;
  }
  setBoxText(text, position);
}

function setBoxText(text, position) {
  const box = $("#wpTextbox1");
  box.val(position === "top" ? text + box.val() : text);
}

/** The biography's text, from the enhanced editor when it's on (copied into the box too), or the box. */
export async function getBioText() {
  if (enhancedEditorOn()) {
    const editor = await readEnhancedEditor();
    if (editor) {
      $("#wpTextbox1").val(editor.text);
      return editor.text;
    }
    return withEditorOff(() => $("#wpTextbox1").val());
  }
  return $("#wpTextbox1").val();
}

/**
 * Where the Auto Bio comment (the one above the old bio) starts, or -1. The match can't run past the end of a comment:
 * it used to start at the first comment in the bio, so Delete Old Bio deleted everything after that (2026-12-11).
 */
export function findAutoBioCommentStart(text = "") {
  return text.search(/<!--(?:(?!-->)[\s\S])*?WikiTree Browser Extension Auto Bio/);
}
