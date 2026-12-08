// Christmas Tree: the member's CC7, watchlist or ancestors drawn as a Christmas tree (christmas_tree_draw.js), lit where profiles
// are in good shape and dark where they need help (christmas_tree_data.js), with Advent doors that each give one
// profile and one small job (christmas_tree_doors.js). The first scan reads the whole list (seasonal_fetch.js); after
// that, opening it shows the saved scan, Re-check reads just the kept profiles again, a door's "I've done it" reads
// just that profile, and Full rescan reads the whole list again. Each list has its own saved scan and doors.
import $ from "jquery";
import "jquery-ui/ui/widgets/draggable";
import { WikiTreeAPI } from "../../core/API/WikiTreeAPI";
import { shouldInitializeFeature } from "../../core/options/options_storage";
import { getUserNumId, oncePerTab } from "../../core/common";
import { createAppsLoginButton, pageHadAuthcode, redeemAuthcode } from "../../core/loginButton";
import { sortPeople } from "../haunted_tree/haunted_tree_data";
import {
  fetchByIds as fetchByIdsFor,
  fetchAncestors as fetchAncestorsFor,
  fetchCC7 as fetchCC7For,
  fetchWatchlist as fetchWatchlistFor,
  PAGE_SIZE,
} from "../seasonal_tree/seasonal_fetch";
import {
  ANCESTOR_GENERATIONS,
  ancestorWord,
  CHRISTMAS_FIELDS,
  christmasFromScan,
  GROUP_BY_KEY,
  GROUPS,
  groupsFor,
  jobsLeft,
  mergeNiceList,
  needsHelp,
  putRight,
  recheckChristmas,
  rowLabel,
  summarize,
  treeRows,
} from "./christmas_tree_data";
import {
  canSwap,
  checkDoors,
  CHRISTMAS_DOOR,
  DOOR_COUNT,
  EMPTY_JOB,
  FOLK_JOB,
  openDoor,
  openDoorCount,
  seasonOf,
  starLit,
  swapDoor,
} from "./christmas_tree_doors";
import { drawTree, isSummerChristmas, rowDescription } from "./christmas_tree_draw";
import { lastSource, loadChristmasTree, rememberSource, saveChristmasTree } from "./christmas_tree_store";
import {
  loadSettings,
  motionOn,
  onSettingsChange,
  prefersReducedMotion,
  setSetting,
  settings,
  soundOn,
  watchSettings,
} from "./christmas_tree_settings";
import * as sound from "./christmas_tree_sound";
import * as fx from "./christmas_tree_fx";
import "./christmas_tree.css";

const APP_ID = "christmas_tree";
const POPUP_ID = "christmasTree";
// Set (per tab) when the member goes off to log in to the apps server, so we can carry on when they come back
const RUN_AFTER_LOGIN_KEY = "christmasTreeRunAfterLogin";
// The doors' places on the calendar, jumbled as on a real one
// Door 25 comes first so the grid places it (big, in the middle) before the small doors fill in around it
const DOOR_ORDER = [25, 7, 15, 1, 20, 11, 4, 23, 9, 17, 2, 13, 24, 5, 19, 10, 3, 22, 8, 14, 21, 6, 12, 18, 16];

// is: the verb after label ("Your CC7 is 96% lit", "Your ancestors are 96% lit")
const SOURCES = {
  cc7: {
    label: "Your CC7",
    is: "is",
    your: "your CC7",
    people: "relatives",
    gathering: "Gathering your relatives…",
    rescan: "Read your whole CC7 again, to find new relatives",
  },
  watchlist: {
    label: "Your watchlist",
    is: "is",
    your: "your watchlist",
    people: "profiles",
    gathering: "Gathering your watchlist…",
    rescan: "Read your whole watchlist again, to find profiles you've added",
  },
  ancestors: {
    label: "Your ancestors",
    is: "are",
    your: "your ancestors",
    people: "ancestors",
    gathering: "Gathering your ancestors…",
    rescan: "Read all your ancestors again, to find ones added since",
  },
};

let busy = false;

const fetchCC7 = (userNumId, onProgress) => fetchCC7For(APP_ID, userNumId, CHRISTMAS_FIELDS, onProgress);
const fetchWatchlist = (onProgress) => fetchWatchlistFor(APP_ID, CHRISTMAS_FIELDS, onProgress);
const fetchAncestors = (userNumId, onProgress) =>
  fetchAncestorsFor(APP_ID, userNumId, CHRISTMAS_FIELDS, ANCESTOR_GENERATIONS, onProgress);
const fetchByIds = (ids) => fetchByIdsFor(APP_ID, ids, CHRISTMAS_FIELDS);

function getCC7Total() {
  // The member's CC7 size, from the "My WikiTree > Connections" menu item
  const text = $('nav[aria-label="My WikiTree Navigation"] a[href*="Special:MyConnections"]').text();
  const match = text.match(/\d[\d,]*/);
  return match ? Number(match[0].replace(/,/g, "")) : null;
}

function setRunAfterLogin(action, source) {
  try {
    sessionStorage.setItem(RUN_AFTER_LOGIN_KEY, `${action}:${source}`);
  } catch (error) {
    // Then the member just chooses Christmas Tree again after logging in
  }
}

/** { action, source } if the member went off to log in, or null. */
function takeRunAfterLogin() {
  try {
    const value = sessionStorage.getItem(RUN_AFTER_LOGIN_KEY);
    sessionStorage.removeItem(RUN_AFTER_LOGIN_KEY);
    if (!value) return null;
    const [action, source] = value.split(":");
    return { action, source: SOURCES[source] ? source : "cc7" };
  } catch (error) {
    return null;
  }
}

async function isLoggedIntoAPI(userNumId) {
  // Coming back from the login page, the authcode has to be redeemed before we ask
  await redeemAuthcode(APP_ID);
  return WikiTreeAPI.isLoggedIntoAPI(userNumId, APP_ID);
}

