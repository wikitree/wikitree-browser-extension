/** @jest-environment jsdom */
/* A whole run of Auto Bio, from the edit page's boxes to the new biography. Only the servers and options are stand-ins. */
jest.mock("../../core/options/options_storage", () => ({
  shouldInitializeFeature: async () => false,
  getFeatureOptions: async () => ({ inlineCitations: true, boldNames: true }),
  getEnabledStateForAllFeatures: async () => ({}),
  checkIfFeatureEnabled: async () => false,
}));
jest.mock("../../core/common", () => ({ ...jest.requireActual("../../core/common"), profilePerson: { Name: "Test-1" } }));
jest.mock("jquery-ui/ui/widgets/draggable", () => ({}));
jest.mock("../../core/API/wtPlusAPI", () => ({ wtAPICatCIBSearch: async () => ({ response: { categories: [] } }) }));

const person = (more) => ({ MiddleName: "", Suffix: "", Prefix: "", DataStatus: {}, Privacy: 60, ...more });
const wife = person({ Id: 2, Name: "Pitman-1", FirstName: "Martha", RealName: "Martha", LastNameAtBirth: "Pitman", LastNameCurrent: "Test", Gender: "Female", BirthDate: "1818-00-00", DeathDate: "0000-00-00", marriage_date: "1836-09-15", marriage_location: "Todd, Kentucky, United States" });
const subject = () =>
  person({ Id: 1, Name: "Test-1", FirstName: "Milton", RealName: "Milton", LastNameAtBirth: "Test", LastNameCurrent: "Test", Gender: "Male", BirthDate: "1815-03-02", BirthLocation: "North Carolina, United States", DeathDate: "1885-04-05", DeathLocation: "Todd, Kentucky, United States", Father: 0, Mother: 0, Parents: {}, Siblings: {}, Children: {}, Spouses: { 2: { ...wife } } });

const first = person({ Id: 3, Name: "Vermeulen-1", FirstName: "Anna Elizabeth", RealName: "Anna", LastNameAtBirth: "Vermeulen", LastNameCurrent: "Test", Gender: "Female", BirthDate: "1832-05-02", DeathDate: "1883-04-09", marriage_date: "1848-09-09", marriage_location: "Worcester, Cape Colony" });
const second = person({ Id: 4, Name: "Plessis-1", FirstName: "Johanna", RealName: "Johanna", LastNameAtBirth: "Plessis", LastNameCurrent: "Test", Gender: "Female", BirthDate: "1856-05-23", DeathDate: "0000-00-00", marriage_date: "1884-02-11", marriage_location: "Fraserburg, Cape Colony" });

const text = `== Biography ==
Milton was born in 1815.

He married Martha Pitman on 15 September 1836 in Todd County, Kentucky.<ref>"Kentucky, County Marriages, 1797-1954," database, FamilySearch, Milton Test and Martha Pitman, 15 Sep 1836; citing Todd, Kentucky, United States.</ref>

== Sources ==
<references />
`;

let autoBio;
let getProfile;
beforeAll(async () => {
  document.body.innerHTML = `<form><textarea id="wpTextbox1"></textarea>${["mBirthDate", "mBirthLocation", "mDeathDate", "mDeathLocation"]
    .map((id) => `<input id="${id}">`)
    .join("")}<div id="Spouses"></div></form>`;
  document.getElementById("wpTextbox1").value = text;
  const call = (...all) => (typeof all[all.length - 1] === "function" ? all[all.length - 1]({}) : Promise.resolve({}));
  const event = { addListener() {}, removeListener() {} };
  const area = { get: call, set: call, remove: call };
  global.chrome = {
    runtime: { id: "x", getURL: (path) => path, sendMessage: call, getManifest: () => ({ name: "Test", version: "1" }), onMessage: event },
    storage: { sync: area, local: area, onChanged: event },
  };
  window.$ = window.jQuery = require("jquery");
  global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({}), text: async () => "" }));
  const { WikiTreeAPI } = require("../../core/API/WikiTreeAPI");
  getProfile = jest.spyOn(WikiTreeAPI, "getProfile").mockImplementation(async () => [subject()]);
  jest.spyOn(WikiTreeAPI, "getPeople").mockImplementation(async (app, keys) => {
    const all = [wife, first, second].filter((one) => keys.includes(one.Name));
    const people = Object.fromEntries(
      all.map((one) => [one.Id, { ...one, Spouses: [{ Id: 1, marriage_date: one.marriage_date, marriage_location: one.marriage_location }] }])
    );
    return ["", Object.fromEntries(all.map((one) => [one.Name, { Id: one.Id }])), people];
  });
  jest.spyOn(console, "log").mockImplementation(() => {});
  autoBio = require("./auto_bio.js");
});

/* The family as the edit page lists it */
function listSpouses(...spouses) {
  document.getElementById("Spouses").innerHTML = `<ol>${spouses
    .map((one) => `<li><a href="/wiki/${one.Name}">${one.FirstName} (${one.LastNameAtBirth}) Test</a></li>`)
    .join("")}</ol>`;
}

test("writes a biography, with the marriage's source beside the marriage", async () => {
  listSpouses(wife);
  const { text: bio } = await autoBio.generateBioFrom(text);
  expect(getProfile.mock.calls[0][1]).toBe("Test-1");
  expect(bio).toMatch(/Milton.*was born/);
  expect(bio).toMatch(/Martha[^<]*married[^<]*<ref[^>]*>[^<]*County Marriages/);
  expect(bio).not.toMatch(/See also/);
  // The page is left alone
  expect(document.getElementById("wpTextbox1").value).toBe(text);
});

test("puts a marriage's source beside it when the citation spells the name differently and is a year out", async () => {
  const husband = { ...subject(), BirthDate: "1823-07-30", DeathDate: "1887-03-00", Spouses: { 3: { ...first }, 4: { ...second } } };
  getProfile.mockImplementation(async () => [husband]);
  listSpouses(first, second);
  const cite = (name, words) =>
    `<ref name="${name}">'''Marriage''': ''South Africa, Civil Marriage Records, 1801-1974'', ''Milton Test ${words}''</ref>`;
  const { text: bio } = await autoBio.generateBioFrom(`== Biography ==
He married twice.${cite("one", "(26) marriage to Anna Elisabeth Vermeuelen (17) on 9 Sep 1849 in Worcester, Cape Colony.")}${cite("two", "(60) marriage to Johanna Plessis (27) on 11 Feb 1884 in Fraserburg, Cape Colony.")}

== Sources ==
<references />
`);
  const [, one, two] = bio.split(/\bmarried\b/);
  expect(one).toContain("Vermeuelen");
  expect(one).not.toContain("11 Feb 1884");
  expect(two).toContain("11 Feb 1884");
  expect(two).not.toContain("Vermeuelen");
  expect(bio).not.toMatch(/See also/);
});
