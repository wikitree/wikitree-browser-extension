/*
Created By: Ian Beacall (Beacall-6)

"Find a Sticker Image" in the Templates menu: a searchable grid of the pictures people have collected for
stickers (stickerImages.json, made by scripts/build-sticker-images.mjs). Picking one hands it back to
wtPlus.js, which opens its usual Edit Template dialog with the picture and wording filled in.

Loaded only when it's opened (with its list), so it adds nothing to other pages.
*/

import "./stickerPicker.css";
import { mainDomain } from "../../core/pageType";
import { KINDS, findStickers, imageOf, imageUrl } from "./stickerSearch";
import { pickList } from "./pickList";
import data from "./stickerImages.json";

export const SUGGESTED = "Check the wording: it was suggested from the picture's name.";
const THUMB_WIDTH = 75;
// Staging lacks about a third of these pictures (it answers 403 for them), so show www's there (2026-12-12).
const pictureDomain = mainDomain === "staging.wikitree.com" ? "www.wikitree.com" : mainDomain;

const make = (tag, props = {}, ...children) => {
  const element = Object.assign(document.createElement(tag), props);
  element.append(...children);
  return element;
};

/** Every picture collected, for the visual editor's own list of them. */
export const allStickers = data.stickers;

export function picture(sticker) {
  const img = make("img", { alt: "", loading: "lazy", src: imageUrl(sticker, pictureDomain, THUMB_WIDTH) });
  // (no small version, perhaps because the picture is small already: try the picture itself)
  img.addEventListener(
    "error",
    () => {
      img.addEventListener("error", () => img.replaceWith(make("span", { textContent: "No picture" })), { once: true });
      img.src = imageUrl(sticker, pictureDomain);
    },
    { once: true }
  );
  return img;
}

function card(sticker) {
  const source = data.sources[sticker.page];
  const { text } = sticker.params;
  const needsWording = !text && ["Occupation", "Religion"].includes(sticker.template);
  const choose = make(
    "button",
    { type: "button", className: "wtStickerChoose", title: sticker.also ? "Also: " + sticker.also : "" },
    make("span", { className: "wtStickerPicture" }, picture(sticker)),
    make("span", { className: "wtStickerName", textContent: sticker.name }),
    make("span", {
      className: "wtStickerWording",
      textContent: text || (needsWording ? "Add your own wording" : sticker.template),
    })
  );
  choose.wtSticker = sticker;
  const link = (textContent, path, title, domain = mainDomain) =>
    make("a", {
      textContent,
      title,
      target: "_blank",
      rel: "noopener",
      href: "https://" + domain + "/wiki/" + path,
    });
  return make(
    "li",
    { className: "wtStickerCard" },
    choose,
    make(
      "span",
      { className: "wtStickerLinks" },
      link("Picture", "Image:" + imageOf(sticker), "Open the picture's page in a new tab", pictureDomain),
      " · ",
      link("Source", source.page, "Collected on " + source.title + " (opens in a new tab)")
    )
  );
}

/**
 * Opens the picker.
 * @returns {Promise<{template: string, params: Object<string, string>, note: string}|null>} The sticker
 * picked, or null when the picker is closed without picking one.
 */
export function pickSticker() {
  return new Promise((resolve) => {
    document.getElementById("wtStickerDlg")?.remove();
    const search = make("input", {
      type: "search",
      id: "wtStickerSearch",
      placeholder: "blacksmith, nurse, Methodist, medal…",
      autocomplete: "off",
    });
    const kind = make(
      "select",
      { id: "wtStickerKind" },
      ...KINDS.map(({ id, label }) => make("option", { value: id, textContent: label }))
    );
    kind.setAttribute("aria-label", "Kind of sticker");
    const count = make("span", { className: "wtStickerCount" });
    count.setAttribute("role", "status");
    const list = make("ul", { className: "wtStickerList" });
    const close = make("button", { type: "button", textContent: "Close" });
    const heading = make("h3", { id: "wtStickerHeading", textContent: "Find a sticker image" });
    const dialog = make(
      "dialog",
      { id: "wtStickerDlg" },
      heading,
      make(
        "div",
        { className: "wtStickerControls" },
        make("label", { htmlFor: "wtStickerSearch", textContent: "Search:" }),
        search,
        kind,
        count
      ),
      list,
      make("div", { className: "wtStickerButtons" }, close)
    );
    dialog.setAttribute("aria-labelledby", heading.id);

    const show = () => {
      const found = findStickers(data.stickers, search.value, kind.value);
      count.textContent = found.length === 1 ? "1 picture" : found.length + " pictures";
      list.replaceChildren(...found.map(card));
      if (!found.length) {
        list.append(
          make("li", { className: "wtStickerNone", textContent: "Nothing found. Try another word, or All." })
        );
      }
      list.scrollTop = 0;
    };

    let picked = null;
    list.addEventListener("click", (event) => {
      const sticker = event.target.closest(".wtStickerChoose")?.wtSticker;
      if (!sticker) return;
      picked = {
        template: sticker.template,
        params: sticker.params,
        note: sticker.note || (sticker.suggested ? SUGGESTED : ""),
      };
      dialog.close();
    });
    let waiting = 0;
    search.addEventListener("input", () => {
      clearTimeout(waiting);
      waiting = setTimeout(show, 120);
    });
    kind.addEventListener("change", show);
    close.addEventListener("click", () => dialog.close());
    // (Esc closes it too)
    dialog.addEventListener("close", () => {
      clearTimeout(waiting);
      dialog.remove();
      resolve(picked);
    });

    // In the body, not the edit form: Enter in the search box must not save the profile.
    document.body.append(dialog);
    show();
    dialog.showModal();
    search.focus();
  });
}

