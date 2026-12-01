// Shared pieces for Genie's d3 charts (fan chart, descendant sunburst): the
// popup styles, export, tooltip escaping, text contrast and profile links.

import $ from "jquery";
import { color as d3color } from "d3-color";
import { mainDomain } from "../../core/pageType";
import { escapeText, fullName, personNameText, yearOf } from "./chat_text_utils";
import { CHART_MENU_GROUPS, CHART_SHORTCUTS } from "./chat_chart_shortcuts";
import { isTourRunning } from "../../core/tour/tour_ui";

export { escapeText, fullName, personNameText, yearOf };

export function textColourFor(fill) {
  const c = d3color(fill);
  if (!c) return "#222";
  const { r, g, b } = c.rgb();
  return 0.299 * r + 0.587 * g + 0.114 * b > 150 ? "#1d1d1f" : "#ffffff";
}

/** An absolute URL on the WikiTree site for a site path such as "/photo.php/…". */
export function siteUrl(path) {
  return /^https?:/i.test(path) ? path : `https://${mainDomain}${path.startsWith("/") ? "" : "/"}${path}`;
}

export function profileUrl(wtid) {
  return `https://${mainDomain}/wiki/${encodeURIComponent(wtid)}`;
}

export function lifeYears(person) {
  const birth = yearOf(person?.birth);
  const death = yearOf(person?.death);
  if (!birth && !death) return "";
  return `${birth || "?"}–${death || ""}`;
}

// core/common's setHighestZIndex needs chrome at import time, which breaks the
// chat tests that import the charts; WBE popups are the only rivals here.
export function raiseAboveOtherPopups(popup) {
  raisePopupNow(popup);
  // A chart opened from a button in Genie: the same click then reaches core's
  // ".wbe-popup" click handler, which lifts Genie back over the new chart (live,
  // 2026-10-04: Lifespans opened hidden behind Genie). Raise it again after that.
  setTimeout(() => {
    if (popup.isConnected) raisePopupNow(popup);
  }, 0);
}

function raisePopupNow(popup) {
  // chat.css gives .wbe-popup "z-index: 99990 !important", so the inline value must be important too.
  // Genie's own popup can sit just under the browser's ceiling; when there's no room above it,
  // renumber the open popups below the ceiling (keeping their order), as core setHighestZIndex does.
  const CEILING = 2147483647;
  const zOf = (el) => Number(getComputedStyle(el).zIndex) || 0;
  const others = [...document.querySelectorAll(".wbe-popup, .chat-popup, #wbe-chat-container")].filter((el) => el !== popup);
  const highest = others.reduce((max, el) => Math.max(max, zOf(el)), 1000);
  if (highest < CEILING) {
    popup.style.setProperty("z-index", String(highest + 1), "important");
    return;
  }
  others
    .sort((a, b) => zOf(a) - zOf(b))
    .forEach((el, index) => el.style.setProperty("z-index", String(CEILING - others.length + index), "important"));
  popup.style.setProperty("z-index", String(CEILING), "important");
}

/**
 * Full screen for a chart popup: it fills the window (which always works), and asks the
 * browser for real full screen too (which some pages and frames refuse). Esc or the
 * button again leaves either. Genie's tour only fills the window: real full screen would take
 * over the viewer's screen unasked (Chrome lets the extension do it without a click), and Esc
 * would then be the browser's, not the tour's.
 */
export function toggleChartFullScreen(popup) {
  const leave = () => {
    popup.classList.remove("wbe-chart-full");
    document.removeEventListener("keydown", onKey, true);
    document.removeEventListener("fullscreenchange", onChange);
    if (document.fullscreenElement === popup) document.exitFullscreen?.().catch(() => {});
  };
  const onKey = (event) => {
    if (event.key === "Escape") leave();
  };
  const onChange = () => {
    if (document.fullscreenElement !== popup) leave();
  };
  if (popup.classList.contains("wbe-chart-full")) {
    popup._wbeLeaveFullScreen?.();
    return;
  }
  popup.classList.add("wbe-chart-full");
  popup._wbeLeaveFullScreen = leave;
  document.addEventListener("keydown", onKey, true);
  document.addEventListener("fullscreenchange", onChange);
  if (isTourRunning()) return;
  try {
    popup.requestFullscreen?.()?.catch(() => {});
  } catch (error) {
    // Filling the window is enough.
  }
}

// Opens a chart through Genie's box, as its chart buttons do ((key, wtid) → void); set by chat.js.
let chartMenuHandler = null;
export function setChartMenuHandler(handler) {
  chartMenuHandler = typeof handler === "function" ? handler : null;
}

/**
 * One "Charts ▾" menu in the header (2026-10-11), in place of a row of links to other charts
 * that differed from chart to chart. options.links: [{key, label, title, open(key)}], the
 * charts this one used to link to. chartLinkClick opens the menu for the person at the centre.
 */
export function chartLinkButtons(links) {
  // (with Genie's box there every chart can be reached, links or none: the relationship chart has none; user, 2026-10-14)
  if (!(links || []).length && !chartMenuHandler) return "";
  return `<button type="button" class="small wbe-chart-link wbe-chart-menu-button" data-link="menu" aria-haspopup="menu" aria-expanded="false" title="Another chart for the person at the centre">Charts ▾</button>`;
}

/**
 * The "Biological parents" switches, one per person in the chart with a birth parent recorded
 * (choices: [{id, name, on}], from fanBirthParentChoices). The fan chart had them first; the
 * charts drawn from the same ancestors have them too (Patty LaPlante, 2026-10-19: "In the
 * Relationship, Lifespan … charts I am not finding that option"). "" for nobody.
 */
export function birthParentSwitchesHtml(choices) {
  if (!(choices || []).length) return "";
  return `<span title="On WikiTree as BioFather and BioMother, where someone was raised by other parents">Biological parents:</span>${choices
    .map(
      (choice) =>
        `<label title="${escapeText(choice.on ? `Showing ${choice.name} with their biological parents. Untick for the parents who raised them.` : `Show ${choice.name} with their biological parents instead of the parents who raised them`)}"><input type="checkbox" data-bio="${choice.id}"${choice.on ? " checked" : ""}> ${escapeText(choice.name)}</label>`
    )
    .join("")}`;
}

/** A toolbar row of those switches (hidden for nobody); birthParents: {choices, onChange(id, on)}. */
export function birthParentRowHtml(birthParents) {
  const html = birthParentSwitchesHtml(birthParents?.choices);
  return `<div class="wbe-chart-toolbar wbe-chart-bio"${html ? "" : " hidden"}>${html}</div>`;
}

/**
 * The row for a chart that has no place of its own for it: under its first toolbar (or its header).
 * birthParents: {choices, onChange(id, on)}; the redraw opens the chart again where this one is.
 */
export function addBirthParentRow(popup, birthParents) {
  if (!birthParents?.choices?.length || popup.querySelector(".wbe-chart-bio")) return;
  const anchor = popup.querySelector(".wbe-chart-toolbar") || popup.querySelector(".chat-popup-header");
  if (!anchor) return;
  anchor.insertAdjacentHTML("afterend", birthParentRowHtml(birthParents));
  wireBirthParentRow(popup, birthParents);
}

/** Calls birthParents.onChange(id, on) when a switch in the popup's row is ticked or unticked. */
export function wireBirthParentRow(popup, birthParents) {
  popup.querySelector(".wbe-chart-bio")?.addEventListener("change", (event) => {
    const id = Number(event.target?.dataset?.bio);
    if (id) birthParents?.onChange?.(id, event.target.checked);
  });
}

/** The menu's groups: every chart Genie's box can open, plus the ones this chart links to. */
export function chartMenuGroups(links, { viaGenie = Boolean(chartMenuHandler) } = {}) {
  return CHART_MENU_GROUPS.map((group) => ({
    label: group.label,
    items: group.keys
      .map((key) => {
        const shortcut = CHART_SHORTCUTS.find((chart) => chart.key === key);
        const link = (links || []).find((item) => item?.key === key);
        if (viaGenie && shortcut) return { key, label: shortcut.label, title: shortcut.title, viaGenie: true };
        if (link) return { key, label: MENU_LABELS[key] || link.label, title: link.title || link.label, link };
        return null;
      })
      .filter(Boolean),
  })).filter((group) => group.items.length);
}
const MENU_LABELS = { desclives: "Descendants' lifespans", lifeline: "Life line", familysize: "Family sizes", timeline: "Close family", descmap: "Descendants' map" };

