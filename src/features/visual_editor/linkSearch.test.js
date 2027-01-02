/** @jest-environment jsdom */
import { linkDialog } from "./dialogs";
import { knownProfiles } from "./profileLookup";

const mockPeople = {
  "Brown-77": {
    Id: 77,
    Name: "Brown-77",
    FirstName: "Ann",
    LastNameAtBirth: "Brown",
    LastNameCurrent: "McLean",
    BirthDate: "1855-01-01",
    DeathDate: "1930-00-00",
  },
  "Brown-9": {
    Id: 9,
    Name: "Brown-9",
    FirstName: "Andrew",
    LastNameAtBirth: "Brown",
    BirthDate: "1860-00-00",
    DeathDate: "1899-00-00",
  },
};
const mockSearch = jest.fn();
const mockGet = jest.fn();
jest.mock("../../core/API/WikiTreeAPI", () => ({
  WikiTreeAPI: {
    getPeople: async (app, ids) => {
      mockGet(ids);
      return [
        "",
        Object.fromEntries(
          ids.map((id) => [id, mockPeople[id] ? { Id: mockPeople[id].Id } : { Id: null, status: "Invalid profile" }])
        ),
        {},
      ];
    },
    lookupProfile: (id) => mockPeople[id],
    searchPerson: (...args) => mockSearch(...args),
  },
}));

const wait = (time) => new Promise((done) => setTimeout(done, time));
let root;
const open = (options = {}) => {
  document.body.innerHTML = `<input id="mBirthDate" value="1851"><input id="mBirthLocation" value="Nashville, Tennessee, United States">
    <div id="Spouses"><div class="tree--person" style="background-color:#fee"><a href="/wiki/Brown-77">Ann (Brown) McLean</a></div></div>`;
  root = document.createElement("div");
  document.body.append(root);
  const onDone = jest.fn();
  linkDialog(root, { text: "", ownId: "McLean-1", onDone, ...options });
  return onDone;
};
const type = (text) => {
  const input = root.querySelector("input");
  input.value = text;
  input.dispatchEvent(new Event("input"));
};
const press = (label) =>
  [...root.querySelectorAll("button")].find((each) => each.textContent.startsWith(label)).click();
const results = () => root.querySelector(".wbe-ve-results").textContent;
const field = (label) =>
  document.getElementById([...root.querySelectorAll("label")].find((each) => each.textContent === label).htmlFor);

beforeEach(() => {
  Element.prototype.scrollIntoView = () => {};
  knownProfiles.clear();
  localStorage.clear();
  mockGet.mockClear();
  mockSearch.mockReset();
  mockSearch.mockResolvedValue([0, [mockPeople["Brown-9"]], 1]);
});

test("the family is offered before anything's typed, without a search", async () => {
  open();
  expect(results()).toContain("Ann (Brown) McLean");
  await wait(700);
  expect(results()).toContain("(1855–1930)");
  expect(results()).toContain("Wife · Brown-77");
  expect(mockSearch).not.toHaveBeenCalled();
});

test("one name isn't searched for until it's asked for, and a whole name is, near the time and place", async () => {
  open();
  type("Andrew");
  await wait(800);
  expect(mockSearch).not.toHaveBeenCalled();
  type("Andrew Brown");
  await wait(800);
  expect(mockSearch.mock.calls[0][1]).toMatchObject({
    FirstName: "Andrew",
    LastName: "Brown",
    BirthLocation: "Tennessee",
  });
  expect(results()).toContain("Andrew Brown (1860–1899)");
});

test("someone in the family isn't searched for, but there's a button to", async () => {
  open();
  type("Ann Brown");
  await wait(800);
  expect(mockSearch).not.toHaveBeenCalled();
  press("Search WikiTree for Ann Brown");
  await wait(50);
  expect(mockSearch).toHaveBeenCalled();
});

test("an ID is looked up once its number has stopped growing", async () => {
  open();
  await wait(10);
  mockGet.mockClear();
  for (const typed of ["Brown-", "Brown-1", "Brown-12", "Brown-1", "Brown-", "Brown-9"]) {
    type(typed);
    await wait(100);
  }
  await wait(1000);
  expect(mockGet.mock.calls).toEqual([[["Brown-9"]]]);
  expect(results()).toContain("Andrew Brown");
});

test("the dates can be added and taken away again, and the choice is remembered", async () => {
  const onDone = open();
  await wait(10);
  root.querySelector("[role=option]").click();
  const words = field("Words to show");
  expect(words.value).toBe("Ann (Brown) McLean");
  const tick = root.querySelector("input[type=checkbox]");
  tick.click();
  expect(words.value).toBe("Ann (Brown) McLean (1855–1930)");
  tick.click();
  expect(words.value).toBe("Ann (Brown) McLean");
  tick.click();
  press("Add link");
  expect(onDone).toHaveBeenCalledWith({ target: "Brown-77", external: false, text: "Ann (Brown) McLean (1855–1930)" });

  open({ text: "his wife" });
  await wait(10);
  root.querySelector("[role=option]").click();
  expect(field("Words to show").value).toBe("his wife (1855–1930)");
});

test("someone picked before their dates have come still gets the box", async () => {
  open();
  root.querySelector("[role=option]").click();
  expect(root.querySelector("input[type=checkbox]").closest("label").hidden).toBe(true);
  await wait(20);
  expect(root.querySelector("input[type=checkbox]").closest("label").hidden).toBe(false);
});

test("selected words are searched for", async () => {
  open({ text: "Andrew Brown" });
  await wait(800);
  expect(results()).toContain("Andrew Brown (1860–1899)");
  expect(root.querySelector("input").value).toBe("");
});

test("the settings show what's used, and changing them is what's searched", async () => {
  open();
  expect(field("Born from").value).toBe("1811");
  expect(field("Born up to").value).toBe("1891");
  expect(field("Birth place").value).toBe("Tennessee");
  type("Andrew Brown");
  press("Any time, anywhere");
  await wait(900);
  expect(mockSearch).toHaveBeenCalledTimes(1);
  expect(mockSearch.mock.calls[0][1].BirthDate).toBeUndefined();
  expect(mockSearch.mock.calls[0][1].BirthLocation).toBe("");
  press("Use this profile's");
  expect(field("Born from").value).toBe("1811");
});

test("Show more people goes on to the next ones", async () => {
  mockSearch.mockImplementation(async (app, params, fields, { start }) => [
    0,
    Array.from({ length: 20 }, (_, index) => ({
      Name: `Brown-${1000 + start + index}`,
      FirstName: "Andrew",
      LastNameAtBirth: "Brown",
    })),
    40,
  ]);
  open({ before: "his son " });
  type("Andrew Brown");
  await wait(800);
  const count = () => root.querySelectorAll("[role=option]").length;
  expect(count()).toBe(8);
  press("Show more people");
  expect(count()).toBe(16);
  press("Show more people");
  expect(count()).toBe(20);
  press("Show more people");
  await wait(20);
  expect(count()).toBeGreaterThan(20);
});