/**
 * "Find a picture" in the Edit Template form (2026-12-12): type "blacksmith", see the pictures collected for
 * this template that match, and pick one with a click or Enter (↑ and ↓ move, as in the template list).
 * @param {Object} options
 * @param {string} options.template - The template's name.
 * @param {string} [options.image] - The picture the form has now: its row gets a tick.
 * @param {(picked: {template: string, params: Object<string, string>, note: string}) => string|void} options.onPick
 * @returns {{element: HTMLElement, search: HTMLInputElement}|null} null when none were collected for it.
 */
export function pictureSearch({ template, image, onPick }) {
  const wanted = template.trim().toLowerCase();
  const own = data.stickers.filter((sticker) => sticker.template.toLowerCase() === wanted);
  if (!own.length) return null;

  const search = make("input", {
    type: "text",
    className: "wtPicSearchBox",
    placeholder: "Type what it shows: blacksmith, nurse, Methodist…",
    autocomplete: "off",
  });
  const count = make("span", { className: "wtPickStatus" });
  count.setAttribute("role", "status");
  const list = make("ul", { className: "wtPicList" });
  list.setAttribute("aria-label", "Pictures");
  const note = make("p", { className: "wtPicNote" });
  note.setAttribute("role", "status");
  // (section, not div: WBE Dark Mode paints every div)
  const element = make(
    "section",
    { className: "wtPicSearch" },
    make("label", { className: "wtPickFilter" }, make("span", { textContent: "Find a picture:" }), search, count),
    make("section", { className: "wtPicScroll" }, list),
    note
  );

  let chosen = image ? String(image).trim() : "";
  const row = (sticker) => {
    const { text } = sticker.params;
    const li = make(
      "li",
      { className: "wtPicRow" + (chosen && imageOf(sticker) === chosen ? " wtPicChosen" : ""), title: sticker.also ? "Also: " + sticker.also : "" },
      make("span", { className: "wtPicThumb" }, picture(sticker)),
      make(
        "span",
        { className: "wtPicWords" },
        make("span", { className: "wtPicName", textContent: sticker.name }),
        make("span", {
          className: "wtPicWording",
          textContent: text || (["Occupation", "Religion"].includes(sticker.template) ? "Add your own wording" : ""),
        })
      )
    );
    li.wtSticker = sticker;
    return li;
  };

  const picker = pickList({
    list,
    rowSelector: "li.wtPicRow",
    keyTargets: [search],
    home: search,
    root: element,
    onPick: (li) => {
      const sticker = li.wtSticker;
      chosen = imageOf(sticker);
      list.querySelectorAll(".wtPicChosen").forEach((other) => other.classList.remove("wtPicChosen"));
      li.classList.add("wtPicChosen");
      const message = sticker.note || (sticker.suggested ? SUGGESTED : "");
      // (onPick can answer with a note of its own, e.g. that your wording was kept)
      const answer = onPick({ template: sticker.template, params: sticker.params, note: message });
      note.textContent = [message, answer].filter(Boolean).join(" ");
    },
  });

  const show = () => {
    const found = findStickers(own, search.value, "all");
    count.textContent = found.length === 1 ? "1 picture" : found.length + " pictures";
    list.replaceChildren(...found.map(row));
    if (!found.length) list.append(make("li", { className: "wtPicNone", textContent: "Nothing found. Try another word." }));
    picker.refresh();
  };
  let waiting = 0;
  search.addEventListener("input", () => {
    clearTimeout(waiting);
    waiting = setTimeout(() => {
      waiting = 0;
      show();
    }, 120);
  });
  // (Enter straight after typing: the list catches up first, so it picks from what was typed. Capture, so
  // this runs before pickList's own Enter.)
  search.addEventListener(
    "keydown",
    (event) => {
      if (event.key !== "Enter" || !waiting) return;
      clearTimeout(waiting);
      waiting = 0;
      show();
    },
    true
  );
  show();
  return { element, search };
}