function closeChartMenu(popup) {
  popup?.querySelector?.(".wbe-chart-menu")?.remove();
  popup?.querySelectorAll?.(".wbe-chart-menu-button").forEach((button) => button.setAttribute("aria-expanded", "false"));
}

function openChartFromMenu(popup, item, key) {
  closeChartMenu(popup);
  popup._wbeLeaveFullScreen?.(); // (a full-screen chart would hide the new one)
  Promise.resolve()
    .then(() => {
      // (through Genie's box when it's there; otherwise straight to the chart, if this one links to it)
      if (item.viaGenie && chartMenuHandler?.(item.key, key)) return null;
      const link = item.link || (popup._wbeChartLinks || []).find((other) => other?.key === item.key);
      return link?.open(key);
    })
    .catch((error) => console.warn(`wbe: ${item.label} failed`, error));
}

// A child of the chart window, not of the page: Genie's click handler buries overlays on <body>.
function toggleChartMenu(popup, button, links, key) {
  if (popup.querySelector(".wbe-chart-menu")) {
    closeChartMenu(popup);
    return;
  }
  popup._wbeChartLinks = links;
  const groups = chartMenuGroups(links);
  const menu = document.createElement("div");
  menu.className = "wbe-chart-menu";
  menu.setAttribute("role", "menu");
  menu.innerHTML = groups
    .map(
      (group, g) =>
        `<div class="wbe-chart-menu-group"><div class="wbe-chart-menu-heading">${escapeText(group.label)}</div>${group.items
          .map(
            (item, i) =>
              `<button type="button" role="menuitem" data-menu-item="${g}:${i}" title="${escapeText(item.title)}">${escapeText(item.label)}</button>`
          )
          .join("")}</div>`
    )
    .join("");
  const popupRect = popup.getBoundingClientRect();
  const rect = button.getBoundingClientRect();
  menu.style.top = `${Math.round(rect.bottom - popupRect.top + 4)}px`;
  menu.style.left = `${Math.max(8, Math.round(rect.left - popupRect.left))}px`;
  menu.addEventListener("click", (event) => {
    event.stopPropagation(); // (the chart's own click handler never sees menu clicks)
    const [g, i] = String(event.target.closest("[data-menu-item]")?.dataset.menuItem || "").split(":").map(Number);
    const item = groups[g]?.items[i];
    if (item) openChartFromMenu(popup, item, key);
  });
  menu.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      event.stopPropagation();
      closeChartMenu(popup);
      button.focus();
    }
  });
  popup.appendChild(menu);
  button.setAttribute("aria-expanded", "true");
  menu.querySelector("button")?.focus();
  const outside = (event) => {
    if (!popup.contains(menu)) return document.removeEventListener("pointerdown", outside, true);
    if (menu.contains(event.target) || button.contains(event.target)) return;
    closeChartMenu(popup);
    document.removeEventListener("pointerdown", outside, true);
  };
  document.addEventListener("pointerdown", outside, true);
}

export function chartLinkClick(popup, button, links, key) {
  if (button?.dataset?.link === "menu") {
    if (!key) return false;
    toggleChartMenu(popup, button, links, key);
    return true;
  }
  const link = (links || [])[Number(button?.dataset?.link)];
  if (!link || !key) return false;
  popup._wbeLeaveFullScreen?.();
  Promise.resolve()
    .then(() => link.open(key))
    .catch((error) => console.warn(`wbe: ${link.label} failed`, error));
  return true;
}

/**
 * A new chart window takes the place of the one open (the user, 2026-10-15: one chart at a
 * time, choosing a chart uses the same window). Any other chart closes; the new one opens
 * where it was, at its size (and smaller-window setting), or centred when none was open.
 */
// Every window in the Back/Forward history: the charts, and the Connections Path (ui.js).
const CHART_WINDOW_SELECTOR = ".wbe-chart-popup, .wbe-chart-window";

/**
 * The windows already open close, except the newest, which waits behind a Back button (the user,
 * 2026-10-17), unless it's the same chart redrawn (more generations, another person). Returns it.
 */
function replaceOpenCharts(popup) {
  const others = [...document.querySelectorAll(CHART_WINDOW_SELECTOR)].filter((other) => other !== popup);
  const previous = others[others.length - 1];
  others.forEach((other) => (other === previous && other.id !== popup.id && other._wbeCloseChart ? stashChart(other) : closeOnly(other)));
  return previous;
}

/**
 * A window that isn't made by createChartPopup (the Connections Path) joins Back/Forward: it needs
 * `_wbeCloseChart`, and the class, and a `.chat-popup-header` for the buttons. Its × should call closeChartPopup.
 */
export function joinChartHistory(popup) {
  injectChartStyles();
  popup.classList.add("wbe-chart-window");
  replaceOpenCharts(popup);
  updateChartNav(popup);
}

export function placeNewChart(popup) {
  // (where a chart was, a chart goes, its style kept though it's closed or set aside; the Connections Path keeps its own size)
  const last = replaceOpenCharts(popup);
  const previous = last?.classList.contains("wbe-chart-popup") ? last : null;
  const place = previous
    ? { left: previous.style.left, top: previous.style.top, width: previous.style.width, height: previous.style.height, small: previous.classList.contains("wbe-chart-small") }
    : null;
  if (place?.small) popup.classList.add("wbe-chart-small");
  centrePopup(popup);
  // (centred again once drawn, in mountChartPopup, since drawing can change its size)
  popup._wbeCentreWhenDrawn = !(place?.left && place?.top);
  if (place?.left && place?.top) {
    popup.style.left = place.left;
    popup.style.top = place.top;
    if (place.width) popup.style.width = place.width;
    if (place.height) popup.style.height = place.height;
  }
}

export function centrePopup(popup) {
  popup.style.position = "fixed";
  const rect = popup.getBoundingClientRect();
  popup.style.left = `${Math.max(8, Math.round((window.innerWidth - rect.width) / 2))}px`;
  popup.style.top = `${Math.max(8, Math.round((window.innerHeight - rect.height) / 2))}px`;
}

/**
 * Shortens an SVG text (with "…") until it is no wider than maxWidth, measured as drawn: a count of
 * characters can't tell "Wm" from "il" (the user, 2026-10-17: a panel heading ran out of its box).
 */
export function fitSvgText(selection, maxWidth) {
  const node = selection?.node?.();
  if (!node?.getComputedTextLength) return selection;
  const full = String(node.textContent || "");
  let keep = full.length;
  while (keep > 1 && node.getComputedTextLength() > maxWidth) {
    keep -= 1;
    node.textContent = `${full.slice(0, keep).trimEnd()}…`;
  }
  return selection;
}

export function truncate(text, maxChars) {
  const value = String(text || "");
  if (maxChars < 2) return "";
  return value.length > maxChars ? `${value.slice(0, Math.max(1, maxChars - 1))}…` : value;
}

/**
 * A hover tip that a click pins, as the migration map and origins chart do: a tip that ends "…and N more" can then
 * list everyone (the user, 2026-10-12: every "N more" must open). place(event) positions the tip; the next click
 * on the chart closes it.
 */
export function createPinnableTip(tip, place) {
  let pinned = false;
  const showAt = (event, html) => {
    tip.innerHTML = html;
    place(event);
    tip.style.opacity = "1";
  };
  return {
    get pinned() {
      return pinned;
    },
    show(event, html) {
      if (!pinned) showAt(event, html);
    },
    hide() {
      if (!pinned) tip.style.opacity = "0";
    },
    pin(event, html, hint = "Click the chart to close") {
      pinned = true;
      tip.classList.add("wbe-chart-tip-pinned");
      tip.style.pointerEvents = "auto";
      showAt(event, `${html}<div class="wbe-chart-tip-hint">${escapeText(hint)}</div>`);
    },
    unpin() {
      if (!pinned) return false;
      pinned = false;
      tip.classList.remove("wbe-chart-tip-pinned");
      tip.style.pointerEvents = "";
      tip.style.opacity = "0";
      return true;
    },
  };
}

/** "…and 12 more · click to list them all" under a hover tip's first few; nothing when all are shown. */
export function tipMoreHint(hidden) {
  return hidden > 0 ? `<div class="wbe-chart-tip-hint">…and ${hidden} more · click to list them all</div>` : "";
}


