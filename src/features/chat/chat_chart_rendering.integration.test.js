// Run with jest.charts.config.js so these tests exercise the real D3 packages.
import $ from "jquery";
import { buildFanSlots } from "./chat_fan_chart_data";
import { showFanChartPopup } from "./chat_fan_chart";
import { buildTreeOverview } from "./chat_tree_overview_data";
import { showDescendantChartPopup } from "./chat_descendant_chart";
import { showAgesPopup } from "./chat_ages_chart";
import { showLifespansPopup } from "./chat_lifespans_chart";
import { buildLifespanRows } from "./chat_lifespans_data";
import { showFamilyCalendarPopup } from "./chat_family_calendar";
import { buildCalendarEvents } from "./chat_family_calendar_data";
import { showTreeOverviewPopup } from "./chat_tree_overview";

beforeEach(() => {
  $.fn.draggable = jest.fn(function () { return this; });
});
afterEach(() => {
  document.querySelectorAll(".wbe-chart-popup").forEach((popup) => {
    if (popup._wbeCloseChart) popup._wbeCloseChart();
    else { popup._wbeLeaveFullScreen?.(); popup.remove(); }
  });
});

function slots(withParents) {
  return buildFanSlots({
    1: { Id: 1, Name: "Root-1", FirstName: "William", Gender: "Male", Father: withParents ? 2 : 0 },
    ...(withParents ? { 2: { Id: 2, Name: "Father-1", FirstName: "John", Gender: "Male", BirthDate: "1850-01-02", DeathDate: "1920-01-02" } } : {}),
  }, "Root-1", 3);
}

test.each(["dnalines", "xdna", ""])("real fan renderer opens mode %s with ancestors", (mode) => {
  const popup = showFanChartPopup(slots(true), { mode });
  expect(popup.isConnected).toBe(true);
  expect(popup.querySelector("svg")).not.toBeNull();
  expect(popup.querySelectorAll("svg path").length).toBeGreaterThan(0);
});

test.each(["dnalines", "xdna"])("real DNA renderer opens mode %s without parents", (mode) => {
  const popup = showFanChartPopup(slots(false), { mode });
  expect(popup.isConnected).toBe(true);
  expect(popup.querySelector("svg")).not.toBeNull();
});

test.each([true, false])("real Overview renderer opens (ancestors: %s)", (withParents) => {
  showTreeOverviewPopup(buildTreeOverview(slots(withParents)));
  expect(document.getElementById("wbe-tree-overview-popup")).not.toBeNull();
  expect(document.querySelector('[data-panel="complete"]')).not.toBeNull();
});

test.each([
  ["Ages", (data) => showAgesPopup(data)],
  ["Lifespans", (data) => showLifespansPopup(buildLifespanRows(data).rows)],
  ["Calendar", (data) => showFamilyCalendarPopup(buildCalendarEvents(data))],
])("real %s renderer opens through the shared popup lifecycle", (label, render) => {
  const popup = render(slots(true));
  expect(popup.isConnected).toBe(true);
  expect(popup.querySelector("svg")).not.toBeNull();
  popup.querySelector(".close-popup").click();
  expect(popup.isConnected).toBe(false);
});

test("Overview renders descendants instead of empty ancestor panels", () => {
  const overview = buildTreeOverview(slots(false));
  overview.descendants = [{ name: "James", wtid: "Child-1", generation: 1, birth: "1870-01-02", lnab: "Harris" }];
  showTreeOverviewPopup(overview);
  const popup = document.getElementById("wbe-tree-overview-popup");
  expect(popup.textContent).toContain("overview shows descendants");
  expect(popup.textContent).toContain("Generation 1: 1");
  expect(popup.textContent).toContain("1870");
  expect(popup.textContent).not.toContain("How complete");
  expect(popup.textContent).not.toContain("Furthest back");
  expect(popup.querySelector('[data-panel="complete"]')).toBeNull();
});

test("root-only X-DNA chart uses a compact view and explains the maternal gap", () => {
  const popup = showFanChartPopup(slots(false), { mode: "xdna" });
  expect(popup.textContent).toContain("His X chromosome comes from his mother");
  expect(popup.textContent).not.toContain("of 14 ancestors");
  expect(popup.querySelector(".wbe-chart-bars").hidden).toBe(true);
  expect(popup.style.height).toBe("min(520px, 92vh)");
  expect(Number(popup.querySelector("svg").getAttribute("viewBox").split(" ")[2])).toBeLessThan(400);
});