function timeAgo(timestamp) {
  const minutes = Math.round((Date.now() - timestamp) / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} minute${minutes == 1 ? "" : "s"} ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} hour${hours == 1 ? "" : "s"} ago`;
  const days = Math.round(hours / 24);
  return `${days} day${days == 1 ? "" : "s"} ago`;
}

/** How someone is related to the member: "3 steps from you", or for an ancestor "your great-grandparent". */
const kinOf = (degrees, source) =>
  !degrees
    ? ""
    : source === "ancestors"
    ? `your ${ancestorWord(degrees)}`
    : `${degrees} step${degrees == 1 ? "" : "s"} from you`;
const profileHref = (name) => `/wiki/${encodeURIComponent(name)}`;
const editHref = (id) => `/index.php?title=Special:EditPerson&u=${id}`;

function createPopup() {
  const popup = $(`<div id="${POPUP_ID}" class="wbe-popup">
    <div class="ct-header">
      <h2>🎄 Christmas Tree</h2>
      <button class="close-popup" title="Close" aria-label="Close">&times;</button>
    </div>
    <div class="ct-sources" role="group" aria-label="Which list to light up"></div>
    <div class="ct-body"></div>
  </div>`);
  for (const [source, { label, your }] of Object.entries(SOURCES)) {
    const tab = $(`<button class="ct-source" aria-pressed="false"></button>`).text(label);
    tab.attr({ "data-source": source, title: `The tree of ${your}` });
    tab.on("click", () => !busy && showSource(popup, source));
    popup.find(".ct-sources").append(tab);
  }
  popup.append(cornerButtons(popup));
  popup.find(".close-popup").on("click", () => {
    sound.hush();
    clearTimeout(popup.data("momentTimer"));
    popup.fadeOut(200, () => popup.remove());
  });
  $("body").append(popup);
  popup.css("left", Math.max(16, ($(window).width() - popup.outerWidth()) / 2));
  popup.draggable({ handle: ".ct-header", cancel: ".close-popup" });
  scheduleMoments(popup);
  return popup;
}

// --- Sound and motion: the two small buttons in the popup's bottom right -----------------------------------------

function cornerButtons(popup) {
  const corner = $("<div class='ct-corner' role='group' aria-label='Sound and animation'>");
  const soundButton = $("<button class='ct-sound-button'></button>").on("click", () => {
    const on = !soundOn();
    setSetting("sound", on);
    if (on) sound.sleighBells(0, { shakes: 2, gain: 0.4 });
    else sound.hush();
  });
  const motionButton = $("<button class='ct-motion-button'>✨</button>").on("click", () => {
    setSetting("motion", !settings().motion);
  });
  const show = () => {
    const on = soundOn();
    soundButton.text(on ? "🔔" : "🔕").attr({
      "aria-pressed": String(on),
      title: on ? "Sound is on: click to mute" : "Sound is off: click to turn it on",
      "aria-label": "Sound",
    });
    const reduced = prefersReducedMotion();
    const moving = motionOn();
    motionButton.prop("disabled", reduced).attr({
      "aria-pressed": String(moving),
      "aria-label": "Animation",
      title: reduced
        ? "Animation is off: your computer is set to reduce motion"
        : moving
        ? "Animation is on: click to stop it"
        : "Animation is off: click to turn it on",
    });
  };
  show();
  const stop = onSettingsChange((now) => {
    if (!popup[0].isConnected) return stop();
    show();
    // Motion switched: draw the tree again, still or moving
    if (now.motion !== popup.data("drawnMoving")) redraw(popup);
  });
  return corner.append(soundButton, motionButton);
}

/** Draw the current record again as it is, with no effects (motion was switched on or off). */
function redraw(popup) {
  const view = popup.data("view");
  if (!view || busy || !popup.find(".ct-picture").length) return;
  showRecord(popup, view.record, view.source, { ...view.options, fx: null });
}

// --- Moments: now and then, while the popup is open, something small happens on the tree -------------------------

const MOMENT_MS = { flying: 6600, flurry: 9000, glint: 1000, twinkle: 2300 };

/** One moment on the tree: "santa" (a lap of the sky), "glint", "flurry" (not on a summer beach) or "twinkle". */
function moment(popup, kind) {
  const svg = popup.find(".ct-picture svg.ct-animated")[0];
  if (!svg || !motionOn()) return;
  const snowy = Boolean(svg.querySelector(".ct-snowfall"));
  const starIsLit = Boolean(svg.querySelector(".ct-star-lit"));
  if (!kind) {
    const kinds = ["santa", "glint", "glint", snowy ? "flurry" : "glint"];
    if (starIsLit) kinds.push("twinkle");
    kind = kinds[Math.floor(Math.random() * kinds.length)];
  }
  if (kind === "glint") {
    const bulbs = [...svg.querySelectorAll(".ct-bulb")].sort(() => Math.random() - 0.5).slice(0, 6);
    bulbs.forEach((bulb, i) =>
      setTimeout(() => {
        bulb.classList.add("ct-glint-now");
        setTimeout(() => bulb.classList.remove("ct-glint-now"), MOMENT_MS.glint);
      }, i * 260)
    );
    return;
  }
  const className = { santa: "ct-flying", flurry: snowy && "ct-flurry", twinkle: "ct-star-twinkle" }[kind];
  if (!className || svg.classList.contains(className)) return;
  svg.classList.add(className);
  const ms = MOMENT_MS[className.slice(3)] || MOMENT_MS[kind];
  setTimeout(() => svg.classList.remove(className), ms);
}

/** Every minute or so, while the popup is open, a moment. */
function scheduleMoments(popup, after = 45000 + Math.random() * 30000) {
  clearTimeout(popup.data("momentTimer"));
  const timer = setTimeout(() => {
    if (!popup[0].isConnected) return;
    if (!busy) moment(popup);
    scheduleMoments(popup);
  }, after);
  popup.data("momentTimer", timer);
}

// Test mode, for trying the doors on other days: set localStorage wbeChristmasTreeTestDate to a date ("2026-12-10") in
// the console on any WikiTree page. wbeChristmasTreeTestSummer "1" or "0" picks the beach or the snow. While a
// test date is set, a bar at the top of the popup changes or stops it, and the doors opened are kept apart from the
// member's real ones (under their Id + "-test"), starting from a copy of the real record.
const TEST_DATE_KEY = "wbeChristmasTreeTestDate";
const TEST_SUMMER_KEY = "wbeChristmasTreeTestSummer";

function readStorage(key) {
  try {
    return localStorage.getItem(key);
  } catch (error) {
    return null;
  }
}

function writeStorage(key, value) {
  try {
    if (value == null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch (error) {
    // Only test mode uses this
  }
}

/** The test date, at midday, or null when not testing. */
function testDate() {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(readStorage(TEST_DATE_KEY) || "");
  return match ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12) : null;
}

/** Today, or the test date. */
const today = () => testDate() || new Date();

/** The summer picture: in the southern hemisphere, unless test mode says otherwise. */
function summerScene() {
  const forced = readStorage(TEST_SUMMER_KEY);
  return forced === "1" ? true : forced === "0" ? false : isSummerChristmas();
}

const storeId = (userNumId) => (testDate() ? `${userNumId}-test` : userNumId);

/** This list's record for this season: in test mode, the test copy, or else a copy of the real one. */
async function loadRecord(userNumId, source) {
  const season = seasonOf(today());
  if (!testDate()) return loadChristmasTree(userNumId, season, source);
  return (
    (await loadChristmasTree(storeId(userNumId), season, source)) ||
    (await loadChristmasTree(userNumId, season, source))
  );
}

const saveRecord = (userNumId, record, source) => saveChristmasTree(storeId(userNumId), record, source);

function isoDate(date) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** The test-mode bar: change the date or the picture, start the test doors again, or stop testing. */
function testBar(popup) {
  const date = testDate();
  const bar = $("<div class='ct-test-bar' role='region' aria-label='Test mode'>");
  const reload = () => showSource(popup, popup.data("source") || "cc7");
  const dateInput = $("<input type='date'>")
    .val(isoDate(date))
    .on("change", function () {
      if (this.value) writeStorage(TEST_DATE_KEY, this.value);
      reload();
    });
  const step = (days) =>
    button(days < 0 ? "◀ Day" : "Day ▶", days < 0 ? "The day before" : "The next day", () => {
      const next = new Date(date);
      next.setDate(next.getDate() + days);
      writeStorage(TEST_DATE_KEY, isoDate(next));
      reload();
    });
  const summer = $("<input type='checkbox'>")
    .prop("checked", summerScene())
    .on("change", function () {
      writeStorage(TEST_SUMMER_KEY, this.checked ? "1" : "0");
      reload();
    });
  bar.append(
    $("<strong>").text("🧪 Test mode "),
    $("<label>").append("Date: ", dateInput),
    " ",
    step(-1),
    " ",
    step(1),
    " ",
    $("<label>").append(summer, " Southern hemisphere"),
    " ",
    button("Start the test doors again", "Forget the doors opened in test mode", async () => {
      const userNumId = getUserNumId();
      for (const source of Object.keys(SOURCES)) {
        const record = await loadChristmasTree(`${userNumId}-test`, seasonOf(date), source);
        if (record) await saveChristmasTree(`${userNumId}-test`, { ...record, season: -1 }, source);
      }
      reload();
    }),
    " ",
    button("Stop testing", "Back to today's date and your real doors", () => {
      writeStorage(TEST_DATE_KEY, null);
      writeStorage(TEST_SUMMER_KEY, null);
      reload();
    }),
    $("<p class='ct-meaning'>").text(
      "Doors opened in test mode are kept apart from your real ones, so the real December isn't spoiled."
    )
  );
  return bar;
}

function body(popup) {
  const container = popup.find(".ct-body").empty();
  if (testDate()) container.append(testBar(popup));
  return container;
}

function selectSource(popup, source) {
  rememberSource(source);
  popup.data("source", source);
  popup.find(".ct-source").each(function () {
    $(this).attr("aria-pressed", String(this.dataset.source === source));
  });
}

/** This list's saved scan, or the intro if it hasn't been scanned this season. */
async function showSource(popup, source) {
  selectSource(popup, source);
  const record = await loadRecord(getUserNumId(), source);
  if (popup.data("source") !== source || busy) return; // something else was chosen meanwhile
  if (record) showRecord(popup, record, source, { fx: { kind: "open" } });
  else showIntro(popup, source);
}

/** One of the popup's buttons (christmas_tree.css styles them, the same on every WikiTree page); primary: filled. */
function button(label, title, onClick, { primary = false } = {}) {
  return $(`<button type="button" class="ct-button${primary ? " ct-button-primary" : ""}"></button>`)
    .text(label)
    .attr("title", title)
    .on("click", onClick);
}

function showIntro(popup, source) {
  const total = source === "cc7" ? getCC7Total() : null;
  const size = total
    ? `Your CC7 has ${total.toLocaleString()} people, so this takes about ${Math.ceil(
        total / PAGE_SIZE
      )} calls to the WikiTree API.`
    : "";
  const reads = {
    cc7: "Christmas Tree reads your CC7 and draws it as a tree, one row for each degree,",
    watchlist: "Christmas Tree reads your watchlist and draws it as a tree, one row for each century,",
    ancestors:
      `Christmas Tree reads your ancestors, up to ${ANCESTOR_GENERATIONS} generations back, and draws them as a ` +
      "tree, your parents at the top and the oldest generations at the bottom,",
  }[source];
  body(popup).append(
    $("<p>").text(
      reads +
        " with a light for everyone. Profiles in good shape are lit; the dark ones need a little help: no dates, " +
        "no death date, no sources, no parents" +
        (source === "watchlist" ? ", or not connected to the global family tree" : "") +
        "."
    ),
    $("<p>").text(
      "Each day in December an Advent door opens with one profile and one small job. Do the job, and a light " +
        "comes on. Do every door so far, and the star on top shines."
    ),
    size ? $("<p>").text(size) : "",
    $("<p>").append(
      button("Light the tree", `Read ${SOURCES[source].your} now`, () => run(popup, "scan", source), { primary: true })
    )
  );
}

function showLogin(popup, action, source) {
  const pill = createAppsLoginButton(APP_ID, "Log in to the WikiTree apps server. You'll come straight back here.");
  pill.on("click", () => setRunAfterLogin(action, source));
  body(popup).append(
    $("<p>").text(
      `Christmas Tree reads ${SOURCES[source].your} through the WikiTree apps server, so you need to log in there ` +
        "first. You'll come straight back here and the tree will be lit."
    ),
    $("<p>").append(pill)
  );
}

// WBE's usual shaking tree, while a list is read
const shakingTree = () =>
  typeof chrome !== "undefined" && chrome.runtime?.getURL ? chrome.runtime.getURL("images/tree.gif") : "";

function showWorking(popup, text) {
  const tree = shakingTree();
  body(popup).append(
    tree ? $(`<img class="ct-working-tree" alt="">`).attr("src", tree) : "",
    $(`<p class="ct-working"></p>`).text(text)
  );
}

function showError(popup, error, source) {
  body(popup).append(
    $("<p class='ct-error'>").append(
      "The lights are having a little rest just now. Nothing's lost: please try again in a while. ",
      $("<small class='ct-error-detail'>").text(`(${error?.message || error})`)
    ),
    $("<p>").append(button("Try again", `Read ${SOURCES[source].your} again`, () => run(popup, "scan", source)))
  );
}

function personItem(person, { nice = false, source } = {}) {
  const item = $("<li>");
  item.append(
    $(`<a target="_blank"></a>`)
      .attr("href", profileHref(person.Name))
      .text(person.LongName || person.Name)
  );
  if (person.years) item.append($("<span class='ct-years'>").text(` (${person.years})`));
  if (nice) {
    // On the Nice List: what was put right, not what was wrong
    const fixed = person.groups.map((key) => GROUP_BY_KEY[key]?.fixed).filter(Boolean);
    if (fixed.length) item.append($("<span class='ct-fixed'>").text(`: ✓ ${fixed.join(", ")}`));
    return item;
  }
  const icons = person.groups.map((key) => GROUP_BY_KEY[key]).filter((group) => group?.scored);
  if (icons.length) {
    item.append(" ", $("<span class='ct-icons'>").text(icons.map((group) => group.icon).join("")));
    item.attr(
      "title",
      [kinOf(person.Degrees, source), ...icons.map((group) => group.one || group.title)].filter(Boolean).join(". ")
    );
  }
  item.append(" ", $(`<a class="ct-edit" target="_blank">edit</a>`).attr("href", editHref(person.Id)));
  return item;
}

/** A collapsed group whose list is only built when it's opened (it can run to thousands). */
function groupSection(icon, title, meaning, people, { nice = false, source } = {}) {
  const section = $(`<details class="ct-group"><summary></summary></details>`);
  section.find("summary").text(`${icon} ${title} (${people.length.toLocaleString()})`);
  section.append($("<p class='ct-meaning'>").text(meaning));
  if (!people.length) {
    section.addClass("ct-empty");
    return section;
  }
  section.one("toggle", () => {
    const list = $("<ol>");
    for (const person of sortPeople(people)) list.append(personItem(person, { nice, source }));
    section.append(list);
  });
  return section;
}

/** The people on one row of the tree who need help, under the tree. */
function showRow(popup, record, source, key) {
  const panel = popup.find(".ct-row-people");
  // The same row again (perhaps playing its baubles): leave the list where it is
  if (panel.data("row") === key && !panel.is(":empty")) return;
  panel.empty().data("row", key);
  const row = treeRows(record.rows, record.people, source).find((r) => r.key === key);
  if (!row) return;
  const people = record.people.filter((person) => person.row === key && needsHelp(person.groups));
  panel.append(
    $("<div class='ct-row-heading'>").append(
      $("<strong>").text(rowDescription(row, SOURCES[source].people)),
      " ",
      button("Close", "Close this list", () => panel.empty().removeData("row"))
    )
  );
  if (people.length) {
    const list = $("<ol>");
    for (const person of sortPeople(people)) list.append(personItem(person, { source }));
    panel.append(list);
  } else {
    panel.append($("<p>").text("Every light on this row is on."));
  }
  panel[0].scrollIntoView({ block: "nearest", behavior: "smooth" });
}

function doorState(door, number, openCount) {
  if (number > openCount) return "locked";
  if (!door) return "ready";
  return door.done ? "done" : "open";
}

function doorButton(popup, record, source, number, openCount, todayDoor, effect) {
  const door = record.doors.find((d) => d.door === number);
  const state = doorState(door, number, openCount);
  const label = $("<span class='ct-door-number'>").text(number);
  const el = $(`<button class="ct-door"></button>`).addClass(`ct-door-${state}`).attr("data-door", number);
  el.append(label);
  if (state === "done") el.append($("<span class='ct-door-mark'>").text(door.job === FOLK_JOB ? "🎄" : "⭐"));
  if (state === "open") el.append($("<span class='ct-door-mark'>").text(GROUP_BY_KEY[door.job]?.icon || ""));
  if (number === todayDoor && state !== "locked") el.addClass("ct-door-today");
  if (number === CHRISTMAS_DOOR) {
    el.addClass("ct-door-christmas");
    if (state === "locked" || state === "ready") el.append($("<span class='ct-door-mark'>").text("🎁"));
  }
  const titles = {
    locked:
      number === CHRISTMAS_DOOR
        ? "Opens on Christmas Day"
        : openCount
        ? `Opens on ${number} December`
        : "The doors open on 1 December",
    ready: `Open door ${number}`,
    open: `Door ${number}: ${door?.LongName || door?.Name || ""}`,
    done: `Door ${number}: done`,
  };
  el.attr({ title: titles[state], "aria-label": titles[state] });
  const swinging = effect && (effect.kind === "opened" || effect.kind === "swapped") && effect.door === number;
  if (swinging && motionOn()) el.addClass("ct-door-opening");
  // A locked door can still be tried: it rattles. aria-disabled rather than disabled, so the click still comes.
  if (state === "locked") {
    el.attr("aria-disabled", "true").on("click", () => tryLockedDoor(popup, el, titles.locked));
  } else {
    el.on("click", () => !busy && clickDoor(popup, record, source, number));
  }
  return el;
}

/** "No peeking!" */
function tryLockedDoor(popup, el, opensOn) {
  sound.doorRattles();
  if (!motionOn()) return;
  fx.rattle(el[0]);
  fx.toast(popup[0], `No peeking! ${opensOn}.`, { near: el[0], ms: 2200 });
}

async function clickDoor(popup, record, source, number) {
  const isNew = !record.doors.some((d) => d.door === number);
  if (isNew) {
    const { doors, door } = openDoor(record.doors, number, record.people, today());
    if (!door) return;
    record = { ...record, doors };
    await saveRecord(getUserNumId(), record, source);
  }
  showRecord(popup, record, source, { door: number, fx: { kind: isNew ? "opened" : "viewed", door: number } });
}

/** What's behind an opened door, with its buttons. `note` says how a check went. */
function doorPanel(popup, record, source, number, note, effect) {
  const door = record.doors.find((d) => d.door === number);
  const panel = $("<div class='ct-door-panel' role='region'>").attr("aria-label", `Door ${number}`);
  if (motionOn() && ["opened", "swapped"].includes(effect?.kind)) panel.addClass("ct-panel-in");
  panel.append($("<h3>").text(number === CHRISTMAS_DOOR ? `Door ${number}: Christmas Day 🎁` : `Door ${number}`));
  if (!door) return panel;
  if (door.job === EMPTY_JOB) {
    return panel.append(
      $("<p>").text(`Everyone on ${SOURCES[source].your} has been helped already. Merry Christmas! 🎄`)
    );
  }
  // The kept profile is read again on every check, so its name and years are newer than the door's
  const person = record.people.find((p) => String(p.Id) === String(door.Id));
  const years = person?.years ?? door.years;
  const name = $(`<a target="_blank"></a>`)
    .attr("href", profileHref(person?.Name || door.Name))
    .text(person?.LongName || door.LongName || door.Name);
  const who = $("<p class='ct-door-who'>").append(name);
  if (years) who.append($("<span class='ct-years'>").text(` (${years})`));
  const about = [kinOf(door.Degrees, source), person?.managed ? "you manage this profile" : ""].filter(Boolean);
  if (about.length) who.append($("<span class='ct-about'>").text(` · ${about.join(" · ")}`));
  panel.append(who);

  if (door.job === FOLK_JOB) {
    const day = { born: "was born", died: "died", both: "was born and died" }[person?.christmasDay] || "is linked to";
    const intro = number === CHRISTMAS_DOOR ? "🎁 Your Christmas present" : "🎄 Christmas folk";
    panel.append(
      $("<p>").text(
        `${intro}: ${door.LongName || door.Name} ${day} on Christmas Day. Nothing to do here: just a ` +
          "relative to remember this Christmas."
      )
    );
    return panel;
  }

  const group = GROUP_BY_KEY[door.job];
  // Once done, the meaning ("Marked {{Unsourced}}") is no longer true, so just the job's name
  const title = group.one || group.title;
  const groupText = door.done ? `${group.icon} ${title}` : `${group.icon} ${title}: ${group.meaning}`;
  panel.append($("<p class='ct-door-group'>").text(groupText));
  if (door.done) {
    // The Nice List (and a lit bauble) needs everything put right, not just this door's job
    const left = jobsLeft(person, door.job);
    const fullName = person?.LongName || door.LongName || door.Name;
    if (left.length) {
      panel.append(
        $("<p class='ct-door-thanks'>").text("⭐ Done, thank you! There's a present under the tree."),
        $("<p class='ct-door-left'>").text(
          `${left.length === 1 ? "One more job" : `${left.length} more jobs`} before ${fullName} lights up on the ` +
            "tree and goes on Santa's Nice List:"
        ),
        $("<ul class='ct-door-left-list'>").append(
          left.map((key) => {
            const g = GROUP_BY_KEY[key];
            return $("<li>").text(`${g.icon} ${g.one || g.title}: ${g.job}`);
          })
        ),
        $("<p class='ct-actions ct-door-actions'>").append(
          $(`<a class="ct-button ct-button-primary" target="_blank">Edit the profile</a>`)
            .attr("href", editHref(door.Id))
            .attr("title", "Open this profile's edit page in a new tab"),
          button("I've done it: check", "Read this profile again to see if it's all put right", () =>
            checkOneDoor(popup, record, source, number)
          )
        )
      );
    } else {
      const nice = (record.nice || []).some((p) => String(p.Id) === String(door.Id));
      panel.append(
        $("<p class='ct-door-thanks'>").text(
          `⭐ Done! A light has come on, and there's a present under the tree.${
            nice ? ` ${fullName} is on Santa's Nice List.` : ""
          } Thank you.`
        )
      );
    }
  } else {
    panel.append($("<p class='ct-door-job'>").append($("<strong>").text("Your job: "), group.job));
    // The two steps side by side (each a whole button, stacked if the panel is narrow); swapping is a quieter link
    const actions = $("<p class='ct-actions ct-door-actions'>");
    actions.append(
      $(`<a class="ct-button ct-button-primary" target="_blank">Edit the profile</a>`)
        .attr("href", editHref(door.Id))
        .attr("title", "Open this profile's edit page in a new tab"),
      button("I've done it: check", "Read this profile again to see if the job is done", () =>
        checkOneDoor(popup, record, source, number)
      )
    );
    panel.append(actions);
    if (canSwap(door)) {
      panel.append(
        $("<p class='ct-swap'>").append(
          $(`<button type="button" class="ct-link-button">↻ Pick someone else</button>`)
            .attr("title", "Swap this person for someone else (as often as you like)")
            .on("click", async () => {
              if (busy) return;
              const { doors } = swapDoor(record.doors, number, record.people);
              const next = { ...record, doors };
              await saveRecord(getUserNumId(), next, source);
              showRecord(popup, next, source, { door: number, fx: { kind: "swapped", door: number } });
            })
        )
      );
    }
  }
  if (note) panel.append($("<p class='ct-door-note' role='status'>").text(note));
  return panel;
}

/** What "Not yet" says, thanks first: what WikiTree still shows, what's often missed, and that the apps database can lag. */
function notYetNote(job) {
  const group = GROUP_BY_KEY[job];
  return [
    "Thank you! Nearly there.",
    group ? `WikiTree still shows "${group.meaning.replace(/\.$/, "")}".` : "",
    group?.notYet,
    "If you've only just saved, it can take a few minutes to catch up, so do try again shortly.",
  ]
    .filter(Boolean)
    .join(" ");
}

/** "I've done it": read just this door's profile again. */
async function checkOneDoor(popup, record, source, number) {
  const userNumId = getUserNumId();
  const door = record.doors.find((d) => d.door === number);
  if (busy || !userNumId || !door) return;
  busy = true;
  popup.find(".ct-door-panel button").prop("disabled", true);
  try {
    if (!(await isLoggedIntoAPI(userNumId))) {
      showLogin(popup, "recheck", source);
      return;
    }
    // getPeople, as Re-check and rescan use: getProfile sends Father/Mother null, not 0, for no parents (live,
    // Threatt-808, 2026-12-08), so an empty chair looked filled and went on the Nice List until the next rescan.
    const fresh = await fetchByIds([door.Name || door.Id]);
    const thisYear = today().getFullYear();
    const { people } = recheckChristmas(record.people, fresh, thisYear, source, userNumId);
    const doors = checkDoors(record.doors, people, fresh);
    const nice = mergeNiceList(record.nice, putRight(record.people, fresh, thisYear, source), people);
    const next = { ...record, people, doors, nice, checkedAt: Date.now() };
    await saveRecord(userNumId, next, source);
    // A door already done is checked for the jobs it left (see doorPanel): done once they're all put right too
    const stillLeft = door.done ? jobsLeft(people.find((p) => String(p.Id) === String(door.Id)), door.job) : [];
    const done = doors.find((d) => d.door === number)?.done && !stillLeft.length;
    const note = done
      ? ""
      : !fresh.length
      ? "WikiTree didn't answer just now. Give it a minute and try again."
      : notYetNote(stillLeft[0] || door.job);
    const effect = done
      ? {
          kind: "done",
          door: number,
          present: !door.done, // its present is already under the tree
          row: record.people.find((p) => String(p.Id) === String(door.Id))?.row,
          starNow: !starLit(record.doors, today()) && starLit(doors, today()),
          from: Number(summarize(record.rows, record.people).percentLit),
        }
      : { kind: "notYet", door: number };
    showRecord(popup, next, source, { door: number, note, fx: effect });
  } catch (error) {
    console.error("Christmas Tree:", error);
    showRecord(popup, record, source, { door: number, note: "Something got in the way just then. Nothing's lost: please try again in a minute." });
  } finally {
    busy = false;
  }
}

function doorsSection(popup, record, source, options) {
  const effect = options.fx;
  const now = today();
  const openCount = openDoorCount(now);
  const todayDoor = now.getMonth() === 11 ? now.getDate() : 0;
  const section = $("<div class='ct-doors'>");
  const done = record.doors.filter((d) => d.done).length;
  section.append(
    $("<h3>").text("Advent doors"),
    $("<p class='ct-status'>").text(
      !openCount
        ? "Door 1 opens on 1 December, then one more each day until Christmas Day."
        : openCount < DOOR_COUNT
        ? `${done} of ${openCount} door${openCount == 1 ? "" : "s"} done so far. One new door opens each day; ` +
          "if you miss a day, its door stays open, so you can catch up."
        : `${done} of ${openCount} doors done.`
    )
  );
  const grid = $("<div class='ct-door-grid'>");
  for (const number of DOOR_ORDER) {
    grid.append(doorButton(popup, record, source, number, openCount, todayDoor, effect));
  }
  section.append(grid);
  if (options.door) section.append(doorPanel(popup, record, source, options.door, options.note, effect));
  return section;
}

/** What a present under the tree says when the mouse is over it: whose door it was, and what was put right. */
function presentLabel(door) {
  const name = door.LongName || door.Name;
  const who = name ? `${name}${door.years ? ` (${door.years})` : ""}` : "";
  if (door.job === EMPTY_JOB || !who) return `Door ${door.door}: everyone had been helped already`;
  if (door.job === FOLK_JOB) return `Door ${door.door}: ${who}, a Christmas Day relative`;
  const fixed = GROUP_BY_KEY[door.job]?.fixed;
  return `Door ${door.door}: ${who}${fixed ? `, ${fixed}` : ""}. Thank you!`;
}

/** A present under the tree for each door done: [{ door, label }], in door order. */
const presentsOf = (record) =>
  (record.doors || []).filter((door) => door.done).map((door) => ({ door: door.door, label: presentLabel(door) }));

// The scenery pictures behind the tree (drawTree's `art`), in public/images
const ART_FILES = {
  sky: "night_sky",
  sleigh: "sleigh",
  winterHorizon: "winter_horizon",
  summerHorizon: "summer_horizon",
};

/** The scenery pictures' URLs, or null outside the extension (the scene is then drawn in code). */
function artUrls() {
  if (typeof chrome === "undefined" || !chrome.runtime?.getURL) return null;
  const url = (name) => chrome.runtime.getURL(`images/christmas_tree_${name}.webp`);
  return Object.fromEntries(Object.entries(ART_FILES).map(([key, name]) => [key, url(name)]));
}

const dataUrlOf = (blob) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });

let artData = null;
/** The scenery pictures as data URLs, for Save picture (an SVG drawn as an image loads nothing else); null if not. */
function artAsData() {
  const urls = artUrls();
  if (!urls) return Promise.resolve(null);
  artData ||= Promise.all(
    Object.entries(urls).map(async ([key, url]) => {
      const response = await fetch(url);
      if (!response.ok) throw new Error(`${url}: ${response.status}`);
      return [key, await dataUrlOf(await response.blob())];
    })
  )
    .then(Object.fromEntries)
    .catch((error) => {
      console.warn("Christmas Tree: the pictures for Save picture didn't load", error);
      artData = null; // try again next time
      return null;
    });
  return artData;
}

/** An SVG string drawn on a canvas twice its size, for sharp edges: resolves to a PNG blob, or null. */
function pngOf(svg) {
  return new Promise((resolve) => {
    const image = new Image();
    const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
    image.onload = () => {
      URL.revokeObjectURL(url);
      try {
        const canvas = document.createElement("canvas");
        canvas.width = image.width * 2;
        canvas.height = image.height * 2;
        canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
        canvas.toBlob(resolve, "image/png");
      } catch (error) {
        console.warn("Christmas Tree: couldn't draw the picture", error); // e.g. a browser that won't export it
        resolve(null);
      }
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(null);
    };
    image.src = url;
  });
}

/** Saves the tree as a PNG: with the scenery pictures if they can go in, or else with the scene drawn in code. */
async function savePicture(record, source) {
  const draw = (art) =>
    drawTree(treeRows(record.rows, record.people, source), {
      starLit: starLit(record.doors, today()),
      summer: summerScene(),
      noun: SOURCES[source].people,
      presents: presentsOf(record),
      art,
    });
  const art = await artAsData();
  const blob = (art && (await pngOf(draw(art)))) || (await pngOf(draw(null)));
  if (!blob) return;
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = `christmas-tree-${source}-${record.season}.png`;
  document.body.appendChild(link);
  link.click();
  setTimeout(() => {
    link.remove();
    URL.revokeObjectURL(link.href);
  }, 30000);
}

/** A click on the tree: a lit bauble rings (and sparkles), an unlit one knocks, the rest of the tier rustles. */
function playTier(popup, tier, target) {
  const tiers = tier.ownerSVGElement?.querySelectorAll(".ct-tier").length || 1;
  const index = Number(tier.dataset.tier) || 0;
  const bauble = target?.closest?.("[data-i]");
  if (!bauble || !tier.contains(bauble)) {
    sound.bell(sound.scaleNote(sound.baubleStep(index, tiers, 1)), 0, { gain: 0.12, decay: 0.6, bright: 0.4 });
    return;
  }
  const lit = !bauble.classList.contains("ct-dark");
  sound.baubleSound(index, tiers, Number(bauble.dataset.i) || 0, lit);
  if (lit && motionOn()) {
    const { x, y } = fx.centreOf(popup[0], bauble);
    fx.burst(popup[0], x, y, { count: 7, spread: 26 });
  }
}

/** Clicking the star: Jingle Bells when it's lit; a hint when it isn't. */
function clickStar(popup, star) {
  const lit = star.classList.contains("ct-star-lit");
  if (lit) {
    sound.jingleBells();
    if (motionOn()) {
      const { x, y } = fx.centreOf(popup[0], star);
      fx.burst(popup[0], x, y, { count: 22, spread: 80 });
    }
  } else {
    sound.notYet();
    if (motionOn()) fx.toast(popup[0], "Every door you finish lights the tree. Finish all the doors so far, and the star shines too ✨", { near: star, ms: 2600 });
  }
}

/** Clicking Santa: sleigh bells, "Ho! Ho! Ho!", and off he goes round the sky. */
function clickSanta(popup, santa, event) {
  sound.sleighBells(0, { shakes: 4, gain: 0.45 });
  sound.hoHoHo(0.25);
  if (!motionOn()) return;
  const box = popup[0].getBoundingClientRect();
  fx.burst(popup[0], event.clientX - box.left - popup[0].clientLeft, event.clientY - box.top - popup[0].clientTop, {
    count: 10,
    spread: 40,
    glyphs: ["✦", "❄", "✧"],
  });
  if (!soundOn()) fx.toast(popup[0], "Ho! Ho! Ho!", { near: santa, ms: 1600 }); // with sound on, he says it
  moment(popup, "santa");
}

function treeSection(popup, record, source) {
  const rows = treeRows(record.rows, record.people, source);
  const noun = SOURCES[source].people;
  const section = $("<div class='ct-tree'>");
  const animated = motionOn();
  popup.data("drawnMoving", settings().motion);
  const picture = $("<div class='ct-picture'>").html(
    drawTree(rows, {
      starLit: starLit(record.doors, today()),
      noun,
      title: `The Christmas Tree of ${SOURCES[source].your}`,
      summer: summerScene(),
      animated,
      presents: presentsOf(record),
      art: artUrls(),
    })
  );
  picture.on("click", ".ct-tier", function (e) {
    playTier(popup, this, e.target);
    showRow(popup, record, source, this.dataset.row);
  });
  picture.on("keydown", ".ct-tier", function (e) {
    if (e.key !== "Enter" && e.key !== " ") return;
    e.preventDefault();
    playTier(popup, this, null);
    showRow(popup, record, source, this.dataset.row);
  });
  picture.on("click", ".ct-star", function () {
    clickStar(popup, this);
  });
  picture.on("click", ".ct-santa", function (e) {
    clickSanta(popup, this, e);
  });
  picture.on("click", ".ct-present", function () {
    sound.run([7, 9, 12], 0, { gap: 0.06, gain: 0.12, decay: 0.7 });
    clickDoor(popup, record, source, Number(this.dataset.door));
  });
  const list = $("<ul class='ct-rows'>");
  for (const row of rows) {
    const item = $("<li>");
    const link = $(`<button class="ct-row-link"></button>`)
      .text(rowLabel(row.key, source))
      .attr("title", rowDescription(row, noun))
      .on("click", () => showRow(popup, record, source, row.key));
    item.append(
      link,
      $("<span class='ct-row-count'>").text(` ${row.lit.toLocaleString()} of ${row.total.toLocaleString()} lit`)
    );
    list.append(item);
  }
  return section.append(picture, list);
}

// --- Effects: what plays after the popup is drawn (options.fx in showRecord) --------------------------------------
// { kind: "open" } the lights climb the tree; "lit" (the first scan) a 3-2-1 first; "opened" / "swapped" / "viewed"
// a door; "done" a door's job done (a light flies from the door to its row); "notYet"; "relit" after a Re-check or
// rescan. Sound plays whether or not motion is on; the moving parts only with motion.

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** What a scan or Re-check found, as an effect: the first scan of the season, or how many lights came on. */
function scanEffect(before, after) {
  if (!before) return { kind: "lit" };
  const darkIds = (record) =>
    new Set(record.people.filter((person) => needsHelp(person.groups)).map((person) => String(person.Id)));
  const now = darkIds(after);
  const doneBefore = new Set((before.doors || []).filter((door) => door.done).map((door) => door.door));
  return {
    kind: "relit",
    lights: [...darkIds(before)].filter((id) => !now.has(id)).length,
    presents: (after.doors || []).filter((door) => door.done && !doneBefore.has(door.door)).map((door) => door.door),
    starNow: !starLit(before.doors || [], today()) && starLit(after.doors || [], today()),
    from: Number(summarize(before.rows, before.people).percentLit),
  };
}

/** The lit baubles on the tree now, by row: { rowKey: Set of bauble numbers }. */
function litBaublesShown(popup) {
  const shown = {};
  popup.find(".ct-picture .ct-tier").each(function () {
    shown[this.dataset.row] = new Set([...this.querySelectorAll(".ct-lit")].map((light) => light.dataset.i));
  });
  return shown;
}

/** The bulbs lit now that weren't before, lowest on the tree first. */
function newlyLit(svg, litBefore) {
  const found = [];
  for (const tier of svg.querySelectorAll(".ct-tier")) {
    const before = litBefore[tier.dataset.row];
    if (!before) continue;
    for (const light of tier.querySelectorAll(".ct-lit")) {
      if (!before.has(light.dataset.i)) found.push(light.closest(".ct-bulb") || light);
    }
  }
  return found; // tiers are drawn bottom first
}

/** The lit bulb in the middle of a row, or null. */
function middleLit(svg, row) {
  const tier = row != null ? [...svg.querySelectorAll(".ct-tier")].find((t) => t.dataset.row === String(row)) : null;
  const lights = tier ? [...tier.querySelectorAll(".ct-bulb")] : [];
  return lights[Math.floor(lights.length / 2)] || null;
}

const at = (popup, element) => fx.centreOf(popup[0], element);

/**
 * The lights coming on, bottom of the tree to the top, then the star: a rising run of bells, and with motion each
 * bulb switching on in turn. Returns the seconds until it's over.
 */
function lightsClimb(svg, moving, { start = 0.1, gap = 0.1, gain = 0.12 } = {}) {
  if (!svg) return 0;
  const tiers = [...svg.querySelectorAll(".ct-tier")];
  const count = tiers.length;
  for (const tier of tiers) {
    const order = count - 1 - Number(tier.dataset.tier);
    const middle = (tier.querySelectorAll("[data-i]").length - 1) / 2;
    for (const bulb of tier.querySelectorAll(".ct-bulb")) {
      const delay = start + order * gap + Math.abs(Number(bulb.dataset.i) - middle) * 0.03;
      bulb.style.setProperty("--ct-on", `${delay.toFixed(2)}s`);
    }
  }
  const starAt = start + count * gap + 0.15;
  svg.style.setProperty("--ct-star-on", `${starAt.toFixed(2)}s`);
  if (moving) {
    svg.classList.add("ct-switching-on");
    setTimeout(() => svg.classList.remove("ct-switching-on"), (starAt + 1.4) * 1000);
  }
  const steps = Array.from({ length: count }, (_, k) => Math.round((k * 9) / Math.max(count - 1, 1)));
  sound.run(steps, start, { gap, gain });
  if (svg.querySelector(".ct-star-lit")) sound.bell(sound.scaleNote(12), starAt, { gain: gain * 1.8, decay: 2 });
  return starAt + 0.8;
}

/** The star lights: a burst of gold, confetti, Jingle Bells and a message. */
function starShines(popup, svg, moving) {
  sound.jingleBells();
  if (!moving) return;
  svg.classList.remove("ct-star-waiting");
  svg.style.setProperty("--ct-star-on", "0s");
  svg.classList.add("ct-star-burst");
  const star = svg.querySelector(".ct-star");
  if (star) {
    const { x, y } = at(popup, star);
    fx.burst(popup[0], x, y, { count: 30, spread: 110 });
  }
  fx.confetti(popup[0]);
  fx.toast(popup[0], "🌟 The star is shining! Every door so far is done.", {
    near: popup.find(".ct-picture")[0],
    ms: 3600,
  });
}

/** Every light on the list is on. */
function allLit(popup, moving) {
  sound.jingleBells(0.3);
  if (!moving) return;
  fx.confetti(popup[0], { count: 110, duration: 3200 });
  fx.toast(popup[0], "🎄 Every light is on! Merry Christmas!", { near: popup.find(".ct-picture")[0], ms: 4000 });
}

function countScore(popup, from, delay = 0, ms = 1000) {
  const score = popup.find(".ct-score strong")[0];
  const text = score?.textContent.replace(/% lit$/, "");
  if (!score || !text || Number.isNaN(Number(from))) return;
  score.textContent = `${from}% lit`;
  setTimeout(() => fx.countUp(score, from, Number(text), text, ms), delay * 1000);
}

/** The first scan of the season: 3, 2, 1, and the tree lights up. */
async function firstLighting(popup, svg, moving) {
  const picture = popup.find(".ct-picture")[0];
  if (!moving || !picture) {
    sound.sleighBells(0, { shakes: 3, gain: 0.4 });
    lightsClimb(svg, false, { start: 0.3, gap: 0.14, gain: 0.18 });
    return;
  }
  const step = 0.75;
  const start = 3 * step + 0.15;
  const climb = lightsClimb(svg, true, { start, gap: 0.16, gain: 0.18 });
  countScore(popup, 0, start, climb * 1000 - start * 1000);
  await fx.countdown(popup[0], picture, (n) => sound.tick(n), { step: step * 1000 });
  sound.whoosh(0, { length: 0.5, gain: 0.2 });
  sound.sleighBells(0.05, { shakes: 3, gain: 0.4 });
  const { x, y } = at(popup, picture);
  fx.burst(popup[0], x, y, { count: 24, spread: 120 });
  await wait((climb - start) * 1000);
  if (!svg.isConnected) return;
  sound.success();
  moment(popup, "santa");
  moment(popup, "flurry");
}

/** A door's job is done: a light flies from the door to its row on the tree, and the bauble there blooms. */
const presentFor = (svg, number) => svg?.querySelector(`.ct-present[data-door="${number}"]`);

/**
 * The presents for these doors drop in under the tree, one after another, from `delay` seconds: each lands with a
 * soft thump and a bell (the sound plays with motion off too).
 */
function dropPresents(svg, numbers, moving, delay = 0) {
  (numbers || []).forEach((number, i) => {
    const start = delay + i * 0.2;
    const lands = start + 0.45; // 60% of the 0.75s drop (christmas_tree.css)
    sound.knock(lands, { frequency: 110, gain: 0.3 });
    sound.bell(sound.scaleNote(12 + (i % 5)), lands, { gain: 0.08, decay: 0.6 });
    const gift = presentFor(svg, number);
    if (!gift) return;
    gift.classList.remove("ct-present-waiting");
    if (!moving) return;
    gift.style.setProperty("--ct-drop", `${start.toFixed(2)}s`);
    gift.classList.add("ct-present-drop");
  });
}

async function celebrateDone(popup, svg, effect, litBefore, moving) {
  const door = popup.find(`.ct-door[data-door="${effect.door}"]`)[0];
  const fresh = svg ? newlyLit(svg, litBefore) : [];
  const target = fresh[0] || (svg && middleLit(svg, effect.row)) || svg?.querySelector(".ct-star");
  if (!moving || !door || !target) {
    sound.success();
    dropPresents(svg, effect.present === false ? [] : [effect.door], false, 0.3);
    if (effect.starNow) setTimeout(() => sound.jingleBells(), 700);
    return;
  }
  fresh.forEach((bulb) => bulb.classList.add("ct-waiting"));
  if (effect.present !== false) presentFor(svg, effect.door)?.classList.add("ct-present-waiting");
  if (effect.starNow) svg.classList.add("ct-star-waiting");
  const { x, y } = at(popup, door);
  fx.burst(popup[0], x, y, { count: 12, spread: 44 });
  sound.lightFlies(0, 0.9);
  await fx.flyLight(popup[0], door, target, { duration: 900 });
  if (!svg.isConnected) return;
  for (const bulb of fresh.length ? fresh : [target]) {
    bulb.classList.remove("ct-waiting");
    bulb.classList.add("ct-bloom");
  }
  const landed = at(popup, target);
  fx.burst(popup[0], landed.x, landed.y, { count: 18, spread: 60 });
  sound.success();
  countScore(popup, effect.from, 0, 900);
  dropPresents(svg, effect.present === false ? [] : [effect.door], true, 0.35);
  if (effect.starNow) {
    await wait(900);
    if (svg.isConnected) starShines(popup, svg, true);
  }
}

/** After a Re-check or rescan: the lights that came on bloom, lowest first, each with a bell. */
async function celebrateRelit(popup, svg, effect, litBefore, moving) {
  const picture = popup.find(".ct-picture")[0];
  if (!effect.lights) {
    sound.notYet();
    if (moving) fx.toast(popup[0], "No new lights this time.", { near: picture, ms: 2400 });
    dropPresents(svg, effect.presents, moving, 0.4);
    return;
  }
  const fresh = svg ? newlyLit(svg, litBefore) : [];
  sound.sleighBells(0, { shakes: 2, gain: 0.35 });
  if (moving) {
    const lights = effect.lights === 1 ? "1 light came on" : `${effect.lights.toLocaleString()} lights came on`;
    fx.toast(popup[0], `✨ ${lights}!`, { near: picture, ms: 3000 });
    countScore(popup, effect.from, 0.2, 1200);
    fresh.forEach((bulb) => bulb.classList.add("ct-waiting"));
  }
  const gap = Math.min(0.15, 1.5 / Math.max(fresh.length, 1));
  fresh.forEach((bulb, i) => {
    sound.bell(sound.scaleNote(2 + (i % 10)), 0.2 + i * gap, { gain: 0.16 });
    if (!moving) return;
    setTimeout(() => {
      if (!bulb.isConnected) return;
      bulb.classList.remove("ct-waiting");
      bulb.classList.add("ct-bloom");
      const { x, y } = at(popup, bulb);
      fx.burst(popup[0], x, y, { count: 8, spread: 30 });
    }, (0.2 + i * gap) * 1000);
  });
  if (!fresh.length) sound.success(0.2);
  dropPresents(svg, effect.presents, moving, 0.4 + fresh.length * gap);
  if (effect.starNow) {
    if (moving) svg?.classList.add("ct-star-waiting");
    await wait((0.6 + fresh.length * gap) * 1000);
    if (svg?.isConnected) starShines(popup, svg, moving);
  }
}

/** Plays an effect on the popup as just drawn. */
function play(popup, effect, litBefore) {
  const svg = popup.find(".ct-picture svg")[0];
  const moving = motionOn() && Boolean(svg?.classList.contains("ct-animated"));
  const view = popup.data("view");
  const everyLightOn = view && !summarize(view.record.rows, view.record.people).dark;
  switch (effect.kind) {
    case "open": {
      sound.sleighBells(0, { gain: 0.25 });
      const climb = lightsClimb(svg, moving, { start: 0.15, gap: 0.09, gain: 0.1 });
      if (moving) setTimeout(() => moment(popup, "santa"), climb * 1000);
      return;
    }
    case "lit":
      return firstLighting(popup, svg, moving);
    case "opened": {
      sound.doorOpens();
      const door = popup.find(`.ct-door[data-door="${effect.door}"]`)[0];
      if (moving && door) {
        setTimeout(() => {
          if (!door.isConnected) return;
          const { x, y } = at(popup, door);
          fx.burst(popup[0], x, y, { count: 14, spread: 50 });
        }, 550);
      }
      if (effect.door === CHRISTMAS_DOOR) {
        sound.jingleBells(0.7);
        if (moving) setTimeout(() => fx.confetti(popup[0]), 700);
      }
      // A door done as it opens (Christmas Day's present, a Christmas folk relative) puts its present straight under
      if (view?.record.doors.find((d) => d.door === effect.door)?.done) dropPresents(svg, [effect.door], moving, 0.6);
      return;
    }
    case "swapped":
      return sound.shuffle();
    case "viewed":
      return sound.bell(sound.scaleNote(10), 0, { gain: 0.08, decay: 0.5 });
    case "notYet":
      sound.notYet();
      if (moving) fx.shake(popup.find(".ct-door-panel")[0]);
      return;
    case "done":
      return celebrateDone(popup, svg, effect, litBefore, moving).then(() => {
        if (everyLightOn && !effect.starNow) allLit(popup, moving);
      });
    case "relit":
      return celebrateRelit(popup, svg, effect, litBefore, moving).then(() => {
        if (everyLightOn && effect.lights && !effect.starNow) allLit(popup, moving);
      });
    default:
  }
}

function showRecord(popup, record, source, options = {}) {
  const { label, is, people: noun, rescan } = SOURCES[source];
  const { dark, total, percentLit } = summarize(record.rows, record.people);
  const litBefore = litBaublesShown(popup);
  fx.clearEffects(popup[0]);
  popup.data("view", { record, source, options: { door: options.door, note: options.note } });
  const container = body(popup);

  let status = `Scanned ${timeAgo(record.scannedAt)}: ${total.toLocaleString()} ${noun}`;
  status += record.generations ? `, back ${record.generations} generation${record.generations == 1 ? "" : "s"}.` : ".";
  if (record.checkedAt > record.scannedAt) status += ` Re-checked ${timeAgo(record.checkedAt)}.`;
  container.append($("<p class='ct-status'>").text(status));
  // The CC7 count includes relatives WikiTree won't name to the member (Help:Connection_Counts). Said only for a big gap.
  if (record.cc7Total && record.cc7Total - total > Math.max(5, record.cc7Total / 100)) {
    container.append(
      $("<p class='ct-status'>").text(
        `WikiTree sent ${total.toLocaleString()} of the ${record.cc7Total.toLocaleString()} people in your CC7. ` +
          "It counts some relatives whose names it keeps private, so Christmas Tree can't check them."
      )
    );
  }

  // getPeople stops at about 10,000 ancestors (seasonal_fetch.js), leaving out the oldest generations
  if (source === "ancestors" && total >= 10000 && record.generations < ANCESTOR_GENERATIONS) {
    container.append(
      $("<p class='ct-status'>").text(
        `WikiTree sends about 10,000 ancestors at most, so the tree stops at generation ${record.generations}.`
      )
    );
  }
  if (source === "ancestors" && !total) {
    container.append(
      $("<p class='ct-status'>").text("No ancestors yet: add your parents to your profile, and the tree will grow.")
    );
  }

  const score = $("<p class='ct-score'>");
  if (dark) {
    score.append(
      `${label} ${is} `,
      $("<strong>").text(`${percentLit}% lit`),
      `: ${dark.toLocaleString()} light${dark == 1 ? "" : "s"} still out.`
    );
  } else {
    score.text(`Every light is on. ${label} ${is} 100% lit!`);
  }
  container.append(score);
  const nice = record.nice || [];
  if (nice.length) {
    container.append(
      $("<p class='ct-nice-line'>").text(
        `🎅 ${nice.length.toLocaleString()} on Santa's Nice List: put right this season. Thank you!`
      )
    );
  }

  const actions = $("<p class='ct-actions'>");
  const recheck = button("Re-check", "Look again at just the profiles that need help, to see which are now lit", () =>
    run(popup, "recheck", source)
  );
  if (!record.people.length) recheck.prop("disabled", true);
  actions.append(
    recheck,
    button("Full rescan", rescan, () => run(popup, "scan", source)),
    button("Save picture", "Save the tree as a picture (PNG), to share", () => savePicture(record, source))
  );
  container.append(actions);

  container.append(
    $("<div class='ct-main'>").append(treeSection(popup, record, source), doorsSection(popup, record, source, options)),
    $("<div class='ct-row-people'>")
  );

  container.append(
    groupSection(
      "🎅",
      "Santa's Nice List",
      "Profiles put right this season, by you or anyone else: each one that needed help and doesn't now.",
      nice,
      { nice: true, source }
    )
  );
  const keys = groupsFor(source);
  for (const group of GROUPS.filter(({ key }) => keys.includes(key))) {
    const people = record.people.filter((person) => person.groups.includes(group.key));
    const meaning = group.scored ? group.meaning : `${group.meaning} Not counted as needing help.`;
    container.append(groupSection(group.icon, group.title, meaning, people, { source }));
  }
  if (options.door) container.find(".ct-door-panel")[0]?.scrollIntoView({ block: "nearest" });
  if (options.fx) play(popup, options.fx, litBefore);
}