const CHART_CSS = `
  .wbe-kin-dashboard { overflow:auto; padding:16px; }
  .wbe-kin-controls { display:flex; flex-wrap:wrap; gap:12px; align-items:center; }
  .wbe-kin-controls input[type=number] { width:58px; }
  .wbe-kin-root { background:#25422d; color:white; padding:14px; border-radius:12px; font-size:20px; font-weight:bold; margin:14px 0; }
  .wbe-kin-root small { display:block; font-size:10px; font-weight:normal; }
  .wbe-chart-popup .chat-popup-body.wbe-kin-dashboard { overflow:auto; padding:16px; display:block; }
  .wbe-kin-grid { overflow:auto; margin-top:14px; }
  .wbe-kin-matrix { border-collapse:separate; border-spacing:10px 8px; width:auto; margin:0 auto; }
  .wbe-kin-matrix th { font-size:12px; color:#666666; text-align:center; min-width:90px; max-width:100px; padding:6px; }
  .wbe-kin-matrix tbody th { min-width:85px; width:85px; }
  .wbe-kin-matrix td { vertical-align:middle; min-width:96px; width:96px; max-width:110px; padding:0; border-left:1px solid #dedecb; }
  .wbe-kin-matrix .wbe-kin-card { width:100%; margin:4px 0; }
  .wbe-kin-matrix .wbe-kin-root { margin:4px 0; text-align:center; height:80px; font-size:12px; padding:10px 6px; display:flex; flex-direction:column; justify-content:center; box-sizing:border-box; }
  .wbe-kin-card { display:flex; flex-direction:column; gap:8px; padding:9px 6px; background:var(--kin-background,#e1f0b4); color:#25422d; border:1px solid var(--kin-border,#a5d167); border-radius:12px; cursor:pointer; min-height:80px; font-size:11px; line-height:1.25; }
  .wbe-kin-card strong { font-size:16px; color:#25422d; background:white; border-radius:20px; padding:2px 14px; align-self:center; }
  .wbe-kin-card:focus-visible,.wbe-kin-card[aria-pressed=true] { outline:3px solid #25422d; outline-offset:2px; }
  .wbe-kin-list { position:fixed; z-index:2147483647; box-sizing:border-box; padding:12px; background:#f0f0eb; color:#333333; border:1px solid #dedecb; border-radius:10px; max-height:320px; overflow:auto; box-shadow:0 5px 22px #0003; }
  .wbe-kin-list[hidden] { display:none; }
  .wbe-kin-list h3 { font-size:14px; margin:0 0 8px; }
  .wbe-kin-list ul { padding:0; list-style:none; }
  .wbe-kin-list li { padding:8px; margin:4px 0; border:1px solid #dedecb; border-radius:4px; }
  .wbe-kin-list .wbe-kin-gender-male { background:#f2f1ff; }
  .wbe-kin-list .wbe-kin-gender-female { background:#ffeeee; }
  .wbe-kin-list .wbe-kin-gender-unknown { background:#eeffee; }
  .wbe-kin-list small { display:block; color:#666666; }
  .wbe-kin-event { font-size:10px; font-weight:bold; letter-spacing:.06em; text-transform:uppercase; color:#25422d; }
  .wbe-kin-note { font-size:12px; color:#666666; }
  .wbe-kin-card[aria-pressed=true] strong { background:#fcb815; }
  .wbe-kin-list a:link { color:#008000; }
  .wbe-kin-list a:visited { color:#800080; }
  /* Charts open nearly as big as the window (the user, 2026-10-11: no one in two demos pressed Full screen);
     the size button makes one the old size. */
  .wbe-chart-popup { width: calc(100vw - 48px); height: calc(100vh - 48px); max-width: none; display: flex; flex-direction: column; }
  .wbe-chart-popup.wbe-chart-small { width: min(920px, 96vw); height: min(780px, 92vh); }
  /* Full screen and size as window controls beside the ×, not text buttons among the chart's own. */
  .wbe-chart-popup .chat-popup-header [data-act="full"], .wbe-chart-popup .chat-popup-header .wbe-chart-size { position: absolute; top: 6px; width: 30px; height: 30px; min-width: 0; margin: 0; padding: 0; border: 0; border-radius: 6px; background: transparent center / 20px no-repeat; box-shadow: none; font-size: 0; color: transparent; cursor: pointer; }
  .wbe-chart-popup .chat-popup-header [data-act="full"] { right: 44px; background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23333' stroke-width='2.2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5'/%3E%3C/svg%3E"); }
  .wbe-chart-popup.wbe-chart-full .chat-popup-header [data-act="full"] { background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23333' stroke-width='2.2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5'/%3E%3C/svg%3E"); }
  .wbe-chart-popup .chat-popup-header .wbe-chart-size { right: 80px; background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23333' stroke-width='2.2' stroke-linecap='round' stroke-linejoin='round'%3E%3Crect x='9' y='4' width='11' height='11' rx='1.5'/%3E%3Cpath d='M5 9v10h10'/%3E%3C/svg%3E"); background-size: 18px; }
  .wbe-chart-popup.wbe-chart-small .chat-popup-header .wbe-chart-size { background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23333' stroke-width='2.2' stroke-linecap='round' stroke-linejoin='round'%3E%3Crect x='4' y='4' width='16' height='16' rx='1.5'/%3E%3C/svg%3E"); }
  .wbe-chart-popup.wbe-chart-full .chat-popup-header .wbe-chart-size { display: none; }
  .wbe-chart-popup .chat-popup-header [data-act="full"]:hover, .wbe-chart-popup .chat-popup-header .wbe-chart-size:hover { background-color: rgba(0,0,0,.08); }
  .wbe-chart-popup .chat-popup-header [data-act="full"]:focus-visible, .wbe-chart-popup .chat-popup-header .wbe-chart-size:focus-visible { outline: 2px solid #2f6fb3; outline-offset: 1px; }
  body.darkMode .wbe-chart-popup .chat-popup-header [data-act="full"]:not(#none) { background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23dedecb' stroke-width='2.2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5'/%3E%3C/svg%3E") !important; background-color: transparent !important; }
  body.darkMode .wbe-chart-popup.wbe-chart-full .chat-popup-header [data-act="full"]:not(#none) { background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23dedecb' stroke-width='2.2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5'/%3E%3C/svg%3E") !important; }
  body.darkMode .wbe-chart-popup .chat-popup-header .wbe-chart-size:not(#none) { background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23dedecb' stroke-width='2.2' stroke-linecap='round' stroke-linejoin='round'%3E%3Crect x='9' y='4' width='11' height='11' rx='1.5'/%3E%3Cpath d='M5 9v10h10'/%3E%3C/svg%3E") !important; background-color: transparent !important; }
  body.darkMode .wbe-chart-popup.wbe-chart-small .chat-popup-header .wbe-chart-size:not(#none) { background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23dedecb' stroke-width='2.2' stroke-linecap='round' stroke-linejoin='round'%3E%3Crect x='4' y='4' width='16' height='16' rx='1.5'/%3E%3C/svg%3E") !important; }
  /* WikiTree's .btn-secondary sets a white colour with !important. */
  .wbe-chart-popup .chat-popup-controls .wbe-chart-link, .wbe-chart-popup .chat-popup-controls .wbe-chart-link.btn { color: #25422d !important; border: 1px solid #25422d; background: #fff; }
  .wbe-chart-popup .chat-popup-controls .wbe-chart-link:hover, .wbe-chart-popup .chat-popup-controls .wbe-chart-link.btn:hover { color: #fff !important; background: #25422d; }
  .wbe-chart-menu { position: absolute; z-index: 5; display: flex; gap: 14px; flex-wrap: wrap; max-width: min(620px, calc(100% - 16px)); padding: 10px 12px; background: #fff; color: #25422d; border: 1px solid #c9d3c0; border-radius: 10px; box-shadow: 0 8px 24px rgba(0,0,0,.18); font-size: 13px; }
  .wbe-chart-menu-group { display: flex; flex-direction: column; min-width: 120px; }
  .wbe-chart-menu-heading { font-size: 11px; font-weight: bold; text-transform: uppercase; letter-spacing: .05em; color: #6b7a63; margin: 0 0 4px 6px; }
  .wbe-chart-menu button { all: unset; box-sizing: border-box; display: block; padding: 4px 6px; border-radius: 6px; cursor: pointer; color: #25422d; font: inherit; white-space: nowrap; }
  .wbe-chart-menu button:hover, .wbe-chart-menu button:focus-visible { background: #e1f0b4; outline: none; }
  body.darkMode .wbe-chart-menu:not(#none) { background: #2f3137 !important; color: #dedecb !important; border-color: #55595f !important; }
  body.darkMode .wbe-chart-menu:not(#none) div { background: transparent !important; }
  body.darkMode .wbe-chart-menu:not(#none) .wbe-chart-menu-heading { color: #a9b1bb !important; }
  body.darkMode .wbe-chart-menu:not(#none) button { color: #dedecb !important; background: transparent !important; }
  body.darkMode .wbe-chart-menu:not(#none) button:hover, body.darkMode .wbe-chart-menu:not(#none) button:focus-visible { background: #4a5a3e !important; }
  .wbe-chart-popup:fullscreen, .wbe-chart-popup.wbe-chart-full { left: 0 !important; top: 0 !important; width: 100vw !important; height: 100vh !important; max-width: none !important; max-height: none !important; border-radius: 0 !important; background: #fff; }
  /* Room for the size, full screen and × icons (absolute, at the right). */
  .wbe-chart-popup .chat-popup-header { position: relative; padding-right: 116px; }
  .wbe-chart-popup .chat-popup-header .wbe-chart-nav, .wbe-chart-window .chat-popup-header .wbe-chart-nav { display: inline-flex; gap: 4px; margin-right: 8px; flex: 0 0 auto; white-space: nowrap; }
  .wbe-chart-popup .chat-popup-header .wbe-chart-nav[hidden], .wbe-chart-popup .chat-popup-header .wbe-chart-nav button[hidden], .wbe-chart-window .chat-popup-header .wbe-chart-nav[hidden], .wbe-chart-window .chat-popup-header .wbe-chart-nav button[hidden] { display: none; }
  .wbe-chart-popup .chat-popup-header .close-popup { position: absolute; top: 6px; right: 8px; width: 30px; height: 30px; min-width: 0; margin: 0; padding: 0; border: 0; border-radius: 50%; background: transparent; box-shadow: none; color: #555; font-size: 0; cursor: pointer; }
  .wbe-chart-popup .chat-popup-header .close-popup::before, .wbe-chart-popup .chat-popup-header .close-popup::after { content: ""; position: absolute; left: 50%; top: 50%; width: 16px; height: 2px; border-radius: 1px; background: currentColor; transform: translate(-50%, -50%) rotate(45deg); }
  .wbe-chart-popup .chat-popup-header .close-popup::after { transform: translate(-50%, -50%) rotate(-45deg); }
  .wbe-chart-popup .chat-popup-header .close-popup:hover { background: rgba(0,0,0,.08); color: #000; }
  .wbe-chart-popup .chat-popup-header .close-popup:focus-visible { outline: 2px solid #2f6fb3; outline-offset: 1px; }
  .wbe-chart-popup .chat-popup-body { flex: 1; display: flex; flex-direction: column; padding: 0; overflow: hidden; position: relative; }
  .wbe-chart-toolbar { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; padding: 6px 10px; border-bottom: 1px solid rgba(0,0,0,.08); font-size: 12px; }
  .wbe-chart-toolbar .wbe-chart-mode { border: 1px solid rgba(0,0,0,.15); background: transparent; border-radius: 999px; padding: 3px 10px; cursor: pointer; font-size: 12px; color: inherit; }
  .wbe-chart-toolbar .wbe-chart-mode.active { background: #2f6fb3; border-color: #2f6fb3; color: #fff; }
  .wbe-chart-toolbar .wbe-chart-spacer { flex: 1; }
  /* An on/off switch, as Genie's "AI Off ◯ On" (chartSwitchHtml): the knob points at the word that applies. */
  .wbe-chart-switch { display: inline-flex; align-items: center; gap: 5px; margin: 0 4px; padding: 2px 4px; border: 0; background: none; font: inherit; font-size: 12px; color: inherit; cursor: pointer; user-select: none; }
  .wbe-chart-switch:focus-visible { outline: 2px solid #4caf50; outline-offset: 2px; border-radius: 4px; }
  .wbe-chart-switch .wbe-switch-label { margin-right: 3px; font-weight: 600; }
  .wbe-chart-switch .wbe-switch-state { opacity: .45; }
  .wbe-chart-switch[aria-checked="false"] .wbe-switch-off, .wbe-chart-switch[aria-checked="true"] .wbe-switch-on { opacity: 1; font-weight: 600; }
  .wbe-chart-switch[aria-checked="true"] .wbe-switch-on { color: #2e7d32; }
  .wbe-chart-switch .wbe-switch-track { position: relative; display: inline-block; flex: 0 0 auto; width: 34px; height: 18px; border-radius: 9px; background: #b0b3b8; transition: background .2s ease; }
  .wbe-chart-switch .wbe-switch-knob { position: absolute; top: 2px; left: 2px; width: 14px; height: 14px; border-radius: 50%; background: #fff; box-shadow: 0 1px 2px rgba(0,0,0,.3); transition: left .2s ease; }
  .wbe-chart-switch[aria-checked="true"] .wbe-switch-track { background: #4caf50; }
  .wbe-chart-switch[aria-checked="true"] .wbe-switch-knob { left: 18px; }
  body.darkMode .wbe-chart-switch:not(#none) { background: none !important; border: 0 !important; }
  body.darkMode .wbe-chart-switch[aria-checked="false"]:not(#none) .wbe-switch-track { background: #6b7079 !important; }
  body.darkMode .wbe-chart-switch[aria-checked="true"]:not(#none) .wbe-switch-on { color: #a5d167 !important; }
  .wbe-chart-stage { flex: 1; position: relative; min-height: 0; background: radial-gradient(ellipse at 50% 70%, rgba(47,111,179,.07), transparent 70%); }
  .wbe-chart-stage svg { width: 100%; height: 100%; display: block; cursor: grab; }
  .wbe-chart-stage svg:active { cursor: grabbing; }
  .wbe-chart-zoom { position: absolute; right: 12px; bottom: 12px; z-index: 1; display: flex; flex-direction: column; border-radius: 8px; overflow: hidden; box-shadow: 0 2px 8px rgba(0,0,0,.18); border: 1px solid rgba(0,0,0,.15); background: #fff; }
  .wbe-chart-popup .wbe-chart-zoom button { width: 34px; height: 32px; min-width: 0; margin: 0; padding: 0; border: 0; border-radius: 0; background: #fff; box-shadow: none; color: #1d2a36; font: 600 20px/1 system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif; cursor: pointer; }
  .wbe-chart-popup .wbe-chart-zoom button + button { border-top: 1px solid rgba(0,0,0,.12); }
  .wbe-chart-popup .wbe-chart-zoom button[data-act="reset"] { font-size: 11px; font-weight: 700; }
  .wbe-chart-popup .wbe-chart-zoom button:hover { background: #eef4fb; color: #0b5cad; }
  .wbe-chart-popup .wbe-chart-zoom button:focus-visible { outline: 2px solid #2f6fb3; outline-offset: -2px; }
  .wbe-chart-tip { position: absolute; pointer-events: none; background: #fffaf0; color: #2b2b2b; border: 1px solid #e3d9c3; padding: 8px 10px; border-radius: 8px; font-size: 12px; line-height: 1.4; max-width: 280px; box-shadow: 0 6px 20px rgba(60,45,20,.18); opacity: 0; transition: opacity .12s; z-index: 2; }
  .wbe-chart-tip b { font-size: 13px; }
  .wbe-chart-tip .wbe-chart-tip-rel { color: #1f5f8b; font-size: 11px; text-transform: uppercase; letter-spacing: .04em; }
  .wbe-chart-tip .wbe-chart-tip-hint { color: #7a7266; font-size: 11px; margin-top: 4px; }
  .wbe-chart-tip b, .wbe-chart-tip strong, .wbe-chart-tip em, .wbe-chart-tip i { color: inherit !important; } /* (a page rule makes b/strong/em dark grey !important) */
  /* Cream, so profile links can be WikiTree's own green (2026-10-03, the user's idea). */
  .wbe-chart-tip a, .wbe-chart-tip a:link, .wbe-chart-tip a:visited { color: #2e6b1f !important; text-decoration: underline; }
  .wbe-chart-tip a:hover, .wbe-chart-tip a:link:hover, .wbe-chart-tip a:visited:hover { color: #174a0c !important; }
  .wbe-chart-tip.wbe-chart-tip-pinned { max-height: 70%; overflow-y: auto; box-shadow: 0 0 0 2px #8fbf5a, 0 6px 20px rgba(60,45,20,.22); }
  .wbe-chart-tip .wbe-chart-tip-repeat { color: #b0185a; margin-top: 4px; }
  .wbe-chart-tip .wbe-chart-tip-dna { color: #6a3bb5; margin-top: 4px; }
  .wbe-chart-tip .wbe-chart-tip-bio { color: #2f6fb3; margin-top: 4px; }
  .wbe-chart-toolbar.wbe-fan-bio, .wbe-chart-toolbar.wbe-chart-bio { gap: 4px 12px; }
  .wbe-chart-toolbar.wbe-fan-bio[hidden], .wbe-chart-toolbar.wbe-chart-bio[hidden] { display: none; }
  .wbe-fan-bio label, .wbe-chart-bio label { display: inline-flex; align-items: center; gap: 4px; font-weight: 600; cursor: pointer; }
  .wbe-chart-tip .wbe-chart-tip-quality { color: #2f6b3a; margin-top: 4px; }
  .wbe-chart-tip .wbe-chart-tip-history { color: #8a5a00; margin-top: 4px; }
  .wbe-chart-stats .wbe-chart-repeats { white-space: normal; font-size: 11px; color: #c2185b; margin-top: 2px; max-width: 220px; }
  .wbe-chart-footer { display: flex; gap: 14px; align-items: flex-start; padding: 6px 10px 8px; border-top: 1px solid rgba(0,0,0,.08); font-size: 12px; position: relative; }
  .wbe-chart-footer-grip { position: absolute; left: 0; right: 0; top: -5px; height: 10px; cursor: ns-resize; touch-action: none; z-index: 2; }
  .wbe-chart-footer-grip::after { content: ""; position: absolute; left: 50%; top: 3px; width: 36px; height: 4px; margin-left: -18px; border-radius: 2px; background: rgba(0,0,0,.18); }
  .wbe-chart-footer-grip:hover::after, .wbe-chart-footer-grip.dragging::after { background: #2f6fb3; }
  .wbe-chart-popup[data-legend-height] .wbe-chart-legend { max-height: var(--wbe-legend-max) !important; overflow-y: auto; }
  .wbe-chart-legend { display: flex; flex-wrap: wrap; gap: 4px 12px; flex: 1; }
  .wbe-chart-legend span { display: inline-flex; align-items: center; gap: 5px; cursor: default; padding: 1px 4px; border-radius: 4px; }
  .wbe-chart-legend span:hover { background: rgba(0,0,0,.06); }
  .wbe-chart-legend i { width: 12px; height: 12px; border-radius: 3px; display: inline-block; }
  .wbe-chart-bars { display: flex; gap: 3px; align-items: flex-end; height: 34px; }
  .wbe-chart-bars div { width: 12px; background: rgba(0,0,0,.08); border-radius: 2px; position: relative; height: 100%; }
  .wbe-chart-bars div b { position: absolute; bottom: 0; left: 0; right: 0; background: #2f6fb3; border-radius: 2px; }
  .wbe-chart-stats { white-space: nowrap; }
  .wbe-chart-stats strong { font-size: 18px; display: block; }
  .wbe-chart-crumbs { padding: 4px 10px 0; font-size: 12px; min-height: 20px; }
  .wbe-chart-crumb { border: none; background: none; color: #2f6fb3; cursor: pointer; padding: 0; font-size: 12px; }
  .wbe-chart-crumb:disabled { color: inherit; font-weight: 600; cursor: default; }

  /* Dark Mode (darkMode.css) darkens the popups and gives every span, strong, li and small its own dark
     background and light text, !important. The charts draw for white, so their dark text is redrawn light here,
     and the light cards keep their own colours. (CSS beats SVG fill attributes; exports keep the attributes.)
     :not(#none) outweighs Dark Mode's rules. */
  body.darkMode .wbe-chart-popup .wbe-ls-text:not(#none), body.darkMode .wbe-chart-popup .wbe-cal-month:not(#none) { fill: #dedecb; }
  body.darkMode .wbe-chart-popup .wbe-ls-muted:not(#none), body.darkMode .wbe-chart-popup .wbe-cal-count:not(#none) { fill: #a9b1bb; }
  body.darkMode .wbe-chart-popup .wbe-ls-grid:not(#none) { stroke: #fff; }
  body.darkMode .wbe-chart-popup .wbe-ls-blue:not(#none) { fill: #8fbaf0; }
  body.darkMode .wbe-chart-popup .wbe-ls-gold:not(#none) { fill: #e6c170; }
  /* The links to the other charts in the header: dark green on white, which Dark Mode makes dark green on dark. */
  body.darkMode .wbe-chart-popup .chat-popup-controls .wbe-chart-link:not(#none) { color: #a5d167 !important; border: 1px solid #a5d167 !important; background: transparent !important; }
  body.darkMode .wbe-chart-popup .chat-popup-controls .wbe-chart-link:not(#none):hover { color: #25422d !important; background: #a5d167 !important; }
  body.darkMode .wbe-chart-popup .wbe-ls-fade-stop:not(#none) { stop-color: #36393f; }
  body.darkMode .wbe-chart-popup .wbe-cal-wedge[fill="#f4f6f9"]:not(#none) { fill: #42464e; }
  body.darkMode .wbe-chart-popup .wbe-cal-wedge[fill="#e9edf2"]:not(#none) { fill: #3b3e45; }
  body.darkMode .wbe-chart-popup .wbe-cal-wedge[fill="#dbe7f5"]:not(#none) { fill: #4a5a70; }
  body.darkMode .wbe-chart-popup .wbe-cal-wedge:not(#none) { stroke: #36393f; }
  body.darkMode .wbe-chart-popup .wbe-cal-ring:not(#none) { stroke: #5c626c; }
  body.darkMode .wbe-kin-matrix th:not(#none) { color: #a9b1bb !important; background: transparent !important; }
  body.darkMode .wbe-kin-matrix td:not(#none) { border-left-color: #55595f !important; }
  body.darkMode .wbe-kin-card:not(#none) { border: 1px solid var(--kin-border,#a5d167) !important; }
  body.darkMode .wbe-kin-card:not(#none) span { background: transparent !important; color: #25422d !important; }
  body.darkMode .wbe-kin-card:not(#none) strong { background: white !important; color: #25422d !important; }
  body.darkMode .wbe-kin-card[aria-pressed=true]:not(#none) strong { background: #fcb815 !important; }
  body.darkMode .wbe-kin-card:focus-visible:not(#none), body.darkMode .wbe-kin-card[aria-pressed=true]:not(#none) { outline-color: #a5d167; }
  body.darkMode .wbe-kin-root:not(#none), body.darkMode .wbe-kin-root:not(#none) small { color: white !important; }
  body.darkMode .wbe-kin-list:not(#none) { background: #2f3137 !important; color: #dedecb !important; border-color: #55595f !important; }
  body.darkMode .wbe-kin-list:not(#none) li { border-color: #55595f !important; }
  body.darkMode .wbe-kin-list:not(#none) .wbe-kin-gender-male { background: #393a4e !important; }
  body.darkMode .wbe-kin-list:not(#none) .wbe-kin-gender-female { background: #4a3a3e !important; }
  body.darkMode .wbe-kin-list:not(#none) .wbe-kin-gender-unknown { background: #384a3b !important; }
  body.darkMode .wbe-kin-list:not(#none) small, body.darkMode .wbe-kin-note:not(#none) { color: #a9b1bb !important; background: transparent !important; }
  body.darkMode .wbe-kin-list:not(#none) .wbe-kin-event { color: #a5d167 !important; background: transparent !important; }
  body.darkMode .wbe-kin-list:not(#none) a:link { color: #a5d167 !important; }
  body.darkMode .wbe-kin-list:not(#none) a:visited { color: #c9a0dc !important; }
  `;