test("a one-child descendant chart uses singular labels and larger names", () => {
  const popup = showDescendantChartPopup({ person: { id: 1, wtid: "Root-1", name: "Mary" }, depth: 0, children: [{ person: { id: 2, wtid: "Child-1", name: "John" }, depth: 1, children: [] }] });
  expect(popup.textContent).toContain("1 descendant");
  expect(popup.textContent).not.toContain("1 descendants");
  expect(popup.textContent).not.toContain("1 generations");
  const name = [...popup.querySelectorAll("svg text")].find((node) => node.textContent === "John");
  expect(Number(name.getAttribute("font-size"))).toBeGreaterThanOrEqual(24);
});

// The shared birth-year and commonest-value colourings (chat_chart_colours.js, 2026-10-13) with the real d3 colours.
test.each([
  ["century", "1850–1899"],
  ["surname", "No surname"],
  ["country", "No birthplace"],
])("fan and descendant charts colour by %s", (mode, legendText) => {
  const fan = showFanChartPopup(slots(true), { mode });
  expect(fan.textContent).toContain(legendText);
  expect([...fan.querySelectorAll("svg path")].some((path) => /^(#|rgb)/.test(path.getAttribute("fill") || ""))).toBe(true);
  const sunburst = showDescendantChartPopup(
    {
      person: { id: 1, wtid: "Root-1", name: "Mary", birth: "1820-01-01" },
      depth: 0,
      children: [
        { person: { id: 2, wtid: "Child-1", name: "John", birth: "1850-01-02", lnab: "Smith", birthCountry: "England" }, depth: 1, children: [] },
        { person: { id: 3, wtid: "Child-2", name: "Ann", birth: "1855-03-04", lnab: "Smith" }, depth: 1, children: [] },
      ],
    },
    { mode }
  );
  expect(sunburst.textContent).toContain(legendText);
});

// Saved SVG/PNG files carry the key from under the chart (user, 2026-12-02).
test("a saved descendant chart has its key drawn under it", async () => {
  const child = (id, name, surname, children = []) => ({ person: { id, wtid: `${surname}-${id}`, name, lnab: surname, surname }, depth: 1, children });
  const tree = { person: { id: 1, wtid: "Beacall-1", name: "George", lnab: "Beacall", surname: "Beacall" }, depth: 0, children: [child(2, "John", "Beacall", [child(4, "Abraham", "Lakin")]), child(3, "Mary", "Powell")] };
  const popup = showDescendantChartPopup(tree, { mode: "surname" });
  const keyLabels = [...popup.querySelectorAll(".wbe-chart-legend span")].map((span) => span.textContent);
  expect(keyLabels.length).toBeGreaterThan(1);
  let saved = null;
  const original = { create: URL.createObjectURL, revoke: URL.revokeObjectURL };
  URL.createObjectURL = (blob) => { saved = blob; return "blob:test"; };
  URL.revokeObjectURL = () => {};
  const noDownload = jest.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  const noCanvas = jest.spyOn(Object.getPrototypeOf(document.createElement("canvas")), "getContext").mockImplementation(() => null);
  try {
    popup.querySelector('[data-act="svg"]').click();
  } finally {
    URL.createObjectURL = original.create;
    URL.revokeObjectURL = original.revoke;
    noDownload.mockRestore();
    noCanvas.mockRestore();
  }
  const markup = await new Promise((resolve) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.readAsText(saved); });
  if (process.env.WBE_DUMP_SAVED_SVG) require("fs").writeFileSync(process.env.WBE_DUMP_SAVED_SVG, markup);
  const doc = new DOMParser().parseFromString(markup, "image/svg+xml");
  const key = doc.querySelector(".wbe-saved-legend");
  expect(key).not.toBeNull();
  expect([...key.querySelectorAll("text")].map((text) => text.textContent)).toEqual(keyLabels);
  expect(key.querySelectorAll("rect").length).toBe(keyLabels.length);
  const [, , w, h] = doc.documentElement.getAttribute("viewBox").split(" ").map(Number);
  expect(h).toBeGreaterThan(w); // (the square chart grew to make room)
});
