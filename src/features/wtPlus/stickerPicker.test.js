import { pictureSearch } from "./stickerPicker";

// jsdom has no scrollIntoView
Element.prototype.scrollIntoView = function () {};

describe("pictureSearch (Find a picture in the Edit Template form)", () => {
  const setUp = (template, image) => {
    const picks = [];
    const found = pictureSearch({ template, image, onPick: (picked) => picks.push(picked) });
    if (found) document.body.replaceChildren(found.element);
    return { found, picks };
  };
  const rows = () => [...document.querySelectorAll("li.wtPicRow")];
  const name = (li) => li.querySelector(".wtPicName").textContent;
  const type = (found, text) => {
    found.search.value = text;
    found.search.dispatchEvent(new Event("input"));
  };
  const key = (found, k) =>
    found.search.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true }));

  test("only for templates with collected pictures, and only their pictures", () => {
    expect(setUp("Died Young").found).toBeNull();
    setUp("Religion");
    expect(rows().length).toBeGreaterThan(50);
    expect(rows().every((li) => li.wtSticker.template === "Religion")).toBe(true);
  });

  test("typing blacksmith, then Enter straight away, picks a blacksmith with its wording", () => {
    const { found, picks } = setUp("Occupation");
    type(found, "blacksmith"); // (Enter before the list has caught up: it catches up first)
    key(found, "Enter");
    expect(picks).toHaveLength(1);
    expect(picks[0].template).toBe("Occupation");
    expect(picks[0].params.image).toBeTruthy();
    expect(picks[0].params.text).toMatch(/blacksmith/i);
    expect(rows().every((li) => /blacksmith/i.test(name(li)))).toBe(true);
    expect(document.querySelector(".wtPicChosen")).toBe(rows()[0]);
  });

  test("↓ moves to the next picture, and a click picks one", () => {
    const { found, picks } = setUp("Occupation");
    type(found, "blacksmith");
    key(found, "Enter");
    key(found, "ArrowDown");
    key(found, "Enter");
    expect(picks[1].params.image).toBe(rows()[1].wtSticker.params.image);
    rows()[2].click();
    expect(picks[2].params.image).toBe(rows()[2].wtSticker.params.image);
  });

  test("the picture the form already has is ticked", () => {
    setUp("Occupation", "Bob_Burley_s_Public_Domain_Images-64.png");
    const ticked = document.querySelectorAll(".wtPicChosen");
    expect(ticked).toHaveLength(1);
    expect(name(ticked[0])).toBe("Blacksmith");
  });

  test("a word that finds nothing says so, and Enter picks nothing", () => {
    const { found, picks } = setUp("Occupation");
    type(found, "zzzzqx");
    key(found, "Enter");
    expect(picks).toHaveLength(0);
    expect(document.querySelector(".wtPicNone")).not.toBeNull();
  });
});