// Double-clicking a chart's title bar toggles full screen, as a window's does (user,
// 2026-10-03). It presses the popup's own Full screen button, so each chart re-fits as usual.
let headerDoubleClickInstalled = false;
export function installHeaderDoubleClick() {
  if (headerDoubleClickInstalled) return;
  headerDoubleClickInstalled = true;
  document.addEventListener("dblclick", (event) => {
    const header = event.target?.closest?.(".chat-popup-header");
    if (!header || event.target.closest("button, a, input, select, textarea")) return;
    const button = header.closest(".chat-popup")?.querySelector('[data-act="full"], #wbe-conn-full');
    if (!button) return;
    window.getSelection?.()?.removeAllRanges(); // (the double-click selected a word of the title)
    button.click();
  });
}

// WikiTree's own button look (user, 2026-10-09) for the text buttons in the
// headers of Genie's windows and the chart windows. Not the ×, the AI switch or
// the "?" help button, which have their own. The links to the other charts
// get an outline version (injectChartStyles) to set them apart. Popups are watched as they're
// added to the page, so no window needs its markup changed. (Buttons outside the headers, such as
// Send and the results table's Export buttons, have the classes in their markup.)
const WIKITREE_BUTTON_CLASSES = ["btn", "btn-secondary", "btn-sm"];
const HEADER_BUTTONS =
  ".chat-popup-header button:not(.close-popup):not(.chat-help-button):not([role='switch']):not(.wbe-chart-size), .chat-results-header button:not(.close-popup)";
