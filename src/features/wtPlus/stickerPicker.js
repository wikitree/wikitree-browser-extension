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
import data from "./stickerImages.json";

const SUGGESTED = "Check the wording: it was suggested from the picture's name.";
const THUMB_WIDTH = 75;

const make = (tag, props = {}, ...children) => {
  const element = Object.assign(document.createElement(tag), props);
  element.append(...children);
  return element;
};

function picture(sticker) {
  const img = make("img", { alt: "", loading: "lazy", src: imageUrl(sticker, mainDomain, THUMB_WIDTH) });
  // (no small version, perhaps because the picture is small already: try the picture itself)
  img.addEventListener(
    "error",
    () => {
      img.addEventListener("error", () => img.replaceWith(make("span", { textContent: "No picture" })), { once: true });
      img.src = imageUrl(sticker, mainDomain);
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
  const link = (textContent, path, title) =>
    make("a", {
      textContent,
      title,
      target: "_blank",
      rel: "noopener",
      href: "https://" + mainDomain + "/wiki/" + path,
    });
  return make(
    "li",
    { className: "wtStickerCard" },
    choose,
    make(
      "span",
      { className: "wtStickerLinks" },
      link("Picture", "Image:" + imageOf(sticker), "Open the picture's page in a new tab"),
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
