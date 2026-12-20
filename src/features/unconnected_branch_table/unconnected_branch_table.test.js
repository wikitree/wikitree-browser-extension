/**
 * @jest-environment jsdom
 */
// The Unconnected Branch Table button is only for profiles more than a day old. It is on by default, so it should
// only ask the API when the page can't show that the profile is old enough.

const DAY = 24 * 60 * 60 * 1000;
// The feature reads the real clock (new Date()), so the tests work from it too.
const NOW = Date.now();

let api;

const dateOnly = (ms) => new Date(ms).toISOString().slice(0, 10);
// The API's Created format: YYYYMMDDhhmmss, UTC.
const createdStamp = (ms) => new Date(ms).toISOString().replace(/\D/g, "").slice(0, 14);

async function visitUnconnectedProfile(modified) {
  document.head.innerHTML = modified ? `<meta itemprop="dateModified" content="${modified}">` : "";
  document.body.innerHTML = `<div class="profile--actions float-end"></div>`;
  jest.resetModules();
  jest.doMock("../../core/options/options_storage", () => ({
    shouldInitializeFeature: async () => true,
    checkIfFeatureEnabled: async () => false,
  }));
  jest.doMock("../../core/pageType", () => ({ mainDomain: "www.wikitree.com", isUnconnectedNotables: false }));
  jest.doMock("../../core/API/WikiTreeAPI", () => ({ WikiTreeAPI: api }));
  jest.doMock("../familyGroup/familyGroup", () => ({ showFamilySheet: jest.fn() }));
  jest.doMock("../auto_bio/auto_bio_person", () => ({ assignPersonNames: jest.fn() }));
  jest.doMock("../table_filters/table_filters", () => ({
    addFiltersToWikitables: jest.fn(),
    repositionFilterRow: jest.fn(),
  }));
  jest.doMock("../../core/common", () => ({ profilePerson: { Id: 123, Name: "Smith-1" }, isOK: () => true }));
  jest.doMock("jquery-ui/ui/widgets/draggable", () => ({}));
  jest.doMock("./unconnected_branch_table.css", () => ({}));
  const module = require("./unconnected_branch_table");
  await new Promise((resolve) => setTimeout(resolve, 0));
  await new Promise((resolve) => setTimeout(resolve, 0));
  return module;
}

const button = () => document.getElementById("unconnectedBranchButton");

beforeEach(() => {
  global.chrome = { runtime: { getURL: (path) => `chrome-extension://test/${path}` } };
  api = { getPeople: jest.fn(async () => [null, null, { 123: { Id: 123, Created: createdStamp(NOW - 30 * DAY) } }]) };
});

afterEach(() => {
  delete global.chrome;
  jest.restoreAllMocks();
});

test("a profile last edited days ago gets the button without asking the API", async () => {
  await visitUnconnectedProfile("2022-02-04");
  expect(api.getPeople).not.toHaveBeenCalled();
  expect(button()).not.toBeNull();
});

test.each([
  ["today", 0],
  ["yesterday", 1],
  ["two days ago", 2],
])("a profile edited %s is checked with the API", async (_, daysAgo) => {
  await visitUnconnectedProfile(dateOnly(NOW - daysAgo * DAY));
  expect(api.getPeople).toHaveBeenCalledTimes(1);
  expect(button()).not.toBeNull();
});

test("a profile created in the last day gets no button", async () => {
  api.getPeople.mockResolvedValue([null, null, { 123: { Id: 123, Created: createdStamp(NOW - 2 * 60 * 60 * 1000) } }]);
  await visitUnconnectedProfile(dateOnly(NOW));
  expect(button()).toBeNull();
});

test("a page with no modified date is checked with the API", async () => {
  await visitUnconnectedProfile("");
  expect(api.getPeople).toHaveBeenCalledTimes(1);
  expect(button()).not.toBeNull();
});

test("isModifiedDaysAgo allows for the page's date having no time or time zone", async () => {
  const { isModifiedDaysAgo } = await visitUnconnectedProfile(dateOnly(NOW - 3 * DAY));
  expect(isModifiedDaysAgo()).toBe(true);
  document.head.innerHTML = `<meta itemprop="dateModified" content="${dateOnly(NOW - 2 * DAY)}">`;
  expect(isModifiedDaysAgo()).toBe(false);
});
