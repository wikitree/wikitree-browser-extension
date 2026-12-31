/*
The edit page's own menus (Templates, Categories, Biography and the rest) in the visual editor. They're drawn from the
page's lists, so they have the same items, and an item is there only while its feature is on. What an item does is
different here: it works on the editor's text, not on the edit box.
*/
import { WikiTreeAPI } from "../../core/API/WikiTreeAPI";
import { dataTables } from "../../core/API/wtPlusData";
import editToolbarProfileOptions from "../../core/editToolbar/editToolbarProfileOptions";
import editToolbarSpaceOptions from "../../core/editToolbar/editToolbarSpaceOptions";
import { isProfileEdit } from "../../core/pageType";
import { loadGenie } from "../chat/load_genie";
import { closeWizardForVisualEditor, openWizardForVisualEditor } from "../wikitable_wizard/wikitable_wizard_loader";
import { isCutOff, tell, waitFor } from "./autoBio";
import { applyCorrection, applyCorrections, findCorrections } from "./corrections";
import { openDialog } from "./dialogs";
import { el } from "./nodeViews";

const PLACES = { mBirthLocation: "Birth place", mDeathLocation: "Death place" };

const loadAutoCategories = () =>
  import(
    /* webpackChunkName: "auto-categories" */
    "../auto_categories/auto_categories"
  );

const loadFamilyLists = () =>
  import(
    /* webpackChunkName: "family-lists" */
    "../family_lists/family_lists"
  );

/**
 * @param {object} editor what it needs of the popup: root, features (which are on), getText(), replaceText(text) → false
 * if the text wouldn't be kept exactly, insertText(text, {atStart}), say(message), and actions: what the editor already does for some of the items
 */
