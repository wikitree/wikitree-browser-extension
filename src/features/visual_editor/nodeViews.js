/* How sources, stickers, categories and other whole pieces of wikitext look in the visual editor. */
import { DOMSerializer } from "prosemirror-model";
import { dataTables, dataTableTemplateFindByName } from "../../core/API/wtPlusData";
import { mainDomain } from "../../core/pageType";
import { getInlineText } from "./plainText";
import { splitAttributes } from "../wikitable_wizard/wikiAttributes";
import { isAutoBioMessage, readMessage } from "./autoBioText";
import { closingOf, openedBy, readWikitext } from "./converter";
import { photoAddresses, readPhoto } from "./photo";
import { quoteTag, unquote } from "./quotes";
import { schema } from "./schema";
import { readTemplate } from "./templateText";

export function el(tag, attributes = {}, ...children) {
  const element = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) {
    if (value === undefined || value === null || value === false) continue;
    if (name.startsWith("on")) element.addEventListener(name.slice(2), value);
    else if (name === "class") element.className = value;
    else element.setAttribute(name, value === true ? "" : value);
  }
  element.append(...children.flat().filter((child) => child !== null && child !== undefined && child !== false));
  return element;
}

// Read once, at the start: Chrome refuses it when the extension has been reloaded since the page was opened
const TREE = (() => {
  try {
    return chrome.runtime.getURL("images/tree.gif");
  } catch {
    return "";
  }
})();

/** What to show while something loads: WikiTree's shaking tree, and what's being waited for. */
export const waiting = (text) =>
  el("span", { class: "wbe-ve-waiting" }, TREE ? el("img", { src: TREE, alt: "" }) : null, el("span", {}, text));

export const findTemplate = (name) => (dataTables.templates ? dataTableTemplateFindByName(name) : undefined);

export const shorten = (text, length) => (text.length > length ? `${text.slice(0, length - 3)}…` : text);

/** What a template is for: "Sticker", "Project Box" and so on. */
export function templateKind(name) {
  const type = findTemplate(name)?.type || "";
  if (/^profile box$/i.test(type)) return "Note box";
  return /sticker|box/i.test(type) ? type : "Template";
}

export function templateSummary(params) {
  return params
    .filter((param) => param.value)
    .map((param) => (param.positional ? "" : `${param.name}: `) + getInlineText(param.value))
    .join(" · ");
}

const decodeEntity = (raw) => {
  const text = new DOMParser().parseFromString(raw, "text/html").documentElement.textContent;
  return text === raw ? raw : text;
};

const KIND_LABELS = {
  comment: "Hidden note",
  image: "Image",
  table: "Table as wikitext",
  typed: "Text shown as typed",
  gallery: "Gallery",
  pre: "Text shown as typed",
  raw: "Wikitext",
  unclosed: "Wikitext that isn't closed yet",
};

/** What an item is called when it's selected with the keyboard: "Source 2", "Category: Ohio", "Sticker: Died Young". */
export function itemName(node, number) {
  const { kind, raw } = node.attrs;
  const photo = /^(?:image|template)$/.test(kind) && readPhoto(raw);
  if (kind === "ref") return `Source ${number}`;
  if (photo) return `Photo: ${photo.file || "none chosen"}`;
  if (kind === "category") return `Category: ${raw.replace(/^\[\[\s*category\s*:\s*|\]\]$/gi, "").split("|")[0].replace(/_/g, " ")}`;
  if (kind === "template") {
    const { name } = readTemplate(raw);
    return `${templateKind(name)}: ${name}`;
  }
  return KIND_LABELS[kind] || "Wikitext";
}

const specOf = (decorations, name) => decorations.map((decoration) => decoration.spec[name]).find((value) => value !== undefined);

