import { addPersonUrl, addSearchedPersonButton, readSearchForm } from "./add_searched_person";
import { fillAddPersonForm } from "./fill_add_person_form";

const button = () => document.getElementById("addSearchedPersonButton");
const page = (result, first = "Thomas") => {
  document.body.innerHTML = `<main id="main">${result}
    <form><input type="hidden" name="wpBirthDate" value="1850-00-00"></form>
    <form><input id="wpFirst" value="${first}"><input id="wpLast" value="${first && "O'Neill"}">
      <input id="wpBirthDate" name="wpBirthDate" value="1850"><input name="birth_location" value="Wigtownshire, Scotland">
      <input type="radio" name="gender" value="Male" checked><input type="radio" name="gender" value="Female"></form></main>`;
};
const RESULTS = `<div class="row"><div><p>Search Results: 176 matches</p></div><div class="text-lg-end"><a>AITKEN Index</a></div></div>`;
const NO_RESULTS = `<div class="status">Sorry, no WikiTree profile matches.</div>`;

test.each([RESULTS, NO_RESULTS])("adds the button to %s", (result) => {
  page(result);
  addSearchedPersonButton();
  addSearchedPersonButton();
  expect(document.querySelectorAll("#addSearchedPersonButton")).toHaveLength(1);
});

test("no button without a search, or without a name", () => {
  page("");
  addSearchedPersonButton();
  expect(button()).toBeNull();
  page(RESULTS, "");
  addSearchedPersonButton();
  expect(button()).toBeNull();
});

test("uses the form as it is when clicked", () => {
  page(RESULTS);
  addSearchedPersonButton();
  document.getElementById("wpFirst").value = "Tom";
  button().dispatchEvent(new Event("pointerdown"));
  expect(button().href).toContain("mFirstName=Tom&");
});

test("the details reach the Add Person form", () => {
  page(RESULTS);
  const url = addPersonUrl(readSearchForm());
  expect(url).not.toContain("mDeathDate");
  document.body.innerHTML =
    ["mFirstName", "mLastNameAtBirth", "mBirthDate", "mBirthLocation"].map((id) => `<input id="${id}">`).join("") +
    `<select id="mGender"><option value=""></option><option>Male</option><option>Female</option></select>`;
  fillAddPersonForm(url.slice(url.indexOf("?")));
  expect([...document.querySelectorAll("input, select")].map((field) => field.value)).toEqual([
    "Thomas",
    "O'Neill",
    "1850",
    "Wigtownshire, Scotland",
    "Male",
  ]);
});
