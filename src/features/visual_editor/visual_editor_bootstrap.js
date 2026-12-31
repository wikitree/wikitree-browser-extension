/*
Adds the "Visual Editor" button to the edit page. The editor itself (chunk "visual-editor") is loaded when the
button is first used, so it costs other pages nothing.
*/
import { shouldInitializeFeature } from "../../core/options/options_storage";
import { openVisualEditor } from "./visual_editor_loader";

/** The shaking tree while the editor loads, if that isn't done at once. Returns what takes it away. */
function showOpening() {
  let notice;
  let treeUrl = "";
  try {
    treeUrl = chrome.runtime.getURL("images/tree.gif");
  } catch {
    // The extension has been reloaded since the page was opened: the notice does without the tree
  }
  const timer = setTimeout(() => {
    const isDark = document.body.classList.contains("darkMode");
    const tree = document.createElement("img");
    tree.src = treeUrl;
    tree.alt = "";
    tree.style.cssText = "width: 40px; height: 40px; margin: 0; border: 2px solid forestgreen; border-radius: 50%; object-fit: cover; box-sizing: border-box;";
    notice = document.createElement("div");
    notice.id = "wbeVisualEditorOpening";
    notice.setAttribute("role", "status");
    notice.append(...(treeUrl ? [tree] : []), "Opening the Visual Editor…");
    notice.style.cssText =
      "position: fixed; top: 50%; left: 50%; transform: translate(-50%, -50%); z-index: 100000; display: flex; align-items: center; gap: 10px; " +
      "padding: 14px 20px; border-radius: 8px; box-shadow: 0 4px 24px rgba(0, 0, 0, 0.35); font-size: 16px; ";
    // (Dark Mode's own rules are !important)
    notice.style.setProperty("color", isDark ? "#eee" : "#222", "important");
    notice.style.setProperty("background", isDark ? "#36393f" : "#fff", "important");
    document.body.append(notice);
  }, 250);
  return () => {
    clearTimeout(timer);
    notice?.remove();
  };
}

function addButton() {
  const toolbar = document.getElementById("toolbar");
  if (!toolbar || !document.getElementById("wpTextbox1") || document.getElementById("wbeVisualEditorButton")) return;
  const button = document.createElement("button");
  button.type = "button";
  button.id = "wbeVisualEditorButton";
  button.textContent = "Visual Editor";
  button.title = "Edit the text as it looks on the page, without wikitext";
  // Like the toolbar's own buttons beside it (see editor_expander.css). Its place is fixed as firmly as theirs, so that
  // no other style for buttons can nudge it out of line.
  button.style.cssText =
    "position: relative !important; top: 0 !important; bottom: auto !important; transform: none !important; " +
    "box-sizing: border-box !important; height: 28px !important; margin: 0 3px 0 1px !important; padding: 0 8px; " +
    "vertical-align: middle !important; cursor: pointer; " +
    "font: inherit; font-size: 14px; line-height: 1; letter-spacing: normal; text-transform: none; " +
    "color: #222; background: #eee; border: 1px solid grey; border-radius: 3px; box-shadow: none;";
  button.addEventListener("click", async () => {
    button.disabled = true;
    const hideOpening = showOpening();
    try {
      await openVisualEditor();
    } catch (error) {
      console.error("[Visual editor] could not open", error);
      hideOpening();
      window.alert("The visual editor couldn't be opened. Reload the page and try again. Nothing in the edit box was changed.");
    } finally {
      hideOpening();
      button.disabled = false;
    }
  });
  toolbar.prepend(button);
}

shouldInitializeFeature("visualEditor").then((enabled) => {
  if (enabled) addButton();
});
