/*
The kinds of block and text the visual editor knows. Each block has an id, which leads back to the wikitext it
came from (see converter.js). Anything the editor doesn't take apart is a wiki_block or wiki_inline, which holds
its wikitext as it was written.
*/
import { Schema } from "prosemirror-model";
import { getAttribute, getBackground, getTextStyles } from "../wikitable_wizard/wikiAttributes";

// A link to a profile: its words are a name, which a spell checker would underline
const PROFILE_ID = /^:?[^:/|]+-\d+$/;

const HTML_MARKS = {
  b: "b",
  strong: "b",
  i: "i",
  em: "i",
  u: "u",
  ins: "u",
  s: "s",
  strike: "s",
  del: "s",
  sup: "sup",
  sub: "sub",
  small: "small",
  big: "big",
  code: "code",
  tt: "code",
};

function cellStyle(node) {
  const styles = { ...getTextStyles(node.attrs.attributes) };
  const background = getBackground(node.attrs.attributes);
  if (background) styles["background-color"] = background;
  return Object.entries(styles)
    .map(([name, value]) => `${name}: ${String(value).replace(/[;"<>]/g, "")}`)
    .join("; ");
}

function cellToDOM(tag) {
  return (node) => {
    const attributes = {};
    if (node.attrs.colspan !== 1) attributes.colspan = node.attrs.colspan;
    if (node.attrs.rowspan !== 1) attributes.rowspan = node.attrs.rowspan;
    const style = cellStyle(node);
    if (style) attributes.style = style;
    return [tag, attributes, 0];
  };
}

function cellSpec(tag, role) {
  return {
    content: "cellblock+",
    attrs: {
      id: { default: null },
      colspan: { default: 1 },
      rowspan: { default: 1 },
      colwidth: { default: null },
      attributes: { default: "" },
      // A cell the row didn't have, added so that the table is even. It's written only once it has something in it.
      missing: { default: false },
    },
    tableRole: role,
    isolating: true,
    parseDOM: [
      {
        tag,
        getAttrs: (dom) => ({
          colspan: Number(dom.getAttribute("colspan")) || 1,
          rowspan: Number(dom.getAttribute("rowspan")) || 1,
        }),
      },
    ],
    toDOM: cellToDOM(tag),
  };
}

// Lists are flat here, as they are in wikitext: each line is a list_item with its marks (**, *#) as the marker
function listItemRule(dom) {
  let marker = "";
  for (let list = dom.parentElement; list; list = list.parentElement) {
    if (list.nodeName === "UL") marker = `*${marker}`;
    if (list.nodeName === "OL") marker = `#${marker}`;
  }
  return { marker: marker || "*" };
}

