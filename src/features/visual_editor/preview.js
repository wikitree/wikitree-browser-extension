/*
WikiTree's own preview of what's in the visual editor. WikiTree's Preview button (#previewButton) sends the edit box to
Preview::ajaxPreview and shows the page that comes back. This asks for the same thing with the editor's text, so the
edit box is left alone.
*/
import { openDialog } from "./dialogs";
import { el, waiting } from "./nodeViews";

const WAIT = 30000;

async function fetchPreview(text, signal) {
  const response = await fetch("/index.php?action=ajax", {
    method: "POST",
    credentials: "same-origin",
    body: new URLSearchParams([
      ["rs", "Preview::ajaxPreview"],
      ["rsargs[]", text],
    ]),
    signal,
  });
  // 202 is WikiTree's check for robots, which has no preview in it
  if (response.status !== 200) throw new Error(`WikiTree answered ${response.status}`);
  return response.text();
}

/** The preview's HTML, made fit to sit in the editor: nothing that runs, and no ids that the page already has. */
export function readPreview(html) {
  const { body } = new DOMParser().parseFromString(html, "text/html");
  body.querySelectorAll("script, base, meta, link").forEach((element) => element.remove());
  body.querySelectorAll("*").forEach((element) => {
    for (const { name, value } of [...element.attributes]) {
      if (/^on/i.test(name) || (/^(?:href|src|action)$/i.test(name) && /^\s*javascript:/i.test(value))) element.removeAttribute(name);
    }
    for (const name of ["id", "name"]) {
      const value = element.getAttribute(name);
      if (!value) continue;
      element.setAttribute("data-preview-id", value);
      element.removeAttribute(name);
    }
    if (element.matches("a[href]") && !element.getAttribute("href").startsWith("#")) {
      element.target = "_blank";
      element.rel = "noopener";
    }
  });
  const page = el("div", { class: "wbe-ve-preview-page" });
  page.append(...[...body.childNodes].map((node) => document.importNode(node, true)));
  // Links to a source and back go to their place in the preview, not in the page behind it
  page.addEventListener("click", (event) => {
    const href = event.target.closest?.("a[href^='#']")?.getAttribute("href");
    if (!href) return;
    event.preventDefault();
    let id = href.slice(1);
    try {
      id = decodeURIComponent(id);
    } catch {
      // Used as it is
    }
    [...page.querySelectorAll("[data-preview-id]")].find((element) => element.dataset.previewId === id)?.scrollIntoView({ block: "center" });
  });
  return page;
}

/** Shows how WikiTree will show the text. */
export async function showPreview(root, text) {
  const request = new AbortController();
  const timer = setTimeout(() => request.abort(), WAIT);
  const content = el("div", { class: "wbe-ve-preview", tabindex: "0", "data-focus": "", role: "region", "aria-label": "Preview" }, el("p", { role: "status" }, waiting("Loading the preview…")));
  const { form } = openDialog(root, { title: "Preview", content, onClose: () => request.abort() });
  form.classList.add("wbe-ve-dialog-preview");
  try {
    const page = readPreview(await fetchPreview(text, request.signal));
    const isEmpty = !page.textContent.trim() && !page.querySelector("img, hr, table");
    content.replaceChildren(isEmpty ? el("p", {}, "There's nothing to show yet.") : page);
  } catch (error) {
    if (!content.isConnected) return;
    console.error("[Visual editor] no preview", error);
    content.replaceChildren(el("p", { role: "alert" }, "WikiTree didn't send the preview. Your text is still in the editor. Close this and try again."));
  } finally {
    clearTimeout(timer);
  }
}