// Each chart window's header: a size button beside Full screen, and titles that name the keys.
function addWindowControls(root) {
  const headers = root.matches?.(".wbe-chart-popup .chat-popup-header")
    ? [root]
    : [...(root.querySelectorAll?.(".wbe-chart-popup .chat-popup-header") || [])];
  if (root.matches?.(".wbe-chart-popup")) headers.push(...root.querySelectorAll(":scope > .chat-popup-header"));
  for (const header of new Set(headers)) {
    const full = header.querySelector('[data-act="full"]');
    if (!full || header.querySelector(".wbe-chart-size")) continue;
    full.title = "Full screen (F, or double-click the title bar; Esc to leave)";
    full.setAttribute("aria-label", "Full screen");
    const size = document.createElement("button");
    size.type = "button";
    size.className = "wbe-chart-size";
    size.title = "Smaller window";
    size.setAttribute("aria-label", "Smaller window");
    size.textContent = "Size";
    size.addEventListener("click", (event) => {
      event.stopPropagation(); // (not a chart control)
      const popup = header.closest(".wbe-chart-popup");
      const small = popup.classList.toggle("wbe-chart-small");
      size.title = small ? "Larger window" : "Smaller window";
      size.setAttribute("aria-label", size.title);
      centrePopup(popup);
    });
    full.before(size);
  }
}

