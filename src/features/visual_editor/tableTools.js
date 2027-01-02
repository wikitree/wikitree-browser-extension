/* The bar of table tools, which shows while the cursor is in a table: in the biography, and in a source's own editor. */
import { closeHistory } from "prosemirror-history";
import {
  addColumnAfter,
  addColumnBefore,
  addRowAfter,
  addRowBefore,
  deleteColumn,
  deleteRow,
  deleteTable,
  isInTable,
  mergeCells,
  selectedRect,
  splitCell,
  toggleHeaderRow,
} from "prosemirror-tables";
import { splitAttributes } from "../wikitable_wizard/wikiAttributes";
import { readFragment, writeWikitext } from "./converter";
import { textDialog } from "./dialogs";
import { insertBlocks } from "./editorSetup";
import { el } from "./nodeViews";
import { schema } from "./schema";

const { nodes } = schema;

/**
 * What the Wikitable Wizard needs of an editor: raw is the wikitext of the table with the cursor in it, or empty, and
 * save(wikitext) puts the finished table there, or in as a new one. It's false if the old table isn't there any more.
 */
export function wizardTable(view, origins) {
  const { state } = view;
  let node = null;
  if (isInTable(state)) node = selectedRect(state).table;
  else if (state.selection.node?.attrs.kind === "table") ({ node } = state.selection);
  const [, colons, raw] = (node ? writeWikitext(nodes.doc.create(null, [node]), origins) : "").match(/^(:*)([\s\S]*)$/);
  return {
    // (a table can have colons in front, which the Wizard doesn't know)
    raw,
    save(wikitext) {
      if (view.isDestroyed) return false;
      let content = readFragment(wikitext.trimStart().startsWith("{|") ? colons + wikitext.trimStart() : wikitext);
      // The Wizard writes every row as one line, but a table with each cell on its own line stays that way
      if (node?.type === nodes.table && content.firstChild?.type === nodes.table) {
        const { attrs, content: rows } = content.firstChild;
        content = content.replaceChild(0, nodes.table.create({ ...attrs, joined: node.attrs.joined }, rows));
      }
      if (!node) {
        insertBlocks(view, content.content);
        return true;
      }
      let at = null;
      // (it may have moved since)
      view.state.doc.descendants((other, pos) => {
        if (other === node) at = pos;
        return at === null;
      });
      if (at === null) return false;
      view.dispatch(closeHistory(view.state.tr.replaceWith(at, at + node.nodeSize, content)));
      return true;
    },
  };
}

function editCaption(root, view) {
  const { table, tableStart } = selectedRect(view.state);
  const { attributes, text } = splitAttributes(table.attrs.caption.replace(/^\s*\|\+/, ""));
  textDialog(root, {
    title: "Table caption",
    label: "Caption",
    help: "Shown above the table. Leave it empty for none.",
    value: text.trim(),
    submit: "Save caption",
    onDone(value) {
      if (value === text.trim()) return undefined;
      if (/\n|\|/.test(value)) return "A caption can't have a | in it.";
      const caption = value ? `|+ ${attributes?.trim() ? `${attributes.trim()} | ` : ""}${value}\n` : "";
      view.dispatch(view.state.tr.setNodeMarkup(tableStart - 1, null, { ...table.attrs, caption }));
      return undefined;
    },
  });
}

/** getView gives the editor it's for; openWizard is only there while Wikitable Wizard is on. update(state) follows the cursor. */
export function createTableBar(root, getView, openWizard) {
  const controls = [];
  function tool(label, title, run, enabled) {
    const button = el("button", { type: "button", class: "wbe-ve-tool", title, "aria-label": title, onclick: run }, label);
    button.addEventListener("mousedown", (event) => event.preventDefault());
    if (enabled) controls.push((state) => (button.disabled = !enabled(state)));
    return button;
  }
  const command = (run) => () => {
    const view = getView();
    run(view.state, view.dispatch, view);
    view.focus();
  };
  const group = (...items) => el("div", { class: "wbe-ve-group" }, items);
  const dom = el(
    "div",
    { class: "wbe-ve-toolbar wbe-ve-tablebar", role: "toolbar", "aria-label": "Table", hidden: true },
    group(el("span", { class: "wbe-ve-bar-label" }, "Table")),
    group(
      tool("+ Row above", "Add a row above", command(addRowBefore)),
      tool("+ Row below", "Add a row below", command(addRowAfter)),
      tool("Delete row", "Delete row", command(deleteRow))
    ),
    group(
      tool("+ Column left", "Add a column to the left", command(addColumnBefore)),
      tool("+ Column right", "Add a column to the right", command(addColumnAfter)),
      tool("Delete column", "Delete column", command(deleteColumn))
    ),
    group(
      tool("Heading row", "Make this row headings, or not", command(toggleHeaderRow)),
      tool("Merge", "Merge the selected cells", command(mergeCells), (state) => mergeCells(state)),
      tool("Split", "Split a merged cell", command(splitCell), (state) => splitCell(state))
    ),
    group(
      tool("Caption", "Table caption", () => editCaption(root, getView())),
      openWizard ? tool("Wizard", "Open this table in the Wikitable Wizard: colors, sorting, moving rows and columns, and more", () => openWizard()) : null,
      tool("Delete table", "Delete table", command(deleteTable))
    )
  );
  return {
    dom,
    update(state) {
      dom.hidden = !isInTable(state);
      controls.forEach((control) => control(state));
    },
  };
}