/** The side of a photo that the text stops going beside here: "left", "right", "both", or "" when it goes on. */
export function clearedSide(raw) {
  if (/^\{\{\s*clear\s*\}\}$/i.test(raw)) return "both";
  const side = raw.match(/^<(?:br|div|p)\b[^>]*?\bclear\s*[=:]\s*["']?\s*(left|right|both|all)\b/i)?.[1].toLowerCase() || "";
  return side === "all" ? "both" : side;
}

function drawInline(dom, node, decorations) {
  const { kind, raw } = node.attrs;
  const cleared = clearedSide(raw);
  dom.className = `wbe-ve-inline wbe-ve-inline-${kind} ${cleared && "wbe-ve-clear"} ${specOf(decorations, "found") || ""}`.trim();
  dom.style.clear = cleared;
  dom.removeAttribute("title");
  const chip = (text, title) => {
    dom.classList.add("wbe-ve-chip");
    dom.replaceChildren(text);
    dom.title = title;
  };
  if (kind === "br") dom.replaceChildren(el("span", { class: "wbe-ve-return", title: "Line break" }, "↵"), el("br"));
  else if (kind === "ref") {
    const [number, ...rest] = (specOf(decorations, "source") || "?").split("\n");
    dom.replaceChildren(el("sup", {}, `[${number}]`));
    const text = getInlineText(rest.slice(0, -1).join(" "));
    dom.title = text ? `Source: ${text}` : "This source has no text";
  } else if (kind === "entity") {
    const text = decodeEntity(raw);
    dom.replaceChildren(text.trim() ? text : "\u00a0");
    dom.title = raw;
  } else if (kind === "template") {
    const { name, params } = readTemplate(raw);
    const summary = templateSummary(params);
    chip(summary ? `${name}: ${shorten(summary, 60)}` : name, "Template: click to edit");
  } else if (kind === "category") chip(raw.replace(/^\[\[\s*category\s*:\s*|\]\]$/gi, "").split("|")[0], "Category");
  else if (kind === "comment") chip("note", `Hidden note: ${raw.slice(4, -3).trim()}`);
  else if (kind === "image") chip(`Image: ${raw.slice(2, -2).split("|")[0].replace(/^\s*\w+\s*:/, "").trim()}`, "Image: click to edit");
  else if (kind === "nowiki") {
    dom.replaceChildren(raw.replace(/<\/?nowiki\s*\/?>/gi, "") || "\u200b");
    dom.title = "Shown just as it's typed";
  } else if (kind === "external") {
    const [address, ...label] = raw.replace(/^\[|\]$/g, "").split(/\s+/);
    chip(label.join(" ") || "[link]", address);
  } else if (kind === "unclosed") {
    dom.replaceChildren(raw);
    dom.title = raw.startsWith("'") ? "Type these again where the bold or italics should stop" : `Type ${closingOf(openedBy(raw)[0].tag)} where this should stop`;
  } else if (quoteTag(node)) {
    dom.classList.add("wbe-ve-quote-mark");
    dom.replaceChildren(quoteTag(node) === "open" ? "“" : "”");
    dom.title = quoteTag(node) === "open" ? "Start of a quotation" : "End of the quotation";
  } else {
    dom.classList.add("wbe-ve-code");
    dom.replaceChildren(shorten(raw, 60));
    dom.title = "Wikitext: click to edit";
  }
}

function drawPiece(node) {
  if (node.attrs.kind === "line") return el("hr");
  const dom = el("span");
  drawInline(dom, node, []);
  return dom;
}

const drawing = DOMSerializer.nodesFromSchema(schema);
const sourceSerializer = new DOMSerializer(
  {
    ...drawing,
    wiki_inline: drawPiece,
    wiki_block: (node) => el("div", {}, drawPiece(node)),
    table: (node) => {
      const body = el("tbody");
      const { text } = splitAttributes(node.attrs.caption.replace(/^\s*\|\+/, ""));
      const caption = text ? el("div", { class: "wbe-ve-caption" }, getInlineText(text)) : null;
      return { dom: el("div", { class: "wbe-ve-table" }, caption, el("table", {}, body)), contentDOM: body };
    },
  },
  DOMSerializer.marksFromSchema(schema)
);

/** A source as the profile shows it, tables and lists included. */
function drawSource(content) {
  const drawn = sourceSerializer.serializeFragment(readWikitext(content.trim()).doc.content);
  let number = 0;
  for (const block of drawn.children) {
    number = block.classList.contains("wbe-ve-item-number") ? number + 1 : 0;
    if (number) block.dataset.number = `${number}.`;
  }
  return drawn;
}

/** Auto Bio's notes, such as the places it changed. They need looking at, so they stand out. */
export const drawNotes = (notes) =>
  notes.length ? el("div", { class: "wbe-ve-auto-bio-notes" }, el("strong", {}, "Notes"), el("ul", {}, notes.map((note) => el("li", {}, note)))) : null;

/**
 * A picture from WikiTree: the small version, or the picture itself, or some words when neither can be shown.
 * The small version is 300 pixels wide, so isLarge tries the picture itself first.
 */
export function drawPicture(file, words = "The picture can't be shown here.", isLarge = false) {
  const addresses = photoAddresses(file, mainDomain);
  if (isLarge) addresses.reverse();
  const place = el("span", { class: "wbe-ve-photo-picture" });
  const next = () => {
    const src = addresses.shift();
    if (!src) place.replaceChildren(el("em", {}, words));
    else place.replaceChildren(el("img", { src, alt: "", draggable: "false", onerror: next }));
  };
  next();
  return place;
}

// The square that WikiTree fits each size in. A width in pixels has no limit to its height.
const PHOTO_BOXES = { s: 75, m: 300, l: 500 };
const PHOTO_SIZES = { s: "small", m: "medium", l: "large" };

function drawPhoto(dom, { file, side, size, caption }, remove) {
  const width = PHOTO_BOXES[size] || Number(size) || 300;
  dom.classList.add("wbe-ve-photo");
  dom.dataset.side = side || "none";
  dom.title = "Photo: click to edit";
  const picture = drawPicture(file, file ? "The picture can't be shown here." : "No picture chosen", width > 300);
  picture.style.setProperty("--wbe-ve-photo-width", `${width}px`);
  picture.style.setProperty("--wbe-ve-photo-height", PHOTO_BOXES[size] ? `${width}px` : "none");
  const about = [file, side && (side === "center" ? "in the center" : `on the ${side}`), PHOTO_SIZES[size] || (size && `${size} pixels wide`)];
  dom.replaceChildren(
    picture,
    caption ? el("span", { class: "wbe-ve-photo-caption" }, getInlineText(caption)) : "",
    el("span", { class: "wbe-ve-block-label" }, about.filter(Boolean).join(" · ")),
    remove
  );
}

/** The arrow keys go from one source in the list to the next, and Escape or Tab goes back to the text. */
function moveInSources(event) {
  const step = { ArrowUp: -1, ArrowDown: 1 }[event.key];
  if (!step && event.key !== "Escape" && event.key !== "Tab") return;
  event.preventDefault();
  event.stopPropagation();
  if (!step) {
    event.currentTarget.closest(".ProseMirror").wbeFocus();
    return;
  }
  const buttons = [...event.currentTarget.closest("ol").querySelectorAll(".wbe-ve-source > button")];
  buttons[buttons.indexOf(document.activeElement) + step]?.focus();
}

function drawBlock(dom, node, decorations, actions) {
  const { kind, raw } = node.attrs;
  dom.className = `wbe-ve-block wbe-ve-block-${kind}`;
  dom.style.clear = kind === "line" ? "both" : clearedSide(raw);
  const remove = el("button", { type: "button", class: "wbe-ve-remove", tabindex: "-1", title: "Remove", "aria-label": "Remove", onclick: actions.remove }, "×");
  const card = (label, title, detail) =>
    dom.replaceChildren(
      el("span", { class: "wbe-ve-block-label" }, label),
      el("span", { class: "wbe-ve-block-title" }, title),
      detail ? el("span", { class: "wbe-ve-block-detail" }, detail) : "",
      remove
    );
  const photo = /^(?:image|template)$/.test(kind) && readPhoto(raw);
  delete dom.dataset.side;
  if (photo) drawPhoto(dom, photo, remove);
  else if (kind === "category") {
    const name = raw.replace(/^\[\[\s*category\s*:\s*|\]\]$/gi, "").split("|")[0].replace(/_/g, " ");
    dom.title = "Category: click to change it";
    card("Category", name);
  } else if (kind === "template") {
    const { name, params } = readTemplate(raw);
    dom.title = "Click to edit";
    card(templateKind(name), name, templateSummary(params));
  } else if (kind === "references") {
    const { list, start } = JSON.parse(specOf(decorations, "list") || '{"list":[],"start":1}');
    const items = list.map(({ content, name, pos }, index) => {
      const canEdit = pos !== null;
      return el(
        "li",
        {},
        // Not a button: a button's number would sit beside its last line, and it can't hold a table. For the keyboard
        // there's a hidden one, which Enter on the list goes to (see openItem in editorSetup.js), then the arrow keys.
        el(
          "div",
          {
            class: `wbe-ve-source${canEdit ? " wbe-ve-source-editable" : ""}`,
            title: canEdit ? "Click to edit this source" : null,
            onclick: canEdit ? () => actions.openAt(pos) : null,
            onkeydown: canEdit ? moveInSources : null,
          },
          canEdit ? el("button", { type: "button", class: "wbe-ve-hidden", tabindex: "-1" }, `Edit source ${start + index}`) : null,
          content.trim() ? drawSource(content) : name ? `(no text for “${name}”)` : "(empty)"
        )
      );
    });
    // No × here: it looks as if it would delete every source, when it only takes away the list
    dom.replaceChildren(
      el("span", { class: "wbe-ve-block-label" }, "Sources listed here"),
      items.length ? el("ol", { start: String(start) }, items) : el("em", {}, "The sources you add will be listed here.")
    );
  } else if (quoteTag(node)) {
    const isOpen = quoteTag(node) === "open";
    dom.classList.add("wbe-ve-quote-edge");
    if (isOpen) {
      remove.title = "Make it ordinary text";
      remove.setAttribute("aria-label", "Make it ordinary text");
    }
    dom.replaceChildren(el("span", { class: "wbe-ve-block-label" }, isOpen ? "Quotation" : "End of quotation"), isOpen ? remove : "");
  } else if (kind === "line") dom.replaceChildren(el("hr"), remove);
  else if (isAutoBioMessage(node)) {
    const { steps, notes } = readMessage(raw);
    dom.classList.add("wbe-ve-auto-bio-message");
    dom.replaceChildren(
      el("div", { class: "wbe-ve-auto-bio-next" }, "Auto Bio: what to do next"),
      // (The message was written for the page, where the button is above the text)
      el("ol", {}, steps.map((step) => el("li", {}, actions.deleteOldBio ? step.replace("button (above)", "button") : step))),
      drawNotes(notes) || "",
      actions.deleteOldBio ? el("button", { type: "button", class: "wbe-ve-button", onclick: actions.deleteOldBio }, "Delete Old Bio") : "",
      el("div", { class: "wbe-ve-auto-bio-old" }, "The old biography ↓")
    );
  } else {
    const text = kind === "comment" ? raw.slice(4, -3).trim() : raw;
    dom.title = "Click to edit";
    dom.replaceChildren(
      el("span", { class: "wbe-ve-block-label" }, KIND_LABELS[kind] || "Wikitext"),
      el("pre", {}, text.length > 1500 ? `${text.slice(0, 1500)}…` : text),
      remove
    );
  }
}

export function nodeViews(ui) {
  return {
    wiki_inline(node, view, getPos, decorations) {
      const dom = el("span");
      drawInline(dom, node, decorations);
      return {
        dom,
        update(next, nextDecorations) {
          if (next.type !== node.type) return false;
          node = next;
          drawInline(dom, node, nextDecorations);
          return true;
        },
        ignoreMutation: () => true,
      };
    },
    wiki_block(node, view, getPos, decorations) {
      const dom = el("div");
      const actions = {
        deleteOldBio: ui.deleteOldBio,
        remove() {
          const { tr } = view.state;
          view.dispatch(quoteTag(node) ? unquote(tr, getPos()) : tr.delete(getPos(), getPos() + node.nodeSize));
          view.focus();
        },
        openAt(pos) {
          const source = view.state.doc.nodeAt(pos);
          if (source) ui.editItem(view, pos, source);
        },
      };
      let drawn = "";
      const draw = (next, nextDecorations) => {
        const key = `${next.attrs.kind}|${next.attrs.raw}|${specOf(nextDecorations, "list") || ""}`;
        node = next;
        if (key === drawn) return;
        drawn = key;
        drawBlock(dom, next, nextDecorations, actions);
      };
      draw(node, decorations);
      return {
        dom,
        update(next, nextDecorations) {
          if (next.type !== node.type) return false;
          draw(next, nextDecorations);
          return true;
        },
        stopEvent: (event) => Boolean(event.target.closest?.("button, .wbe-ve-source")),
        ignoreMutation: () => true,
      };
    },
    table(node) {
      const caption = el("div", { class: "wbe-ve-caption", contenteditable: "false" });
      const body = el("tbody");
      const dom = el("div", { class: "wbe-ve-table" }, caption, el("table", {}, body));
      const draw = (next) => {
        const { text } = splitAttributes(next.attrs.caption.replace(/^\s*\|\+/, ""));
        caption.textContent = getInlineText(text);
        caption.hidden = !text;
      };
      draw(node);
      return {
        dom,
        contentDOM: body,
        update(next) {
          if (next.type !== node.type) return false;
          node = next;
          draw(next);
          return true;
        },
        ignoreMutation: (mutation) => mutation.type !== "selection" && !body.contains(mutation.target),
      };
    },
  };
}