function linkFromHref(dom) {
  const href = dom.getAttribute("href") || "";
  const page = href.match(/^(?:https?:\/\/www\.wikitree\.com)?\/wiki\/([^?#]+)$/i);
  if (page) {
    let target = page[1];
    try {
      target = decodeURIComponent(target);
    } catch {
      // Left as it is
    }
    return { target: target.replace(/_/g, " "), external: false };
  }
  return /^https?:\/\//i.test(href) ? { target: href.replace(/\s/g, "%20"), external: true } : false;
}

export const schema = new Schema({
  nodes: {
    doc: { content: "block+" },
    paragraph: {
      group: "block cellblock",
      content: "inline*",
      attrs: { id: { default: null } },
      parseDOM: [{ tag: "p" }],
      toDOM: () => ["p", 0],
    },
    heading: {
      group: "block cellblock",
      content: "inline*",
      attrs: { id: { default: null }, level: { default: 2 }, before: { default: " " }, after: { default: " " } },
      defining: true,
      parseDOM: [1, 2, 3, 4, 5, 6].map((level) => ({ tag: `h${level}`, attrs: { level: Math.max(2, level) } })),
      toDOM: (node) => [`h${node.attrs.level}`, 0],
    },
    list_item: {
      group: "block cellblock",
      content: "inline*",
      attrs: { id: { default: null }, marker: { default: "*" }, space: { default: " " } },
      defining: true,
      parseDOM: [{ tag: "li", getAttrs: listItemRule }],
      toDOM: (node) => {
        const { marker } = node.attrs;
        const kind = { "*": "bullet", "#": "number", ":": "indent", ";": "term" }[marker.slice(-1)];
        return [
          "div",
          { class: `wbe-ve-item wbe-ve-item-${kind}`, style: `--wbe-ve-depth: ${marker.length}`, "data-marker": marker },
          ["div", { class: "wbe-ve-item-text" }, 0],
        ];
      },
    },
    table: {
      group: "block",
      content: "table_row+",
      attrs: {
        id: { default: null },
        open: { default: '{| class="wikitable"\n' },
        caption: { default: "" },
        close: { default: "|}" },
        // Whether its rows are written as lines (| a || b), rather than with each cell on a line of its own
        joined: { default: true },
      },
      tableRole: "table",
      isolating: true,
      parseDOM: [{ tag: "table" }],
      toDOM: () => ["table", ["tbody", 0]],
    },
    table_row: {
      content: "(table_cell | table_header)*",
      attrs: { id: { default: null }, line: { default: "|-\n" } },
      tableRole: "row",
      parseDOM: [{ tag: "tr" }],
      toDOM: (node) => {
        const background = getBackground(node.attrs.line.replace(/^(?:\|-+)/, ""));
        const align = getAttribute(node.attrs.line, "align");
        const style = [background && `background-color: ${background}`, /^\w+$/.test(align) && `text-align: ${align}`];
        return ["tr", style.some(Boolean) ? { style: style.filter(Boolean).join("; ") } : {}, 0];
      },
    },
    table_cell: cellSpec("td", "cell"),
    table_header: cellSpec("th", "header_cell"),
    // One whole thing on a line of its own: a sticker, a category, a comment, or wikitext that's left alone
    wiki_block: {
      group: "block cellblock",
      atom: true,
      selectable: true,
      draggable: true,
      attrs: { id: { default: null }, kind: { default: "raw" }, raw: { default: "" } },
      parseDOM: [{ tag: "div[data-wbe-ve-block]", getAttrs: readRaw }],
      toDOM: (node) => ["div", { "data-wbe-ve-block": node.attrs.kind, "data-raw": node.attrs.raw }],
    },
    text: { group: "inline" },
    // A line break in the wikitext that the profile shows as a space
    soft_break: {
      group: "inline",
      inline: true,
      selectable: false,
      leafText: () => " ",
      parseDOM: [{ tag: "span[data-wbe-ve-soft]" }],
      toDOM: () => ["span", { "data-wbe-ve-soft": "", class: "wbe-ve-soft" }, " "],
    },
    wiki_inline: {
      group: "inline",
      inline: true,
      atom: true,
      attrs: { kind: { default: "raw" }, raw: { default: "" } },
      leafText: (node) => (node.attrs.kind === "br" ? "\n" : ""),
      parseDOM: [
        { tag: "span[data-wbe-ve-inline]", getAttrs: readRaw },
        { tag: "br", attrs: { kind: "br", raw: "<br>" } },
      ],
      toDOM: (node) => ["span", { "data-wbe-ve-inline": node.attrs.kind, "data-raw": node.attrs.raw }],
    },
  },
  marks: {
    link: {
      attrs: {
        target: {},
        external: { default: false },
        // Written with its own text, even when that's the same as the target: [[Smith-1|Smith-1]]
        piped: { default: false },
        // Bold or italics written inside the link instead of around it
        inside: { default: "" },
        // The same for tags, one on each line
        insideTags: { default: "" },
      },
      inclusive: false,
      parseDOM: [{ tag: "a[href]", getAttrs: linkFromHref }],
      // No href: a click in the editor mustn't leave the page
      toDOM: (mark) => [
        "a",
        { class: mark.attrs.external ? "wbe-ve-link wbe-ve-link-external" : "wbe-ve-link", title: mark.attrs.target, ...(PROFILE_ID.test(mark.attrs.target) && { spellcheck: "false" }) },
        0,
      ],
    },
    html: {
      attrs: { tag: {}, open: {}, close: {} },
      excludes: "",
      parseDOM: ["u", "s", "sup", "sub"].map((tag) => ({ tag, attrs: { tag, open: `<${tag}>`, close: `</${tag}>` } })),
      toDOM: (mark) => [HTML_MARKS[mark.attrs.tag] || "span", { class: "wbe-ve-html" }, 0],
    },
    em: {
      parseDOM: [{ tag: "i" }, { tag: "em" }, { style: "font-style=italic" }],
      toDOM: () => ["em", 0],
    },
    strong: {
      parseDOM: [
        { tag: "b", getAttrs: (dom) => dom.style?.fontWeight !== "normal" && null },
        { tag: "strong" },
        { style: "font-weight", getAttrs: (value) => /^(?:bold(?:er)?|[6-9]00)$/.test(value) && null },
      ],
      toDOM: () => ["strong", 0],
    },
  },
});

function readRaw(dom) {
  return {
    kind: dom.getAttribute("data-wbe-ve-block") || dom.getAttribute("data-wbe-ve-inline"),
    raw: dom.getAttribute("data-raw") || "",
  };
}

/** Tags the editor shows as formatting. Others stay as they are, as small labels. */
export const FORMATTING_TAGS = new Set([...Object.keys(HTML_MARKS), "span", "font"]);