// F: full screen for the chart window on top (not while typing).
let fullScreenKeyInstalled = false;
function installFullScreenKey() {
  if (fullScreenKeyInstalled) return;
  fullScreenKeyInstalled = true;
  document.addEventListener("keydown", (event) => {
    if (event.key !== "f" && event.key !== "F") return;
    if (event.ctrlKey || event.metaKey || event.altKey || event.defaultPrevented) return;
    const target = event.target;
    if (target?.closest?.("input, textarea, select, [contenteditable=''], [contenteditable='true']")) return;
    const zOf = (el) => Number(getComputedStyle(el).zIndex) || 0;
    const charts = [...document.querySelectorAll(".wbe-chart-popup")].filter((el) => el.offsetParent || el.classList.contains("wbe-chart-full"));
    const top = charts.sort((a, b) => zOf(b) - zOf(a))[0];
    const button = top?.querySelector('.chat-popup-header [data-act="full"]');
    if (!button) return;
    event.preventDefault();
    button.click();
  });
}

export function useWikiTreeButtons(root) {
  if (!root?.querySelectorAll) return;
  addWindowControls(root);
  const buttons = (root.matches?.(HEADER_BUTTONS) ? [root] : [...root.querySelectorAll(HEADER_BUTTONS)]).filter(
    (button) => !(button.dataset.act === "full" && button.closest(".wbe-chart-popup")) // (an icon now)
  );
  buttons.forEach((button) => button.classList.add(...WIKITREE_BUTTON_CLASSES));
}
let wikiTreeButtonWatcher = null;
export function watchForWikiTreeButtons() {
  if (wikiTreeButtonWatcher || typeof MutationObserver !== "function" || !document.body) return;
  useWikiTreeButtons(document.body);
  wikiTreeButtonWatcher = new MutationObserver((mutations) => {
    // Charts add thousands of nodes at once: look at each header once per batch.
    const roots = new Set();
    for (const mutation of mutations) {
      mutation.addedNodes.forEach((node) => {
        if (node.nodeType !== 1 || node instanceof SVGElement) return;
        const header = node.closest?.(".chat-popup-header, .chat-results-header");
        if (header) roots.add(header);
        else if (node.matches?.(".wbe-popup") || node.querySelector?.(".chat-popup-header, .chat-results-header")) roots.add(node);
      });
    }
    roots.forEach(useWikiTreeButtons);
  });
  wikiTreeButtonWatcher.observe(document.body, { childList: true, subtree: true });
}

export function injectChartStyles() {
  watchForWikiTreeButtons();
  installFullScreenKey();
  installHeaderDoubleClick();
  addStyleOnce("wbe-chart-style", CHART_CSS);
}

/** Adds a <style id="`id`"> with `css` to the page, once. */
export function addStyleOnce(id, css) {
  if (document.getElementById(id)) return;
  const style = document.createElement("style");
  style.id = id;
  style.textContent = css;
  document.head.appendChild(style);
}

const viewBoxOf = (node) => String(node.getAttribute("viewBox") || "0 0 800 800").trim().split(/[\s,]+/).map(Number);

/** `colour` when it can be seen (not "transparent" or rgba(…, 0)), else "". */
function seenColour(colour) {
  const parsed = colour ? d3color(colour) : null;
  return parsed && parsed.opacity > 0 ? parsed.formatRgb() : "";
}

/**
 * The key under a chart (its .wbe-chart-legend), read off the page so a saved SVG or PNG can carry it
 * (user, 2026-12-02: the saved files were "missing the key at the bottom"). Each swatch is drawn from its
 * computed style: its colour (or a gradient's first colour), size, rounding and any border or inset ring.
 */
export function chartLegendItems(popup) {
  const legend = popup?.querySelector?.(".wbe-chart-legend");
  if (!legend) return [];
  return [...legend.children].flatMap((item) => {
    const label = item.textContent.replace(/\s+/g, " ").trim();
    if (!label || getComputedStyle(item).display === "none") return [];
    const swatch = item.querySelector("i");
    if (!swatch) return [{ label }];
    const style = getComputedStyle(swatch);
    const gradientColour = (style.backgroundImage.match(/rgba?\([^)]*\)|#[0-9a-f]{3,8}\b/i) || [])[0];
    const borderWidth = style.borderTopStyle !== "none" ? parseFloat(style.borderTopWidth) || 0 : 0;
    const ring = style.boxShadow.includes("inset") ? style.boxShadow.match(/(rgba?\([^)]*\)).*?([\d.]+)px\s+inset|inset.*?([\d.]+)px\s+(rgba?\([^)]*\))/) : null;
    const width = parseFloat(style.width) || 12;
    const height = parseFloat(style.height) || 12;
    const radius = String(style.borderRadius).includes("%") ? (Math.min(width, height) * parseFloat(style.borderRadius)) / 100 : parseFloat(style.borderRadius) || 0;
    return [
      {
        label,
        fill: seenColour(style.backgroundColor) || seenColour(gradientColour) || "none",
        stroke: borderWidth ? seenColour(style.borderTopColor) : ring ? seenColour(ring[1] || ring[4]) : "",
        strokeWidth: borderWidth || (ring ? parseFloat(ring[2] || ring[3]) || 0 : 0),
        width: Math.min(width, 24),
        height: Math.min(height, 16),
        radius: Math.min(radius, Math.min(width, height) / 2),
        opacity: parseFloat(style.opacity) || 1,
      },
    ];
  });
}

let measureContext = null;
function textWidth(text, fontSize, fontFamily) {
  if (measureContext === null) measureContext = document.createElement("canvas").getContext?.("2d") || false;
  if (!measureContext) return text.length * fontSize * 0.56;
  measureContext.font = `${fontSize}px ${fontFamily}`;
  return measureContext.measureText(text).width;
}

