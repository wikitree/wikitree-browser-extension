import { pickList } from "./pickList";

// jsdom has no scrollIntoView
Element.prototype.scrollIntoView = function () {};

function setUp(names) {
  document.body.innerHTML =
    '<section class="wtPick"><h3>Pick</h3><input id="flt"><div style="overflow-y:auto"><table id="tb"></table></div></section>';
  const list = document.getElementById("tb");
  const filter = document.getElementById("flt");
  const picked = [];
  const picker = pickList({
    list,
    rowSelector: "tr.trSelect",
    keyTargets: [filter],
    home: filter,
    onPick: (row) => picked.push(row.dataset.name),
  });
  const fill = (items) => {
    list.innerHTML = items
      .map((name) => `<tr class="trSelect" data-name="${name}"><td><a href="#">icon</a></td><td>${name}</td></tr>`)
      .join("");
    picker.refresh();
  };
  fill(names);
  const key = (k) => filter.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true }));
  const active = () => list.querySelector(".wtPickActive")?.dataset.name;
  return { list, filter, picker, picked, fill, key, active };
}

describe("pickList", () => {
  test("highlights the first row, so the arrows work straight away", () => {
    const { active, list } = setUp(["Occupation", "Religion", "Medal"]);
    expect(active()).toBe("Occupation");
    expect(list.getAttribute("role")).toBe("listbox");
    expect(list.querySelector(".wtPickActive").getAttribute("aria-selected")).toBe("true");
  });

  test("↓ and ↑ move the highlight and stop at the ends", () => {
    const { active, key } = setUp(["Occupation", "Religion", "Medal"]);
    key("ArrowUp");
    expect(active()).toBe("Occupation");
    key("ArrowDown");
    key("ArrowDown");
    key("ArrowDown");
    expect(active()).toBe("Medal");
    key("ArrowUp");
    expect(active()).toBe("Religion");
  });

  test("Enter picks the highlighted row, and its default is stopped", () => {
    const { picked, key } = setUp(["Occupation", "Religion"]);
    key("ArrowDown");
    const notCancelled = key("Enter");
    expect(picked).toEqual(["Religion"]);
    expect(notCancelled).toBe(false);
  });

  test("new rows put the highlight back on the first", () => {
    const { active, key, fill } = setUp(["Occupation", "Religion"]);
    key("ArrowDown");
    fill(["Medal", "Descendant"]);
    expect(active()).toBe("Medal");
  });

  test("a click on a row picks it; a click on its page link doesn't", () => {
    const { list, picked } = setUp(["Occupation", "Religion"]);
    list.querySelectorAll("tr")[1].querySelector("a").click();
    expect(picked).toEqual([]);
    list.querySelectorAll("tr")[1].cells[1].click();
    expect(picked).toEqual(["Religion"]);
  });

  test("the mouse moves the highlight", () => {
    const { list, active } = setUp(["Occupation", "Religion"]);
    list.querySelectorAll("tr")[1].cells[1].dispatchEvent(new MouseEvent("mousemove", { bubbles: true }));
    expect(active()).toBe("Religion");
  });

  test("while new rows are on their way, Enter and clicks pick nothing", () => {
    const { picker, picked, key, list } = setUp(["Occupation"]);
    picker.setReady(false);
    key("Enter");
    list.querySelector("tr").cells[1].click();
    expect(picked).toEqual([]);
    picker.setReady(true);
    key("Enter");
    expect(picked).toEqual(["Occupation"]);
  });

  test("an empty list: the keys do nothing", () => {
    const { picked, key, active } = setUp([]);
    key("ArrowDown");
    key("Enter");
    expect(active()).toBeUndefined();
    expect(picked).toEqual([]);
  });

  test("a click on a row or a gap leaves the cursor in the filter box; one on a link or box doesn't", () => {
    const { list, filter } = setUp(["Occupation"]);
    filter.focus();
    const down = (el) => el.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 0 }));
    expect(down(list.querySelector("td:nth-child(2)"))).toBe(false); // (default stopped: focus stays)
    expect(down(document.querySelector("h3"))).toBe(false);
    expect(document.activeElement).toBe(filter);
    expect(down(list.querySelector("a"))).toBe(true);
    expect(down(filter)).toBe(true);
    expect(down(list.parentElement)).toBe(true); // (the scroll bar)
  });
});
