/*
Auto Bio and its "Improve with AI" in the visual editor. Auto Bio works from the editor's text and gives back a new
biography (generateBioFrom). As on the page, it goes above the old one with Auto Bio's message between them, and the old
one stays until the member deletes it. The page's edit box and its place boxes stay as they are until "Done".
*/
import { listenForSlowAi } from "../../core/ai_slow_notice";
import { WikiTreeAPI } from "../../core/API/WikiTreeAPI";
import { loadAutoBioModule } from "../auto_bio/auto_bio_loader";
import { readMessage, splitAutoBio } from "./autoBioText";
import { askDialog, field, openDialog } from "./dialogs";
import { drawNotes, el, waiting } from "./nodeViews";

const PLACES = { mBirthLocation: "birth place", mDeathLocation: "death place", mMarriageLocation: "marriage place" };
const placeName = ({ id }) => PLACES[id] || "place";

let slowNote = null; // where to say that the AI is slow, while it's being waited for
listenForSlowAi({
  show: (text) => slowNote && (slowNote.textContent = text),
  hide: () => slowNote && (slowNote.textContent = ""),
});

/** Runs something slow behind a dialog. Gives back undefined if the member doesn't wait for it. */
export async function waitFor(root, { title, text }, run) {
  let isCancelled = false;
  const note = el("p", { class: "wbe-ve-note" });
  const { close, form } = openDialog(root, {
    title,
    content: el("div", { role: "status" }, el("p", {}, waiting(text)), note),
    onClose: () => (isCancelled = true),
  });
  form.querySelector(".wbe-ve-dialog-buttons button").textContent = "Cancel";
  slowNote = note;
  try {
    const result = await run();
    return isCancelled ? undefined : result;
  } catch (error) {
    if (!isCancelled) throw error;
    console.warn("[Visual editor] cancelled, then failed", error);
    return undefined;
  } finally {
    if (slowNote === note) slowNote = null;
    if (!isCancelled) close();
  }
}

export const tell = (root, title, text) => askDialog(root, { title, text });

/** Whether the extension has been reloaded or updated since the page was opened, which cuts the page off from it. */
export function isCutOff(root) {
  if (chrome.runtime?.id) return false;
  tell(root, "Refresh the page first", "The extension has been updated since this page was opened. Use Done to keep your changes, save the page, then try again.");
  return true;
}

/**
 * @param {object} editor what it needs of the popup: root, getText(), replaceText(text) → false if the text wouldn't be
 * kept exactly, drawChanges(before, after), drawSideBySide(before, after, titles), and onChange(message) for when the text has been replaced
 */
