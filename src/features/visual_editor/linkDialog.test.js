/** @jest-environment jsdom */
import { linkDialog } from "./dialogs";

const mockPerson = { Id: 5, Name: "Beacall-123", FirstName: "Ann", LastNameAtBirth: "Beacall" };
const mockResult = (id) => (id === mockPerson.Name ? { Id: 5 } : { Id: null, status: "Invalid profile" });
jest.mock("../../core/API/WikiTreeAPI", () => ({
  WikiTreeAPI: {
    getPeople: async (app, ids) => ["", Object.fromEntries(ids.map((id) => [id, mockResult(id)])), {}],
    lookupProfile: (id) => (id === mockPerson.Name ? mockPerson : null),
    searchPerson: async () => ["", []],
  },
}));

/** Fills in the link box and presses its button. */
function submit(target, words = "") {
  Element.prototype.scrollIntoView = () => {};
  const root = document.createElement("div");
  document.body.replaceChildren(root);
  const onDone = jest.fn();
  linkDialog(root, { link: { target: "Old-1", external: false }, text: words, onDone });
  root.querySelector("input").value = target;
  root.querySelector(".wbe-ve-button-main").click();
  return { changed: onDone.mock.calls[0]?.[0], problem: root.querySelector(".wbe-ve-problem")?.textContent };
}

test("a stray bracket isn't part of the link", () => {
  expect(submit("[Hooper-5345", "Grace").changed).toEqual({ target: "Hooper-5345", external: false, text: "Grace" });
});

test("a category's words don't have the colon", () => {
  expect(submit("Category:Ohio").changed).toEqual({ target: ":Category:Ohio", external: false, text: "Category:Ohio" });
});

test("a wrong ID keeps the box open and says why", () => {
  const { changed, problem } = submit("Hoo[per-5345", "Grace");
  expect(changed).toBeUndefined();
  expect(problem).toContain("can't have [");
});

test.each(["`Beacall-123", "Bea[call-123"])("%s brings up the profile that was meant", async (typed) => {
  submit("");
  const input = document.querySelector("input");
  input.value = typed;
  input.dispatchEvent(new Event("input"));
  await new Promise((done) => setTimeout(done, 600));
  expect(document.querySelector(".wbe-ve-results").textContent).toMatch(/Did you mean:.*Ann Beacall/);
  document.querySelector("[role=option]").click();
  expect(input.value).toBe("Beacall-123");
});

describe("picking the profile that was meant", () => {
  const WRONG = "`Beacall-123";
  const openWith = async (text) => {
    Element.prototype.scrollIntoView = () => {};
    const root = document.createElement("div");
    document.body.replaceChildren(root);
    const onDone = jest.fn();
    linkDialog(root, { link: { target: WRONG, external: false }, text, onDone });
    await new Promise((done) => setTimeout(done, 600));
    return { root, onDone, press: () => root.querySelector(".wbe-ve-button-main").click() };
  };
  const RIGHT = { target: "Beacall-123", external: false, text: "Ann Beacall" };

  test("with a click, which changes words that were only the wrong ID", async () => {
    const { root, onDone, press } = await openWith(WRONG);
    root.querySelector("[role=option]").click();
    press();
    expect(onDone).toHaveBeenCalledWith(RIGHT);
  });

  test("with the arrow keys and then the button", async () => {
    const { root, onDone, press } = await openWith(WRONG);
    root.querySelector("input").dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    press();
    expect(onDone).toHaveBeenCalledWith(RIGHT);
  });

  test("keeps words of its own", async () => {
    const { root, onDone, press } = await openWith("my aunt");
    root.querySelector("[role=option]").click();
    press();
    expect(onDone).toHaveBeenCalledWith({ ...RIGHT, text: "my aunt" });
  });

  test("without picking one, the wrong ID isn't used unless the button's pressed twice", async () => {
    const { root, onDone, press } = await openWith("my aunt");
    press();
    expect(onDone).not.toHaveBeenCalled();
    expect(root.querySelector(".wbe-ve-problem").textContent).toContain("There's no profile");
    press();
    expect(onDone).toHaveBeenCalledWith({ target: WRONG, external: false, text: "my aunt" });
  });
});