/** Draws `items` (from chartLegendItems) in centred rows under the chart in `node`, growing its viewBox to fit. */
function appendLegend(node, items) {
  const [x0, y0, w, h] = viewBoxOf(node);
  if (!items.length || !(w > 0) || !(h > 0)) return;
  const fontFamily = node.getAttribute("font-family") || "system-ui, -apple-system, Segoe UI, Roboto, Arial, sans-serif";
  const fontSize = Math.max(10, Math.round(w / 70));
  const unit = fontSize / 12;
  const pad = fontSize * 1.4;
  const gap = fontSize * 1.3;
  const rowHeight = fontSize * 1.8;
  const sized = items.map((item) => {
    const swatchWidth = item.width ? item.width * unit : 0;
    const textW = textWidth(item.label, fontSize, fontFamily);
    return { ...item, swatchWidth, textW, total: swatchWidth + (swatchWidth ? 6 * unit : 0) + textW };
  });
  const rows = [[]];
  let used = 0;
  sized.forEach((item) => {
    const row = rows[rows.length - 1];
    if (row.length && used + gap + item.total > w - 2 * pad) {
      rows.push([item]);
      used = item.total;
    } else {
      used += (row.length ? gap : 0) + item.total;
      row.push(item);
    }
  });
  const ns = "http://www.w3.org/2000/svg";
  const make = (tag, attrs) => {
    const el = document.createElementNS(ns, tag);
    Object.entries(attrs).forEach(([key, value]) => el.setAttribute(key, String(typeof value === "number" ? Math.round(value * 10) / 10 : value)));
    return el;
  };
  const group = make("g", { class: "wbe-saved-legend", "font-family": fontFamily, "font-size": fontSize, fill: "#333" });
  const top = y0 + h + pad / 2;
  group.appendChild(make("line", { x1: x0 + pad, x2: x0 + w - pad, y1: top, y2: top, stroke: "#e2e6ea", "stroke-width": unit }));
  rows.forEach((row, index) => {
    const rowWidth = row.reduce((sum, item) => sum + item.total, 0) + gap * (row.length - 1);
    let x = x0 + (w - rowWidth) / 2;
    const midY = top + pad / 2 + rowHeight * (index + 0.5);
    row.forEach((item) => {
      if (item.swatchWidth) {
        const height = item.height * unit;
        const inset = (item.strokeWidth || 0) * unit;
        const rect = make("rect", {
          x: x + inset / 2,
          y: midY - height / 2 + inset / 2,
          width: Math.max(item.swatchWidth - inset, 0.5),
          height: Math.max(height - inset, 0.5),
          rx: item.radius * unit,
          fill: item.fill,
        });
        if (item.stroke && inset) {
          rect.setAttribute("stroke", item.stroke);
          rect.setAttribute("stroke-width", String(Math.round(inset * 10) / 10));
        }
        if (item.opacity < 1) rect.setAttribute("opacity", item.opacity);
        group.appendChild(rect);
        x += item.swatchWidth + 6 * unit;
      }
      // (a baseline offset rather than dominant-baseline, which some SVG editors ignore)
      const text = make("text", { x, y: midY + fontSize * 0.35 });
      text.textContent = item.label;
      group.appendChild(text);
      x += item.textW + gap;
    });
  });
  node.appendChild(group);
  const newHeight = h + pad + rows.length * rowHeight;
  node.setAttribute("viewBox", `${x0} ${y0} ${w} ${newHeight}`);
  const heightAttr = node.getAttribute("height");
  if (heightAttr && /^[\d.]+(px)?$/.test(heightAttr)) node.setAttribute("height", String(Math.round((parseFloat(heightAttr) * newHeight) / h)));
}

function svgMarkup(svgNode, legend = []) {
  const node = svgNode.cloneNode(true);
  node.querySelector("g")?.removeAttribute("transform");
  node.setAttribute("style", "background:#ffffff");
  appendLegend(node, legend);
  const [, , w, h] = viewBoxOf(node);
  return { markup: new XMLSerializer().serializeToString(node), w, h };
}

