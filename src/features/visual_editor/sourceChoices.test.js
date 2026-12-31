/** @jest-environment jsdom */
import { TextSelection } from "prosemirror-state";
import { changeSource, listedSources, moveToText, removeSource } from "./changes";
import { readWikitext, writeWikitext } from "./converter";
import { sourceDialog } from "./dialogs";
import { createEditor, undo } from "./editorSetup";
import { collectSources } from "./sources";

const ui = { onChange() {}, editItem() {}, editLink() {}, onSourceListed: jest.fn() };
let view;
let origins;
function open(text) {
  document.body.innerHTML = '<div id="wbeVisualEditor"><div id="place"></div></div>';
  const read = readWikitext(text);
  origins = read.origins;
  view = createEditor(document.getElementById("place"), read.doc, ui, { origins });
}
const text = () => writeWikitext(view.state.doc, origins);
const refs = () => {
  const found = [];
  view.state.doc.descendants((node, pos) => {
    if (node.attrs.kind === "ref") found.push(pos);
  });
  return found;
};
const remove = (from, to) => view.dispatch(view.state.tr.delete(from, to));
afterEach(() => view?.destroy());

describe("deleting a [n] whose source is used again", () => {
  const bio = 'One<ref name="a">Census</ref> two<ref name="a" /> three<ref name="a" />.';

  test("moves its text to the next place that uses it, and undo puts it back", () => {
    open(bio);
    const [at] = refs();
    remove(at, at + 1);
    expect(text()).toBe('One two<ref name="a">Census</ref> three<ref name="a" />.');
    undo(view.state, view.dispatch);
    expect(text()).toBe(bio);
  });

  test("does the same when it goes with the words around it, or by the button", () => {
    open(bio);
    remove(1, refs()[1] - 2);
    expect(text()).toContain('<ref name="a">Census</ref> three<ref name="a" />.');
    open(bio);
    view.dispatch(removeSource(view.state, refs()[0]));
    expect(text()).toBe('One two<ref name="a">Census</ref> three<ref name="a" />.');
  });

  test("leaves the others alone when it only used it again", () => {
    open(bio);
    remove(refs()[1], refs()[1] + 1);
    expect(text()).toBe('One<ref name="a">Census</ref> two three<ref name="a" />.');
  });

  test("undo doesn't fill in one that never had any text", () => {
    open('One<ref name="a" /> two.');
    const { schema } = view.state;
    view.dispatch(view.state.tr.insert(1, schema.nodes.wiki_inline.create({ kind: "ref", raw: '<ref name="a">Census</ref>' })));
    undo(view.state, view.dispatch);
    expect(text()).toBe('One<ref name="a" /> two.');
  });
});

describe("deleting the only [n] of a source", () => {
  const end = "\n\n== Sources ==\n<references />";
  const removeFirst = () => remove(refs()[0], refs()[0] + 1);
  const cite = (content) => `== Biography ==\nOne<ref>${content}</ref> two.`;
  const after = "== Biography ==\nOne two.";

  test("puts it under See also, which is added, and undo puts it back", () => {
    ui.onSourceListed.mockClear();
    open(cite("''Census'', [[Smith-1|Ann]]") + end);
    removeFirst();
    expect(text()).toBe(`${after}${end}\nSee also:\n* ''Census'', [[Smith-1|Ann]]`);
    expect(ui.onSourceListed).toHaveBeenCalledTimes(1);
    undo(view.state, view.dispatch);
    expect(text()).toBe(cite("''Census'', [[Smith-1|Ann]]") + end);
  });

  test("by the button too, and after those already there", () => {
    open(`${cite("Census")}${end}\nSee also:\n* A\n** B\n\n== Acknowledgements ==\n* Thanks`);
    view.dispatch(removeSource(view.state, refs()[0]));
    expect(text()).toBe(`${after}${end}\nSee also:\n* A\n** B\n* Census\n\n== Acknowledgements ==\n* Thanks`);
    open(`${cite("Census")}${end}\n* A`);
    removeFirst();
    expect(text()).toBe(`${after}${end}\n* A\n* Census`);
  });

  test("not twice, and with a Sources section if there's none", () => {
    open(`${cite("Census")}${end}\nSee also:\n* Census`);
    removeFirst();
    expect(text()).toBe(`${after}${end}\nSee also:\n* Census`);
    open(cite("Census"));
    removeFirst();
    expect(text()).toBe(`${after}${end}\nSee also:\n* Census`);
  });

  test("several at once, and one with more than one line", () => {
    open(`== Biography ==\nOne<ref>A</ref><ref>B\n* C\nD</ref> two.${end}`);
    remove(refs()[0], refs()[1] + 1);
    expect(text()).toBe(`${after}${end}\nSee also:\n* A\n* B<br>C D`);
  });

  test("keeps a table whole", () => {
    open(cite("Census\n{|\n| Ann\n| 12\n|}") + end);
    removeFirst();
    expect(text()).toBe(`${after}${end}\nSee also:\n* Census\n{|\n| Ann\n| 12\n|}`);
  });

  test("not when words go too, when it's cut, when it's changed, or in the old biography", () => {
    open(cite("Census") + end);
    remove(refs()[0] - 2, refs()[0] + 1);
    expect(text()).toBe(`== Biography ==\nO two.${end}`);
    open(cite("Census") + end);
    view.dispatch(view.state.tr.delete(refs()[0], refs()[0] + 1).setMeta("uiEvent", "cut"));
    expect(text()).toBe(after + end);
    open(cite("Census") + end);
    view.dispatch(changeSource(view.state, collectSources(view.state.doc).list[0], { content: "Will", name: "" }));
    expect(text()).toBe(cite("Will") + end);
    const message = "\n\n<!-- \n --- WikiTree Browser Extension Auto Bio --- \n-->\n";
    open(`== Biography ==\nNew.${end}${message}${cite("Census")}`);
    removeFirst();
    expect(text()).toBe(`== Biography ==\nNew.${end}${message}${after}`);
  });

  test("and it can go back into the text", () => {
    open(cite("Census") + end);
    const [at] = refs();
    removeFirst();
    view.dispatch(moveToText(view.state, listedSources(view.state.doc)[0], at));
    expect(text()).toBe(cite("Census") + end);
  });
});

