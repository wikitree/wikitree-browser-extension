/*
An "Add this person" button on the search page, which opens Add an Unrelated Person with the searched-for details
filled in (by fill_add_person_form.js).
*/

/** The details in the main search form. */
export function readSearchForm() {
  // After a search there are also hidden copies of these fields (for sorting), with dates like "1850-00-00".
  const form = document.getElementById("wpFirst")?.form;
  const value = (selector) => form?.querySelector(selector)?.value.trim() || "";
  return {
    FirstName: value("#wpFirst"),
    LastNameAtBirth: value("#wpLast"),
    BirthDate: value("input[name='wpBirthDate']"),
    DeathDate: value("input[name='wpDeathDate']"),
    BirthLocation: value("input[name='birth_location']"),
    DeathLocation: value("input[name='death_location']"),
    Gender: value("input[name='gender']:checked"),
  };
}

export function addPersonUrl(person) {
  const params = new URLSearchParams();
  Object.entries(person).forEach(([key, value]) => {
    if (value) params.set(`m${key}`, value);
  });
  return `/wiki/Special:EditFamily?${params}`;
}

export function addSearchedPersonButton() {
  if (document.getElementById("addSearchedPersonButton")) return;
  const person = readSearchForm();
  if (!person.FirstName && !person.LastNameAtBirth) return;

  const results = [...document.querySelectorAll("p")].find((p) => p.textContent.includes("Search Results"));
  const noMatches = [...document.querySelectorAll("#main .status")].find((status) =>
    /no WikiTree profile matches/i.test(status.textContent)
  );
  const resultsCorner = results?.closest(".row")?.querySelector(".text-lg-end");
  if (!resultsCorner && !noMatches) return;

  const link = document.createElement("a");
  link.id = "addSearchedPersonButton";
  link.className = "btn btn-secondary btn-sm";
  link.textContent = "Add this person";
  link.title = "Open the Add an Unrelated Person page with these details filled in";
  link.href = addPersonUrl(person);
  // Use any changes made in the form since the search. Not just click, so that opening in a new tab works too.
  ["pointerdown", "focus", "click"].forEach((type) =>
    link.addEventListener(type, () => {
      link.href = addPersonUrl(readSearchForm());
    })
  );
  if (resultsCorner) {
    resultsCorner.prepend(link, " ");
  } else {
    noMatches.after(link);
  }
}
