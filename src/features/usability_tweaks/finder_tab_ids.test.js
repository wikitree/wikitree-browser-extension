import { carryIdsBetweenFinderTabs } from "./finder_tab_ids";

const tabs = `<nav class="nav nav-tabs">
  <a id="featured" href="/wiki/Special:MyConnections">Featured</a>
  <a id="connection" href="/wiki/Special:Connection">Find Connection</a>
  <a id="relationship" href="/wiki/Special:Relationship">Find Relationship</a>
</nav>`;

function setPage(id1, value1, id2, value2) {
  document.body.innerHTML = `${tabs}<input id="${id1}"><input id="${id2}">`;
  document.getElementById(id1).value = value1;
  document.getElementById(id2).value = value2;
}

function hrefAfterPress(id) {
  const link = document.getElementById(id);
  link.dispatchEvent(new Event("pointerdown", { bubbles: true }));
  return link.getAttribute("href");
}

beforeAll(carryIdsBetweenFinderTabs);

test("carries the IDs from Find Connection to Find Relationship", () => {
  setPage("person1Name", "Dew-650", "person2Name", " West-424 ");
  expect(hrefAfterPress("relationship")).toBe(
    "/index.php?title=Special:Relationship&action=calculate&person1_name=Dew-650&person2_name=West-424"
  );
});

test("carries the IDs from Find Relationship to Find Connection", () => {
  setPage("person1_name", "Dew-650", "person2_name", "West-424");
  expect(hrefAfterPress("connection")).toBe(
    "/index.php?title=Special:Connection&action=connect&person1Name=Dew-650&person2Name=West-424"
  );
});

test("uses the current values each time and restores the plain link when they are empty", () => {
  setPage("person1Name", "Dew-650", "person2Name", "");
  expect(hrefAfterPress("relationship")).toBe("/index.php?title=Special:Relationship&person1_name=Dew-650");
  document.getElementById("person1Name").value = "Ström-1";
  expect(hrefAfterPress("relationship")).toBe("/index.php?title=Special:Relationship&person1_name=Str%C3%B6m-1");
  document.getElementById("person1Name").value = "";
  expect(hrefAfterPress("relationship")).toBe("/wiki/Special:Relationship");
});

test("leaves the other tabs, and pages without the inputs, alone", () => {
  setPage("person1Name", "Dew-650", "person2Name", "West-424");
  expect(hrefAfterPress("featured")).toBe("/wiki/Special:MyConnections");
  expect(hrefAfterPress("connection")).toBe("/wiki/Special:Connection");
  document.body.innerHTML = tabs;
  expect(hrefAfterPress("relationship")).toBe("/wiki/Special:Relationship");
});

test("updates the Relationship Finder link in the form", () => {
  document.body.innerHTML = `${tabs}<form><input id="person1Name"><input id="person2Name">
    (also see <a id="alsoSee" href="/wiki/Special:Relationship">Relationship Finder</a>)</form>
    <form><a id="unrelated" href="/wiki/Special:Relationship">Elsewhere</a></form>`;
  document.getElementById("person1Name").value = "West-424";
  expect(hrefAfterPress("alsoSee")).toBe("/index.php?title=Special:Relationship&person1_name=West-424");
  document.getElementById("person2Name").value = "Dew-650";
  expect(hrefAfterPress("alsoSee")).toBe(
    "/index.php?title=Special:Relationship&action=calculate&person1_name=West-424&person2_name=Dew-650"
  );
  expect(hrefAfterPress("unrelated")).toBe("/wiki/Special:Relationship");
});