describe("sources listed without a number", () => {
  const bio = "== Biography ==\nMarried.\n\n== Sources ==\n<references />\nSee also:\n* Marriage of ''John''\n* Census\n** Page 2\n\n== Acknowledgements ==\n* Thanks";

  test("finds them, with the lines under them", () => {
    expect(listedSources(readWikitext(bio).doc).map(({ content }) => content)).toEqual(["Marriage of ''John''", "Census<br>Page 2"]);
    expect(listedSources(readWikitext("== Sources ==\n* ''Add [[sources]] here.''\n* A<ref>b</ref>").doc)).toEqual([]);
  });

  test("moves one into the text, and See also goes with the last one", () => {
    open(bio);
    const end = () => 1 + "Biography".length + 1 + 1 + "Married.".length;
    view.dispatch(moveToText(view.state, listedSources(view.state.doc)[0], end()));
    expect(text()).toBe("== Biography ==\nMarried.<ref>Marriage of ''John''</ref>\n\n== Sources ==\n<references />\nSee also:\n* Census\n** Page 2\n\n== Acknowledgements ==\n* Thanks");
    view.dispatch(moveToText(view.state, listedSources(view.state.doc)[0], end()));
    expect(text()).toBe("== Biography ==\nMarried.<ref>Census<br>Page 2</ref><ref>Marriage of ''John''</ref>\n\n== Sources ==\n<references />\n\n== Acknowledgements ==\n* Thanks");
  });
});

describe("the source dialog", () => {
  const root = () => document.getElementById("wbeVisualEditor");
  const show = (bio) => {
    open(bio);
    const onDone = jest.fn();
    sourceDialog(root(), { sources: collectSources(view.state.doc).list, unnumbered: listedSources(view.state.doc), onDone });
    return onDone;
  };
  const pressed = () => root().querySelector(".wbe-ve-tab[aria-pressed=true]")?.textContent;

  test("opens on the sources that are here, and a double-click adds one", () => {
    const onDone = show("A<ref>Census</ref>\n\n== Sources ==\n<references />\nSee also:\n* Marriage");
    expect(pressed()).toBe("Use one that's already here");
    expect(root().querySelector(".wbe-ve-layer .wbe-ve-source").hidden).toBe(true);
    const labels = [...root().querySelectorAll(".wbe-ve-reuse label")];
    expect(labels.map((label) => label.textContent)).toEqual(["1. Census", "Marriage"]);
    labels[1].dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    expect(onDone).toHaveBeenCalledWith({ move: expect.objectContaining({ content: "Marriage" }) });
    expect(root().querySelector(".wbe-ve-layer")).toBeNull();
  });

  test("opens on a new one when there are none", () => {
    show("A");
    expect(pressed()).toBeUndefined();
    expect(root().querySelector(".wbe-ve-layer .wbe-ve-source").hidden).toBe(false);
  });
});

test("an empty line between two lines of a list is shown, and starts the numbers again", () => {
  open(":One\n::Two\n\n:'''Three'''\n# a\n# b\n\n# c");
  const items = [...view.dom.querySelectorAll(".wbe-ve-item")];
  expect(items.filter((item) => item.classList.contains("wbe-ve-item-apart")).map((item) => item.textContent)).toEqual(["Three", "c"]);
  expect(items.map((item) => item.dataset.number).filter(Boolean)).toEqual(["1.", "2.", "1."]);
  expect(text()).toBe(":One\n::Two\n\n:'''Three'''\n# a\n# b\n\n# c");
});