export function createTools({ root, features, getText, replaceText, insertText, say, actions }) {
  let places = []; // place boxes to correct at "Done": {id, from, to}

  const cantKeep = (name) => tell(root, `${name} couldn't be used here`, "The result has something in it that the visual editor can't keep exactly. Nothing has changed.");

  /** Runs a slow tool, and explains it when it fails. Undefined if there's no result to use. */
  async function runSlowly(name, text, run) {
    if (isCutOff(root)) return undefined;
    const before = getText();
    try {
      const result = await waitFor(root, { title: name, text }, () => run(before));
      return root.isConnected ? result : undefined;
    } catch (error) {
      console.error(`[Visual editor] ${name} failed`, error);
      if (!root.isConnected) return undefined;
      const isAccess = WikiTreeAPI.isLikelyAppsServerAccessError?.(error);
      tell(root, `${name} didn't work`, isAccess ? WikiTreeAPI.getAppsServerAccessErrorMessage(name) : "Nothing has changed. Please try again in a few minutes.");
      return undefined;
    }
  }

  async function addFamilyList(name, functionName) {
    const result = await runSlowly(name, "Reading the family's profiles…", async (text) => (await loadFamilyLists()).buildFamilyListText(functionName, text));
    if (!result) return;
    const text = (result.text || "").trim();
    if (result.error) tell(root, name, result.error);
    else if (result.otherMessage || !text) tell(root, name, result.otherMessage ? result.message : "There's nothing on the profile to add.");
    else {
      insertText(text, { atStart: functionName === "birthAndParents" });
      say(`${name} added.`);
    }
  }

  async function addAutoCategories(name) {
    if (!/== ?Biography ?==/i.test(getText())) {
      tell(root, name, "Add a “Biography” heading first. The categories go above it.");
      return;
    }
    const before = getText();
    const after = await runSlowly(name, "Looking for categories…", async (text) => (await loadAutoCategories()).addCategoriesTo(text));
    if (after === undefined) return;
    if (after === before) tell(root, name, "There's nothing to add.");
    else if (!replaceText(after)) cantKeep(name);
    else say("Auto Categories has added to the top of the biography.");
  }

  function correct(name) {
    const text = getText();
    const offers = [];
    if (isProfileEdit) {
      for (const id of Object.keys(PLACES)) {
        const value = document.getElementById(id)?.value || "";
        if (!value || places.some((place) => place.id === id && place.from === value)) continue;
        findCorrections(value, dataTables.locations).forEach((found) => offers.push({ ...found, id, value }));
      }
    }
    findCorrections(text, dataTables.cleanup).forEach((found) => offers.push(found));
    if (!offers.length) {
      tell(root, name, dataTables.cleanup ? "Nothing to change." : "WikiTree+'s list of corrections hasn't loaded. Please try again in a minute.");
      return;
    }
    for (const offer of offers) offer.box = el("input", { type: "checkbox", checked: true });
    openDialog(root, {
      title: name,
      submit: "Make these corrections",
      content: el(
        "div",
        { class: "wbe-ve-places" },
        offers.map(({ id, correction, done, box }) =>
          el(
            "label",
            {},
            box,
            el("span", {}, `${id ? `${PLACES[id]}: ` : ""}${correction.description}`, done.length ? el("small", {}, ` ${done.join(", ")}`) : null)
          )
        ),
        offers.some(({ id }) => id) ? el("p", { class: "wbe-ve-note" }, "Places are corrected when you use Done.") : null
      ),
      onSubmit() {
        const chosen = offers.filter(({ box }) => box.checked);
        const after = applyCorrections(text, chosen.filter(({ id }) => !id).map(({ correction }) => correction));
        if (after !== text && !replaceText(after)) return "The corrected text has something in it that the visual editor can't keep exactly. Nothing has changed.";
        for (const { id, value, correction } of chosen.filter((offer) => offer.id)) {
          let place = places.find((other) => other.id === id);
          if (!place) places.push((place = { id, from: value, to: value }));
          place.to = applyCorrection(place.to, correction).text;
        }
        if (chosen.length) say(chosen.length === 1 ? "One correction made." : `${chosen.length} corrections made.`);
        return undefined;
      },
    });
  }

  /** For a table from wizardTable(): {raw, save(wikitext)}. */
  async function openWizard({ raw, save }) {
    if (isCutOff(root)) return;
    try {
      await openWizardForVisualEditor({
        table: raw,
        onSave(wikitext) {
          if (!root.isConnected) return false;
          if (!save(wikitext)) {
            tell(root, "Wikitable Wizard", "The table was changed or closed here while the Wizard was open, so it can't be put back. Use “Generate and Copy Table” in the Wizard, then paste it in.");
            return false;
          }
          say(raw ? "Table changed." : "Table added.");
          return true;
        },
      });
    } catch (error) {
      console.error("[Visual editor] Wikitable Wizard not opened", error);
      tell(root, "Wikitable Wizard didn't open", "Please refresh the page and try again.");
    }
  }

  async function openGenie() {
    if (isCutOff(root)) return;
    try {
      (await loadGenie()).openChatPopup();
    } catch (error) {
      console.error("[Visual editor] Genie not opened", error);
      tell(root, "Genie didn't open", "Please refresh the page and try again.");
    }
  }

  /** What a menu item does here, or null for one that has no use here. */
  function actionOf({ title, featureid, params = {}, call }) {
    if (params.app || params.wiki) return () => call(params);
    if (params.functionName) return () => addFamilyList(title, params.functionName);
    const byFeature = {
      autoBio: actions.autoBio,
      autoCategories: () => addAutoCategories(title),
      wikitableWizard: actions.openWizard,
      findAndReplace: actions.find,
    };
    if (byFeature[featureid]) return byFeature[featureid];
    const byAction = {
      PasteSource: actions.addSource,
      EditTemplate: actions.editTemplate,
      AddTemplate: () => actions.addTemplate(params.data),
      FindStickerImage: actions.addStickerImage,
      AutoFormat: actions.formatTemplates,
      AddCIBCategory: () => actions.addCategory(params.data),
      AutoUpdate: () => correct(title),
    };
    return byAction[params.action] || null;
  }

  /* ----- The menus ----- */

  /** An item with others under it is drawn as a heading for them. */
  function readItems(items) {
    return items.flatMap((item) => {
      if (item.featureid && !features[item.featureid]) return [];
      if (item.items) {
        const inside = readItems(item.items);
        return inside.length ? [{ heading: item.title }, ...inside] : [];
      }
      const run = actionOf(item);
      return run ? [{ title: item.title, hint: item.hint, run }] : [];
    });
  }

  const lists = (isProfileEdit ? editToolbarProfileOptions : editToolbarSpaceOptions)
    .map(({ button, items }) => ({ name: button, items: readItems(items) }))
    .filter(({ items }) => items.length);

  let closeMenu = null;

  function drawMenu({ name, items }) {
    const button = el(
      "button",
      { type: "button", class: "wbe-ve-tool wbe-ve-menu-button", "aria-haspopup": "menu", "aria-expanded": "false" },
      name,
      el("span", { "aria-hidden": "true" }, " ▾")
    );

    function open(last = false) {
      closeMenu?.();
      const rows = items.map(({ heading, title, hint, run }) =>
        heading
          ? el("div", { class: "wbe-ve-menu-heading", role: "presentation" }, heading)
          : el(
              "button",
              {
                type: "button",
                role: "menuitem",
                tabindex: "-1",
                title: hint,
                onclick() {
                  shut(true);
                  run();
                },
              },
              title
            )
      );
      const menu = el("div", { class: "wbe-ve-menu", role: "menu", "aria-label": name }, rows);
      const choices = [...menu.querySelectorAll("button")];

      function shut(toText = false) {
        menu.remove();
        button.setAttribute("aria-expanded", "false");
        document.removeEventListener("mousedown", onOutside, true);
        window.removeEventListener("resize", onResize);
        closeMenu = null;
        if (toText) root.wbeFocus?.();
      }
      const onOutside = (event) => !menu.contains(event.target) && !button.contains(event.target) && shut();
      const onResize = () => shut();

      menu.addEventListener("mousedown", (event) => event.preventDefault());
      menu.addEventListener("keydown", (event) => {
        const at = choices.indexOf(document.activeElement);
        const to = { ArrowDown: at + 1, ArrowUp: at < 0 ? choices.length - 1 : at - 1, Home: 0, End: choices.length - 1 }[event.key];
        if (to !== undefined) choices[(to + choices.length) % choices.length].focus();
        else if (event.key === "Escape") {
          shut();
          button.focus();
        } else if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
          const buttons = drawn.map((other) => other.button);
          const next = (buttons.indexOf(button) + (event.key === "ArrowLeft" ? -1 : 1) + buttons.length) % buttons.length;
          buttons[next].focus();
          drawn[next].open();
        } else if (event.key === "Tab") {
          shut(true);
        } else if (event.key.length === 1 && event.key !== " " && !event.metaKey && !event.ctrlKey && !event.altKey) {
          // A letter goes to the next item that starts with it
          const order = [...choices.slice(at + 1), ...choices.slice(0, at + 1)];
          order.find((choice) => choice.textContent.toLowerCase().startsWith(event.key.toLowerCase()))?.focus();
        } else return;
        event.preventDefault();
        event.stopPropagation();
      });

      root.append(menu);
      const place = button.getBoundingClientRect();
      menu.style.left = `${Math.max(8, Math.min(place.left, window.innerWidth - menu.offsetWidth - 8))}px`;
      menu.style.top = `${place.bottom + 3}px`;
      menu.style.maxHeight = `${window.innerHeight - place.bottom - 14}px`;
      button.setAttribute("aria-expanded", "true");
      document.addEventListener("mousedown", onOutside, true);
      window.addEventListener("resize", onResize);
      closeMenu = shut;
      choices[last ? choices.length - 1 : 0].focus({ preventScroll: true });
    }

    button.addEventListener("mousedown", (event) => event.preventDefault());
    button.addEventListener("click", () => (button.getAttribute("aria-expanded") === "true" ? closeMenu(true) : open()));
    button.addEventListener("keydown", (event) => {
      if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
      event.preventDefault();
      open(event.key === "ArrowUp");
    });
    return { button, open };
  }

  const drawn = lists.map(drawMenu);

  /* ----- Clipboard, Notes and Genie ----- */

  function iconButton(name, file, attributes) {
    let url;
    try {
      url = chrome.runtime.getURL(`images/${file}`);
    } catch {
      return null; // the extension has been reloaded since the page was opened
    }
    return el("button", { type: "button", title: name, "aria-label": name, ...attributes }, el("img", { src: url, alt: "" }));
  }

  // Clipboard and Notes listens for clicks on these classes, wherever they are
  const icons = [
    features.clipboardAndNotes && iconButton("Clipboard", "clipboard2.svg", { class: "wbe-ve-button wbe-ve-icon aClipboardButton" }),
    features.clipboardAndNotes && iconButton("Notes", "notepad2.svg", { class: "wbe-ve-button wbe-ve-icon aNotesButton" }),
    features.chat && iconButton("Genie", "genie.svg", { class: "wbe-ve-button wbe-ve-icon", onclick: openGenie }),
  ].filter(Boolean);

  return {
    menus: drawn.map(({ button }) => button),
    icons,
    openWizard,

    /** Runs a menu item by its name, for Genie. False if there's no such item here. */
    run(title) {
      const item = lists.flatMap(({ items }) => items).find((other) => other.title?.toLowerCase() === title.toLowerCase());
      item?.run();
      return Boolean(item);
    },

    /** For the "Your changes" dialog: the place boxes to correct, but not one that Auto Bio (taken) changes. */
    offerPlaces(taken = []) {
      const offers = places
        .filter(({ id, from, to }) => from !== to && !taken.includes(id) && document.getElementById(id)?.value === from)
        .map((place) => ({ place, box: el("input", { type: "checkbox", checked: true }) }));
      return {
        content: offers.length
          ? el(
              "div",
              { class: "wbe-ve-places" },
              el("p", {}, "The automated corrections also change:"),
              offers.map(({ place, box }) => el("label", {}, box, el("span", {}, `The ${PLACES[place.id].toLowerCase()}, from “${place.from}” to “${place.to}”`)))
            )
          : null,
        apply() {
          offers.filter(({ box }) => box.checked).forEach(({ place }) => {
            const input = document.getElementById(place.id);
            input.value = place.to;
            input.dispatchEvent(new Event("change", { bubbles: true }));
          });
        },
      };
    },

    destroy() {
      closeMenu?.();
      closeWizardForVisualEditor();
    },
  };
}