/** "scan" reads the whole list ("cc7", "watchlist" or "ancestors"); "recheck" reads just the kept profiles. */
async function run(popup, action, source) {
  const userNumId = getUserNumId();
  if (busy || !userNumId) return;
  busy = true;
  selectSource(popup, source);
  popup.find(".ct-source").prop("disabled", true);
  try {
    WikiTreeAPI.clearCachedApiLoginStatus(userNumId); // they may have logged in or out elsewhere
    if (!(await isLoggedIntoAPI(userNumId))) {
      showLogin(popup, action, source);
      return;
    }
    const season = seasonOf(today());
    const before = await loadRecord(userNumId, source);
    const thisYear = today().getFullYear();
    const now = Date.now();
    let record;
    if (action === "recheck" && before?.people.length) {
      showWorking(popup, `Checking on ${before.people.length.toLocaleString()} ${SOURCES[source].people}…`);
      const fresh = await fetchByIds(before.people.map((person) => person.Id));
      const { people } = recheckChristmas(before.people, fresh, thisYear, source, userNumId);
      record = {
        ...before,
        people,
        doors: checkDoors(before.doors || [], people, fresh),
        nice: mergeNiceList(before.nice, putRight(before.people, fresh, thisYear, source), people),
        checkedAt: now,
      };
    } else {
      const cc7Total = source === "cc7" ? getCC7Total() : null;
      const { gathering } = SOURCES[source];
      showWorking(popup, gathering);
      const onProgress = (count, total) => {
        const of = total ? ` of ${total.toLocaleString()}` : "";
        popup.find(".ct-working").text(`${gathering} ${count.toLocaleString()}${of}`);
      };
      const read =
        source === "cc7"
          ? await fetchCC7(userNumId, (count) => onProgress(count, cc7Total))
          : source === "ancestors"
          ? await fetchAncestors(userNumId, (count) => onProgress(count))
          : await fetchWatchlist(onProgress);
      const { rows, people } = christmasFromScan(read, thisYear, source, userNumId);
      // How far back the ancestors go: the furthest generation sent
      const generations =
        source === "ancestors" ? Math.max(0, ...read.map((person) => Number(person.Meta?.Degrees) || 0)) : null;
      record = {
        season,
        scannedAt: now,
        checkedAt: now,
        looksFor: groupsFor(source),
        cc7Total,
        generations,
        rows,
        people,
        doors: checkDoors(before?.doors || [], people, read),
        nice: mergeNiceList(before?.nice, putRight(before?.people, read, thisYear, source), people),
      };
    }
    await saveRecord(userNumId, record, source);
    showRecord(popup, record, source, { fx: scanEffect(before, record) });
  } catch (error) {
    console.error("Christmas Tree:", error);
    showError(popup, error, source);
  } finally {
    busy = false;
    popup.find(".ct-source").prop("disabled", false);
  }
}