export function createAutoBio({ root, getText, replaceText, drawChanges, drawSideBySide, onChange }) {
  let run = null; // the last run here: {before, fields, page}
  let hasAi = false;
  let drawn = ""; // what the panel shows

  /** What's in the editor now: {newBio, message, oldBio}. The old biography may have been deleted. Null if there's nothing of Auto Bio's. */
  function current() {
    const text = getText();
    if (run && text === run.before) return null;
    return splitAutoBio(text) || (run ? { newBio: text, message: "", oldBio: null } : null);
  }

  async function getAutoBio() {
    const autoBio = await loadAutoBioModule();
    await autoBio.loadAutoBioOptions();
    hasAi = autoBio.hasAiKey();
    return autoBio;
  }

  async function write() {
    if (isCutOff(root)) return;
    const before = getText();
    if (splitAutoBio(before)) {
      tell(root, "The old biography is still here", "Auto Bio has already written a new biography above it. Use Delete Old Bio or Undo Auto Bio first, then run it again.");
      return;
    }
    let result;
    try {
      result = await waitFor(root, { title: "Auto Bio", text: "Writing the biography…" }, async () => (await getAutoBio()).generateBioFrom(before));
    } catch (error) {
      console.error("[Visual editor] Auto Bio failed", error);
      tell(
        root,
        "Auto Bio couldn't write the biography",
        WikiTreeAPI.isLikelyAppsServerAccessError?.(error)
          ? WikiTreeAPI.getAppsServerAccessErrorMessage("Auto Bio")
          : "Nothing has changed. If you've just created this profile, try again in a few minutes."
      );
      return;
    }
    if (!result || !root.isConnected) return;
    // Above the old one, as on the page
    if (!replaceText(result.text + before)) {
      tell(root, "Auto Bio couldn't be used here", "The new biography has something in it that the visual editor can't keep exactly. Nothing has changed. Use Auto Bio on the edit page instead.");
      return;
    }
    run = { before, fields: result.fields, page: result.page };
    onChange("The new biography is above the old one.");
  }

  /** The same instructions as the edit page's ⚙️ button has. They go with every request while the box is ticked. */
  function editInstructions() {
    const instructions = el("textarea", { rows: "4", placeholder: "e.g., Use “passed away” instead of “died”" });
    instructions.value = localStorage.getItem("autoBioCustomInstructions") || "";
    const use = el("input", { type: "checkbox", checked: !instructions.value || localStorage.getItem("autoBioUseCustomInstructions") === "true" });
    openDialog(root, {
      title: "Custom AI instructions",
      submit: "Keep",
      content: el(
        "div",
        {},
        field("What Improve with AI should also do", instructions),
        el("label", { class: "wbe-ve-check" }, use, " Use these instructions")
      ),
      onSubmit() {
        const text = instructions.value.trim();
        localStorage.setItem("autoBioCustomInstructions", text);
        const isUsed = Boolean(text) && use.checked;
        localStorage.setItem("autoBioUseCustomInstructions", String(isUsed));
        // The page's own box, if it's there already
        const pageText = document.getElementById("autoBioCustomInstructionsText");
        const pageUse = document.getElementById("autoBioUseCustomInstructions");
        if (pageText) pageText.value = text;
        if (pageUse) pageUse.checked = isUsed;
      },
    });
  }

  async function askAi() {
    if (isCutOff(root)) return;
    const { newBio, message, oldBio } = current();
    let result;
    try {
      result = await waitFor(root, { title: "Improve with AI", text: "Waiting for the AI…" }, async () =>
        (await getAutoBio()).improveBio(oldBio ?? run.before, newBio)
      );
    } catch (error) {
      console.error("[Visual editor] the AI request failed", error);
      result = { problem: error.message };
    }
    if (!result || !root.isConnected) return;
    if (!result.problem && !result.bio) result.problem = "The AI sent back an empty biography.";
    if (result.problem) {
      tell(root, "The AI couldn't improve it", `${result.problem} Your text hasn't changed.`);
      return;
    }
    const improved = result.bio.replace(/\r\n?/g, "\n") + (newBio.match(/\n*$/) || [""])[0];
    if (improved === newBio) {
      tell(root, "Improve with AI", "The AI had nothing to add.");
      return;
    }
    const { form } = openDialog(root, {
      title: "The AI's changes",
      wide: true,
      submit: "Use these changes",
      content: el(
        "div",
        { class: "wbe-ve-compare" },
        el("p", {}, "AI can make mistakes. Check every change against the sources."),
        drawSideBySide(newBio, improved, ["Without the AI's changes", "With the AI's changes"]),
        // (Instead of the two sides on a narrow screen)
        drawChanges(newBio, improved)
      ),
      onSubmit() {
        if (!replaceText(improved + message + (oldBio ?? ""))) return "The AI's text has something in it that the visual editor can't keep exactly, so it can't be used here.";
        onChange("The AI's changes are in. Undo takes them out again.");
        return undefined;
      },
    });
    form.classList.add("wbe-ve-dialog-compare");
    form.querySelector(".wbe-ve-dialog-buttons button").textContent = "Don't use them";
  }

  function deleteOld() {
    const { newBio } = current() || {};
    if (newBio === undefined) return;
    replaceText(newBio.trim());
    onChange("The old biography is deleted. Undo brings it back.");
  }

  function undo() {
    replaceText(run ? run.before : current().oldBio);
    onChange("The new biography is gone, and the old one is as it was.");
  }

  /** Redraws the side panel's part about it, if that has changed. */
  function drawPanel(panel) {
    const shown = current();
    const key = shown ? `${hasAi}|${shown.oldBio !== null}|${shown.message}` : "";
    if (key === drawn) return;
    drawn = key;
    const hadFocus = panel.contains(document.activeElement);
    if (!shown) panel.replaceChildren();
    else {
      const button = (label, onclick) => el("button", { type: "button", class: "wbe-ve-button", onclick }, label);
      panel.replaceChildren(
        el(
          "div",
          { class: "wbe-ve-auto-bio" },
          el("div", { class: "wbe-ve-title", role: "heading", "aria-level": "2" }, "Auto Bio"),
          el(
            "p",
            { class: "wbe-ve-checks-about" },
            shown.message
              ? "The new biography is above the old one. Check it, add anything it missed, then delete the old one."
              : "Check the new biography, and add anything it missed."
          ),
          drawNotes(readMessage(shown.message).notes),
          el(
            "div",
            { class: "wbe-ve-auto-bio-buttons" },
            hasAi
              ? el(
                  "div",
                  { class: "wbe-ve-auto-bio-ai" },
                  el(
                    "button",
                    {
                      type: "button",
                      class: "wbe-ve-button",
                      title: "Adds details from the old biography that the new one lacks. Both are sent to the AI provider in your Auto Bio options. You'll see the changes before they're used.",
                      onclick: askAi,
                    },
                    "Improve with AI"
                  ),
                  el(
                    "button",
                    { type: "button", class: "wbe-ve-button", title: "Custom AI instructions", "aria-label": "Custom AI instructions", onclick: editInstructions },
                    "⚙️"
                  )
                )
              : null,
            shown.message ? button("Delete Old Bio", deleteOld) : null,
            button("Undo Auto Bio", undo)
          ),
          hasAi ? null : el("p", { class: "wbe-ve-checks-about" }, "To have AI improve it, add an AI key in Auto Bio's options.")
        )
      );
    }
    if (hadFocus) (panel.querySelector("button") || root.querySelector(".wbe-ve-checks-button")).focus();
  }

  /** The place boxes that Auto Bio would correct, if they haven't been changed since. */
  const placeChanges = () => (run && current() ? run.fields : []).filter(({ id, from }) => document.getElementById(id)?.value === from);

  /** For the "Your changes" dialog: a tick box for each place. apply() changes the ones that are ticked. */
  function offerPlaces() {
    const offers = placeChanges().map((change) => ({ change, box: el("input", { type: "checkbox", checked: true }) }));
    return {
      ids: offers.map(({ change }) => change.id),
      content: offers.length
        ? el(
            "div",
            { class: "wbe-ve-places" },
            el("p", {}, "Auto Bio also changes:"),
            offers.map(({ change, box }) => el("label", {}, box, el("span", {}, `The ${placeName(change)}, from “${change.from}” to “${change.to}”`)))
          )
        : null,
      apply() {
        offers.filter(({ box }) => box.checked).forEach(({ change }) => {
          const input = document.getElementById(change.id);
          if (input) input.value = change.to;
        });
      },
    };
  }

  /** Once the text is in the edit box, the page's own Auto Bio buttons and reminder go with it. */
  async function handOver(text, original) {
    const parts = splitAutoBio(text);
    if (!parts && !splitAutoBio(original)) return;
    const page = run && parts ? { ...run.page, autoBio_cleanDraft: parts.newBio + parts.message, autoBio_commentBlock: parts.message } : {};
    const autoBio = await getAutoBio();
    await autoBio.showOnPage(page);
  }

  // Auto Bio was used on the page before the editor was opened
  if (splitAutoBio(getText())) {
    getAutoBio().then(
      () => root.isConnected && onChange(),
      (error) => console.error("[Visual editor] Auto Bio not loaded", error)
    );
  }

  return { write, deleteOld, drawPanel, offerPlaces, handOver, hasOld: () => Boolean(splitAutoBio(getText())) };
}