function download(name, href) {
  const a = document.createElement("a");
  a.href = href;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

/** Saves `blob` as a file called `name`. */
export function downloadBlob(name, blob) {
  const url = URL.createObjectURL(blob);
  download(name, url);
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/**
 * Saves the chart as "svg" or "png" (2400px wide, white background). The first <g> is the zoom layer and is reset.
 * legend: the key to draw under it (chartLegendItems).
 */
export function saveChart(svgNode, fileBase, format, { legend = [] } = {}) {
  const { markup, w, h } = svgMarkup(svgNode, legend);
  if (format === "svg") {
    const url = URL.createObjectURL(new Blob([markup], { type: "image/svg+xml" }));
    download(`${fileBase}.svg`, url);
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    return;
  }
  const scale = 2400 / w;
  const image = new Image();
  image.onload = () => {
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(w * scale);
    canvas.height = Math.round(h * scale);
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    download(`${fileBase}.png`, canvas.toDataURL("image/png"));
  };
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(markup)}`;
}

// WikiTree serves only the thumbnails it has already made: 75px (the API's) and 300px (the profile page's, for every
// photo wider than that). Any other size is refused, 403 Forbidden: 150px failed for every photo tried (live, 2026-10-15).
const MADE_SIZES = [75, 300];

/** Thumbnail URL for a person's photo (getPeople PhotoData), at least `size` pixels wide where there is one. */
export function photoUrl(person, size = 150) {
  const data = person?.photoData;
  if (!data) return "";
  if (size <= MADE_SIZES[0] && data.url) return siteUrl(data.url);
  const made = MADE_SIZES.find((width) => width >= size) || MADE_SIZES[MADE_SIZES.length - 1];
  // (no thumbnail as wide as the original or wider: the original then; live 2026-10-11)
  if (data.path && Number(data.orig_width) > 0 && Number(data.orig_width) <= made) return siteUrl(data.path);
  if (data.dir && person.photo) return siteUrl(`${data.dir}/${person.photo}/${made}px-${person.photo}`);
  return data.url ? siteUrl(data.url) : "";
}

/** Zoom buttons in the stage's corner (user, 2026-10-14: "visible zoom controls"); each chart handles zoomin, zoomout and reset. */
export function chartZoomControls() {
  return `
      <div class="wbe-chart-zoom" role="group" aria-label="Zoom">
        <button type="button" data-act="zoomin" title="Zoom in (or scroll, pinch or double-click)" aria-label="Zoom in">+</button>
        <button type="button" data-act="zoomout" title="Zoom out (or Shift+double-click)" aria-label="Zoom out">−</button>
        <button type="button" data-act="reset" title="Back to the whole chart">Fit</button>
      </div>`;
}

/** Standard controls; action names are shared by each chart's event handlers. */
/** "Label Off ◯ On" as a switch button (role="switch"); clicks reach the popup's handler by data-act. */
export function chartSwitchHtml({ act, label, on, title = "" }) {
  return `<button type="button" class="wbe-chart-switch" role="switch" aria-checked="${on ? "true" : "false"}" data-act="${escapeText(act)}" title="${escapeText(title)}"><span class="wbe-switch-label">${escapeText(label)}</span><span class="wbe-switch-state wbe-switch-off">Off</span><span class="wbe-switch-track"><span class="wbe-switch-knob"></span></span><span class="wbe-switch-state wbe-switch-on">On</span></button>`;
}

export function chartPopupControls() {
  return `
        <button type="button" class="small" data-act="full" title="Full screen (or double-click the title bar; Esc to leave)">Full screen</button>
        <button type="button" class="small" data-act="svg" title="Save as SVG">SVG</button>
        <button type="button" class="small" data-act="png" title="Save as PNG">PNG</button>
        <button type="button" class="small close-popup" aria-label="Close" title="Close">×</button>`;
}

/**
 * Handle the shared controls (close, full screen, SVG/PNG, the Charts menu); return false
 * for a chart's own controls. svg and rootKey may be functions, read at the click (the
 * node to save, the person whose charts the menu offers).
 */
export function handleChartPopupButton(popup, button, { svg, fileBase, links, rootKey } = {}) {
  if (button.classList.contains("close-popup")) {
    closeChartPopup(popup);
    return true;
  }
  if (button.dataset.link) {
    chartLinkClick(popup, button, links, typeof rootKey === "function" ? rootKey() : rootKey);
    return true;
  }
  const action = button.dataset.act;
  if (action === "full") {
    toggleChartFullScreen(popup);
    return true;
  }
  if ((action === "svg" || action === "png") && svg) {
    const node = typeof svg === "function" ? svg() : svg;
    if (node) saveChart(node, typeof fileBase === "function" ? fileBase() : fileBase, action, { legend: chartLegendItems(popup) });
    return true;
  }
  return false;
}

/** Close and replacement share cleanup, including document fullscreen listeners. */
function closeOnly(popup) {
  if (popup._wbeCloseChart) popup._wbeCloseChart();
  else {
    popup._wbeLeaveFullScreen?.();
    $(popup).remove(); // (jQuery's, so draggable's data goes too)
  }
}

/** The × on a chart: it closes, and so do the charts waiting behind its Back and Forward buttons. */
export function closeChartPopup(popup) {
  closeOnly(popup);
  clearChartHistory();
}

// Back and Forward (the user, 2026-10-17: "I came here from the fan chart"): a chart you leave waits,
// whole (zoom, person, pinned cards), off the page, until Back or Forward brings it back. Opening a
// new chart clears Forward, as in a browser.
const chartBackStack = [];
const chartForwardStack = [];
const CHART_HISTORY_LIMIT = 5;

function chartTitleText(popup) {
  return String(popup.querySelector(".wbe-chart-title, .chat-popup-header strong")?.textContent || "").replace(/\s+/g, " ").trim();
}

function setAside(popup, stack) {
  popup._wbeLeaveFullScreen?.();
  popup._wbeNavTitle = chartTitleText(popup);
  popup.remove(); // (not closed: its listeners and drawing stay; a running animation waits for wbe-chart-resume)
  stack.push(popup);
  while (stack.length > CHART_HISTORY_LIMIT) closeOnly(stack.shift());
}

function stashChart(popup) {
  setAside(popup, chartBackStack);
  while (chartForwardStack.length) closeOnly(chartForwardStack.pop());
}

export function clearChartHistory() {
  [chartBackStack, chartForwardStack].forEach((stack) => {
    while (stack.length) closeOnly(stack.pop());
  });
}

/** ← Back and Forward → at the left of a chart's title bar, shown when there's a chart to go to. */
function updateChartNav(popup) {
  const header = popup.querySelector(".chat-popup-header");
  if (!header) return;
  let nav = header.querySelector(".wbe-chart-nav");
  if (!nav) {
    nav = document.createElement("span");
    nav.className = "wbe-chart-nav";
    nav.innerHTML = `<button type="button" class="small" data-nav="back">← Back</button><button type="button" class="small" data-nav="forward">Forward →</button>`;
    nav.addEventListener("click", (event) => {
      const button = event.target.closest("button[data-nav]");
      if (!button) return;
      event.stopPropagation();
      moveThroughCharts(popup, button.dataset.nav === "back" ? chartBackStack : chartForwardStack, button.dataset.nav === "back" ? chartForwardStack : chartBackStack);
    });
    header.prepend(nav);
  }
  // Named by the chart they go to ("← Fan chart"): the fan chart has its own Back, to the previous person.
  [
    ["back", chartBackStack, "Back to", (name) => `← ${name || "Back"}`],
    ["forward", chartForwardStack, "Forward to", (name) => `${name || "Forward"} →`],
  ].forEach(([which, stack, words, label]) => {
    const button = nav.querySelector(`[data-nav="${which}"]`);
    const target = stack[stack.length - 1];
    button.hidden = !target;
    button.textContent = label(truncate(String(target?._wbeNavTitle || "").split(":")[0].trim(), 24));
    button.title = target?._wbeNavTitle ? `${words} ${target._wbeNavTitle}` : "";
  });
  nav.hidden = !chartBackStack.length && !chartForwardStack.length;
}

function moveThroughCharts(popup, from, to) {
  const next = from.pop();
  if (!next) return;
  setAside(popup, to);
  document.body.appendChild(next);
  updateChartNav(next);
  raiseAboveOtherPopups(next);
  next.dispatchEvent(new CustomEvent(CHART_RESUME_EVENT, { bubbles: true }));
}

const CHART_RESUME_EVENT = "wbe-chart-resume";

/** For a view with its own animation loop: callback when the chart holding `element` comes back. Returns the remover. */
export function onChartResume(element, callback) {
  const listener = (event) => {
    if (event.target instanceof Node && event.target.contains(element)) callback();
  };
  document.addEventListener(CHART_RESUME_EVENT, listener);
  return () => document.removeEventListener(CHART_RESUME_EVENT, listener);
}

// The key's height, once dragged: the next chart opens with it too (this page only).
let draggedLegendHeight = 0;

function setLegendHeight(popup, height) {
  if (height > 0) {
    popup.style.setProperty("--wbe-legend-max", `${Math.round(height)}px`);
    popup.dataset.legendHeight = "";
  } else {
    popup.style.removeProperty("--wbe-legend-max");
    delete popup.dataset.legendHeight;
  }
}

/**
 * A grip on the key's top edge (the user, 2026-10-17: "I'd like to just be able to make the key section
 * taller"): drag up for more of the key and less chart; double-click for the chart's own height again.
 */
export function installLegendGrip(popup) {
  const footer = popup.querySelector(".wbe-chart-footer");
  if (!footer?.querySelector(".wbe-chart-legend") || footer.querySelector(".wbe-chart-footer-grip")) return;
  const grip = document.createElement("div");
  grip.className = "wbe-chart-footer-grip";
  grip.title = "Drag to make the key taller or shorter · double-click to reset";
  footer.prepend(grip);
  if (draggedLegendHeight) setLegendHeight(popup, draggedLegendHeight);
  grip.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    const legend = footer.querySelector(".wbe-chart-legend");
    const startY = event.clientY;
    const startHeight = legend.getBoundingClientRect().height;
    grip.classList.add("dragging");
    grip.setPointerCapture?.(event.pointerId);
    const move = (moveEvent) => {
      const most = Math.max(60, popup.clientHeight * 0.7);
      draggedLegendHeight = Math.min(most, Math.max(30, startHeight + startY - moveEvent.clientY));
      setLegendHeight(popup, draggedLegendHeight);
    };
    const end = () => {
      grip.classList.remove("dragging");
      grip.removeEventListener("pointermove", move);
      grip.removeEventListener("pointerup", end);
      grip.removeEventListener("pointercancel", end);
    };
    grip.addEventListener("pointermove", move);
    grip.addEventListener("pointerup", end);
    grip.addEventListener("pointercancel", end);
  });
  grip.addEventListener("dblclick", () => {
    draggedLegendHeight = 0;
    setLegendHeight(popup, 0);
  });
}

/** Create one chart of this kind, releasing the previous instance first; birthParents adds the "Biological parents" row. */
export function createChartPopup({ id, html, keepFullScreen = false, birthParents = null }) {
  const previous = document.getElementById(id);
  // A chart that reloads itself ("Load generations") keeps its window, so a full-screen
  // chart stays full screen (the browser would drop it with the old element, and a new
  // one can't re-enter without a fresh click). The caller must listen with `popup._wbeSignal`.
  if (previous && keepFullScreen && previous.classList.contains("wbe-chart-full") && previous._wbeCloseChart) {
    previous._wbeSignal?.abort();
    previous._wbeChartCleanup?.();
    previous._wbeChartCleanup = null;
    previous._wbeSignal = new AbortController();
    previous.innerHTML = html;
    addBirthParentRow(previous, birthParents);
    updateChartNav(previous);
    installLegendGrip(previous);
    return previous;
  }
  // (the previous one closes in placeNewChart, which opens this one where it was)
  injectChartStyles();
  const popup = document.createElement("div");
  popup.id = id;
  popup.className = "wbe-popup chat-popup ui-draggable wbe-chart-popup";
  popup.style.display = "flex";
  popup.innerHTML = html;
  addBirthParentRow(popup, birthParents);
  popup._wbeSignal = new AbortController();
  let closed = false;
  popup._wbeCloseChart = () => {
    if (closed) return;
    closed = true;
    popup._wbeLeaveFullScreen?.();
    popup._wbeSignal?.abort(); // (listeners on document or window that used it go too)
    try {
      popup._wbeChartCleanup?.();
    } finally {
      popup.remove();
    }
  };
  document.body.appendChild(popup);
  placeNewChart(popup);
  updateChartNav(popup);
  installLegendGrip(popup);
  return popup;
}

/** Finish setup after drawing, and register renderer cleanup for close/replacement. */
export function mountChartPopup(popup, cleanup, { stage, resize } = {}) {
  const observer = stage && resize && typeof ResizeObserver === "function" ? new ResizeObserver(resize) : null;
  observer?.observe(stage);
  popup._wbeChartCleanup = () => {
    try {
      cleanup?.();
    } finally {
      observer?.disconnect();
      if ($.fn.draggable && $(popup).data("ui-draggable")) $(popup).draggable("destroy");
    }
  };
  if (popup._wbeCentreWhenDrawn && !popup.classList.contains("wbe-chart-full")) centrePopup(popup);
  popup._wbeCentreWhenDrawn = false;
  raiseAboveOtherPopups(popup);
  if ($.fn.draggable) $(popup).draggable({ handle: ".chat-popup-header", containment: "window", scroll: false });
}