/** Opens the popup on this list (the one last looked at, if not given), and runs the action if there is one. */
async function openChristmasTree(action, source = lastSource()) {
  const userNumId = getUserNumId();
  if (!userNumId) return;
  watchSettings();
  await loadSettings();
  let popup = $(`#${POPUP_ID}`);
  if (popup.length) {
    popup.trigger("click"); // the click handler for .wbe-popup brings it to the front
    if (!action) return;
  } else {
    popup = createPopup();
  }
  if (action) return run(popup, action, source);
  return showSource(popup, source);
}

function addMenuItem() {
  $("li a.dropdown-item[href='/wiki/Special:BrowseRS']").each(function () {
    const item = $(
      `<li><a href="#n" class="dropdown-item christmasTreeMenuItem" title="Your CC7, watchlist or ancestors as a Christmas tree, with an Advent door a day">🎄 Christmas Tree</a></li>`
    );
    item.insertBefore($(this).parent());
    item.on("click", (e) => {
      e.preventDefault();
      openChristmasTree();
    });
  });
}

shouldInitializeFeature("christmasTree").then((enabled) => {
  if (!enabled || !getUserNumId()) return;
  oncePerTab(() => {
    addMenuItem();
    const pending = takeRunAfterLogin();
    if (pending && pageHadAuthcode()) openChristmasTree(pending.action, pending.source);
  });
});
