import { fillAddPersonForm } from "./fill_add_person_form";

const value = (id) => document.getElementById(id).value;
const status = (name) => document.querySelector(`[name="${name}"]:checked`)?.value;

beforeEach(() => {
  document.body.innerHTML = `<form>
    <input type="hidden" id="wpEditToken" name="wpEditToken" value="token">
    <input id="mFirstName" name="mFirstName"><input id="mLastNameAtBirth" name="mLastNameAtBirth" value="Jones">
    <input id="mBirthLocation" name="mBirthLocation">
    <input type="radio" name="mStatus_BirthLocation" value="guess"><input type="radio" name="mStatus_BirthLocation" value="certain">
    <select id="mGender" name="mGender"><option value=""></option><option>Male</option><option>Female</option></select>
  </form>`;
});

test("fills text, status and sex", () => {
  fillAddPersonForm("?mFirstName=John&mLastNameAtBirth=O%27Brien&mBirthLocation=Wigtown,+Scotland&mStatus_BirthLocation=certain&mGender=male");
  expect(value("mFirstName")).toBe("John");
  expect(value("mLastNameAtBirth")).toBe("O'Brien");
  expect(value("mBirthLocation")).toBe("Wigtown, Scotland");
  expect(status("mStatus_BirthLocation")).toBe("certain");
  expect(value("mGender")).toBe("Male");
});

test("the m is optional", () => {
  fillAddPersonForm("?FirstName=John&Status_BirthLocation=guess&Gender=F");
  expect([value("mFirstName"), status("mStatus_BirthLocation"), value("mGender")]).toEqual(["John", "guess", "Female"]);
});

test("leaves hidden fields, unknown values and typed text alone", () => {
  document.getElementById("mFirstName").value = "Typed";
  fillAddPersonForm("?mFirstName=John&wpEditToken=bad&mGender=x&mStatus_BirthLocation=maybe");
  expect([value("mFirstName"), value("wpEditToken"), value("mGender"), status("mStatus_BirthLocation")]).toEqual([
    "Typed",
    "token",
    "",
    undefined,
  ]);
});

test("fills fields that are added later", () => {
  jest.useFakeTimers();
  fillAddPersonForm("?mPrefix=Dr");
  document.querySelector("form").insertAdjacentHTML("beforeend", `<input id="mPrefix" name="mPrefix">`);
  jest.runAllTimers();
  expect(value("mPrefix")).toBe("Dr");
  jest.useRealTimers();
});
