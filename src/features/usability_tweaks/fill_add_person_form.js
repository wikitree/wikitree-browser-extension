/*
Fills in the Add Person form from the page's address, e.g.
/wiki/Special:EditFamily?mFirstName=John&mLastNameAtBirth=Smith&mBirthDate=1850&mStatus_BirthDate=certain
The parameters are named after the form's fields, with or without the "m". It only fills in the form: it never submits it.
*/

// A fixed list, so that a link can't change the form's hidden fields.
const TEXT_FIELDS = [
  "mPrefix",
  "mFirstName",
  "mRealName",
  "mMiddleName",
  "mNicknames",
  "mLastNameAtBirth",
  "mLastNameCurrent",
  "mLastNameOther",
  "mSuffix",
  "mBirthDate",
  "mBirthLocation",
  "mDeathDate",
  "mDeathLocation",
  "mSources",
];
const RADIO_FIELDS = [
  "mStatus_MiddleName",
  "mStatus_BirthDate",
  "mStatus_BirthLocation",
  "mStatus_DeathDate",
  "mStatus_DeathLocation",
];

// Not "input", which would open the suggestions under the location boxes.
const announce = (element) => element.dispatchEvent(new Event("change", { bubbles: true }));

function fillField(name, value) {
  if (RADIO_FIELDS.includes(name)) {
    const radio = [...document.querySelectorAll(`input[type="radio"][name="${name}"]`)].find(
      (input) => input.value === value.toLowerCase()
    );
    if (radio) {
      radio.checked = true;
      announce(radio);
    }
    return;
  }
  const field = document.getElementById(name);
  if (!field) return;
  if (name === "mGender") {
    // "Male", "male" or "m"
    const option = [...field.options].find((o) => o.value && o.value.toLowerCase().startsWith(value.toLowerCase()));
    if (!option) return;
    field.value = option.value;
  } else {
    // Leave anything already typed, e.g. restored by the browser on going back.
    if (field.value !== field.defaultValue) return;
    field.value = value;
  }
  announce(field);
}

export function fillAddPersonForm(search = window.location.search) {
  const params = new URLSearchParams(search);
  const values = [...TEXT_FIELDS, "mGender", ...RADIO_FIELDS]
    .map((name) => [name, (params.get(name) ?? params.get(name.slice(1)))?.trim()])
    .filter(([, value]) => value);
  if (!values.length) return;

  const isMissing = ([name]) => !document.getElementById(name) && !document.getElementsByName(name).length;
  const later = values.filter(isMissing);
  values.forEach(([name, value]) => fillField(name, value));
  // Add Person Redesign adds some of these fields itself, a little later.
  if (later.length) setTimeout(() => later.forEach(([name, value]) => fillField(name, value)), 1500);
}
