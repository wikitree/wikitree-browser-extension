/*
The visual editor: a popup that shows the biography much as the profile does. The wikitext is read by converter.js,
which also writes it back, and only what was changed is written differently. Nothing goes into the edit box until
"Done", which shows the changes first; saving is still WikiTree's own Save button.
*/
import $ from "jquery";
import { closeHistory, redoDepth, undoDepth } from "prosemirror-history";
import { NodeSelection, TextSelection } from "prosemirror-state";
import * as JsDiff from "diff";
import { dataTables, dataTablesLoad } from "../../core/API/wtPlusData";
import { revealInBiography } from "../../core/enhancedEditor";
import { getEnabledStateForAllFeatures } from "../../core/options/options_storage";
import { getUserWtId, profilePerson } from "../../core/common";
import { isProfileEdit, mainDomain } from "../../core/pageType";
import { createAutoBio } from "./autoBio";
import { messageAt } from "./autoBioText";
import { prepareBioCheck, runBioCheck } from "./bioCheckIssues";
import {
  addCategory,
  addListedSource,
  listedSources,
  moveToText,
  addProjectBox,
  addSourceList,
  addSticker,
  addText,
  changeLink,
  changeSource,
  fixIssue,
  formatTemplates,
  isEditable,
  removeSource,
  reuseSource,
} from "./changes";
import { findIssues, linkedProfiles, profileIdOf, similarProfiles } from "./checks";
import { readFragment, readInlineFragment, readWikitext, withApostrophes, writeWikitext } from "./converter";
import {
  askDialog,
  categoryDialog,
  chooseTemplate,
  copyDialog,
  keepFocusInside,
  linkDialog,
  openDialog,
  sourceDialog,
  photoDialog,
  stickerImageDialog,
  tableDialog,
  templateDialog,
  templatePicker,
  isNote,
  noteDialog,
  wikitextDialog,
} from "./dialogs";
import {
  canOpen,
  changeIndent,
  clearFormatting,
  createEditor,
  headingLevel,
  insertBlocks,
  insertInline,
  isMarkActive,
  isOneLine,
  isTagActive,
  issuesKey,
  linkAt,
  redo,
  setBlocks,
  sourcesKey,
  tableFromRows,
  toggleList,
  toggleTag,
  undo,
} from "./editorSetup";
import { toggleStyle } from "./typedApostrophes";
import { readEditBox, writeEditBox } from "./editBox";
import { createFindBar, findKeys, isFindKey } from "./findBar";
import { el, findTemplate, itemName, shorten, templateSummary } from "./nodeViews";
import { showPreview } from "./preview";
import { describePerson, knownProfiles, lookUpProfiles } from "./profileLookup";
import { schema } from "./schema";
import { readTemplate, writeTemplate } from "./templateText";
import { createTableBar, wizardTable } from "./tableTools";
import { createTools } from "./tools";
import { readRef, writeRef } from "./wikitextScan";
import { isPhotoLink, readPhoto } from "./photo";
import { quoteAt, toggleQuote } from "./quotes";
import { pairTexts } from "./textRows";
import "./visual_editor.css";

const { nodes, marks } = schema;
let isOpen = false;

/* ---------- What changed ---------- */

const CONTEXT = 1; // lines shown around a change

function lineElement(kind, content) {
  const sign = { add: "+", remove: "−", same: "" }[kind];
  const spoken = { add: "Added: ", remove: "Removed: ", same: "" }[kind];
  return el(
    "div",
    { class: `wbe-ve-diff-line wbe-ve-diff-${kind}` },
    el("span", { class: "wbe-ve-diff-sign", "aria-hidden": "true" }, sign),
    el("span", {}, spoken ? el("span", { class: "wbe-ve-hidden" }, spoken) : null, content)
  );
}

/** Two versions of some lines, each as what to show, with the words that differ marked. */
function markWords(before, after) {
  const words = JsDiff.diffWordsWithSpace(before, after);
  const pick = (skip, tag) => words.filter((word) => !word[skip]).map((word) => (word.added || word.removed ? el(tag, {}, word.value) : word.value));
  return [pick("added", "del"), pick("removed", "ins")];
}

/** Both whole texts next to each other, as Auto Bio shows them on the edit page. Rows keep the two sides level. */
export function drawSideBySide(before, after, [leftTitle, rightTitle]) {
  const cell = (kind, content) => el("div", { class: `wbe-ve-side wbe-ve-diff-${kind}` }, content);
  const table = el("div", { class: "wbe-ve-diff wbe-ve-sides", tabindex: "0", role: "region", "aria-label": "Both versions" });
  const titles = [leftTitle, rightTitle].map((title) => el("div", { class: "wbe-ve-side-title" }, title));
  table.append(...titles);
  const changes = []; // where each run of changed lines starts
  let isChange = false;
  for (const [left, right] of pairTexts(before, after)) {
    const isSame = left === right;
    let row;
    if (isSame) row = [cell("same", left), cell("same", right)];
    else if (right === null) row = [cell("remove", el("del", {}, left)), cell("none")];
    else if (left === null) row = [cell("none"), cell("add", el("ins", {}, right))];
    else {
      const [old, improved] = markWords(left, right);
      row = [cell("remove", old), cell("add", improved)];
    }
    if (!isSame && !isChange) changes.push(row[0]);
    isChange = !isSame;
    table.append(...row);
  }

  let current = -1;
  const count = changes.length === 1 ? "1 change" : `${changes.length} changes`;
  const place = el("span", { role: "status" }, changes.length ? count : "Only the line breaks at the end are different.");
  const go = (step) => {
    current = current < 0 && step < 0 ? changes.length - 1 : (current + step + changes.length) % changes.length;
    table.scrollTop += changes[current].getBoundingClientRect().top - table.getBoundingClientRect().top - titles[0].offsetHeight - 24;
    place.textContent = `Change ${current + 1} of ${changes.length}`;
  };
  const button = (label, step) => el("button", { type: "button", class: "wbe-ve-button", onclick: () => go(step) }, label);
  const buttons = changes.length ? [button("Previous change", -1), button("Next change", 1)] : null;
  const box = el("div", { class: "wbe-ve-sides-box" }, el("div", { class: "wbe-ve-sides-bar" }, buttons, place), table);
  box.showFirst = () => changes.length && go(1);
  return box;
}

export function drawChanges(before, after) {
  const box = el("div", { class: "wbe-ve-diff", tabindex: "0" });
  const parts = JsDiff.diffLines(before, after);
  const linesOf = (part) => part.value.replace(/\n$/, "").split("\n");
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    const next = parts[i + 1];
    if (part.removed && next?.added) {
      const [left, right] = markWords(part.value.replace(/\n$/, ""), next.value.replace(/\n$/, ""));
      box.append(lineElement("remove", left), lineElement("add", right));
      i++;
    } else if (part.added || part.removed) {
      box.append(lineElement(part.added ? "add" : "remove", part.value.replace(/\n$/, "") || "(empty line)"));
    } else {
      const lines = linesOf(part);
      const top = i === 0 ? 0 : CONTEXT;
      const bottom = i === parts.length - 1 ? 0 : CONTEXT;
      if (lines.length <= top + bottom + 1) lines.forEach((line) => box.append(lineElement("same", line)));
      else {
        lines.slice(0, top).forEach((line) => box.append(lineElement("same", line)));
        const count = lines.length - top - bottom;
        box.append(el("div", { class: "wbe-ve-diff-skip" }, `${count} unchanged lines`));
        lines.slice(lines.length - bottom, bottom ? undefined : 0).forEach((line) => box.append(lineElement("same", line)));
      }
    }
  }
  return box;
}

/* ---------- The popup ---------- */

export async function openVisualEditor() {
  if (isOpen) return;
  const original = await readEditBox();
  if (original === null) {
    window.alert("The Visual Editor can't read the text in the enhanced editor. Turn the enhanced editor off, then open the Visual Editor again.");
    return;
  }
  // Names and kinds of templates make the labels better, but aren't worth a long wait
  await Promise.race([dataTablesLoad("VisualEditor").catch(() => null), new Promise((resolve) => setTimeout(resolve, 2000))]);
  // Bio Check is for profiles, and for people who have it turned on
  const features = (await getEnabledStateForAllFeatures().catch(() => null)) || {};
  const hasBioCheck = Boolean(isProfileEdit && features.bioCheck);
  if (hasBioCheck) prepareBioCheck(dataTables.templates);
  const hasAutoBio = Boolean(isProfileEdit && features.autoBio);
  const { doc, origins, exact } = readWikitext(original);
  if (!exact) {
    window.alert(
      "This text has something in it that the visual editor can't put back exactly as it was, so it won't open it. Please edit it the usual way."
    );
    return;
  }
  isOpen = true;
  try {
    showEditor(original, withApostrophes(doc, origins), origins, { hasBioCheck, hasAutoBio, features });
  } catch (error) {
    isOpen = false;
    document.getElementById("wbeVisualEditor")?.remove();
    document.body.classList.remove("wbe-ve-open");
    throw error;
  }
}

/** A heading in the panel, with a ? that shows what it's about. */
function titleWithHelp(title, ...about) {
  const help = el("div", { class: "wbe-ve-about", hidden: true }, ...about);
  const toggle = () => {
    const isOpening = button.getAttribute("aria-expanded") === "false";
    button.setAttribute("aria-expanded", String(isOpening));
    // (jQuery's display takes over from here)
    if (help.hidden) $(help).hide().prop("hidden", false);
    const speed = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 200;
    $(help).stop(true, true)[isOpening ? "slideDown" : "slideUp"](speed);
  };
  const button = el("button", { type: "button", class: "wbe-ve-help-button", title: `About ${title}`, "aria-label": `About ${title}`, "aria-expanded": "false", onclick: toggle }, "?");
  return [el("div", { class: "wbe-ve-title-row" }, el("div", { class: "wbe-ve-title", role: "heading", "aria-level": "2" }, title), button), help];
}

function showEditor(original, doc, origins, { hasBioCheck, hasAutoBio, features }) {
  const icons = el("span", { class: "wbe-ve-icons" });
  const place = el("div", { class: "wbe-ve-page" });
  const checks = el("div", { class: "wbe-ve-checks-list" });
  const bioResults = el("div", { class: "wbe-ve-checks-list" });
  const bioCheckPanel = el(
    "div",
    { class: "wbe-ve-bio-check", hidden: true },
    titleWithHelp(
      "Bio Check",
      "Looks for missing or weak sources, and anything that's out of place. ",
      el("a", { href: `https://${mainDomain}/wiki/Space:BioCheckHelp`, target: "_blank", rel: "noopener" }, "Bio Check help")
    ),
    bioResults
  );
  const autoBioPanel = el("div", {});
  const onlyNew = el("p", { class: "wbe-ve-checks-about", hidden: true }, "Only the new biography is checked until the old one is deleted.");
  const count = el("span", { class: "wbe-ve-count" });
  const status = el("div", { class: "wbe-ve-status", role: "status" });
  const toolbar = el("div", { class: "wbe-ve-toolbar", role: "toolbar", "aria-label": "Formatting" });
  const bubble = el("div", { class: "wbe-ve-bubble", hidden: true });
  const checksPanel = el(
    "div",
    { class: "wbe-ve-checks", role: "region", "aria-label": "Checks" },
    autoBioPanel,
    titleWithHelp(
      "Checks",
      isProfileEdit
        ? "Looks for broken links, problems with sources, missing headings and unfinished wikitext as you type."
        : "Looks for broken links, problems with sources and unfinished wikitext as you type."
    ),
    onlyNew,
    checks,
    bioCheckPanel
  );
  let view;
  const findBar = createFindBar(() => view);
  const openWizard = features.wikitableWizard ? () => tools.openWizard(wizardTable(view, origins)) : null;
  const narrow = window.matchMedia("(max-width: 900px)");
  const checksButton = el(
    "button",
    { type: "button", class: "wbe-ve-button wbe-ve-checks-button", "aria-expanded": "true", onclick: toggleChecks },
    "Checks ",
    count
  );
  const previewButton = el(
    "button",
    { type: "button", class: "wbe-ve-button", title: "See it as WikiTree will show it", onclick: () => showPreview(root, getText()) },
    "Preview"
  );
  const root = el(
    "div",
    { id: "wbeVisualEditor", role: "dialog", "aria-modal": "true", "aria-label": "Visual Editor" },
    el(
      "div",
      { class: "wbe-ve-window" },
      el(
        "div",
        { class: "wbe-ve-header" },
        el("div", { class: "wbe-ve-title", role: "heading", "aria-level": "1" }, "Visual Editor"),
        el("span", { class: "wbe-ve-spacer" }),
        icons,
        hasAutoBio
          ? el(
              "button",
              {
                type: "button",
                class: "wbe-ve-button",
                title: "Write a new biography from the profile's details and sources, with your Auto Bio options",
                onclick: () => autoBio.write(),
              },
              "Auto Bio"
            )
          : null,
        el(
          "button",
          { type: "button", class: "wbe-ve-button wbe-ve-checks-button", title: `Find and replace (${findKeys})`, onclick: () => findBar.open() },
          "Find and replace"
        ),
        checksButton,
        previewButton,
        el("button", { type: "button", class: "wbe-ve-button", onclick: () => close() }, "Cancel"),
        el("button", { type: "button", class: "wbe-ve-button wbe-ve-button-main", onclick: () => finish() }, "Done")
      ),
      toolbar,
      findBar.dom,
      el("div", { class: "wbe-ve-main" }, el("div", { class: "wbe-ve-scroll" }, place), checksPanel)
    ),
    bubble,
    status
  );

  const tableBar = createTableBar(root, () => view, openWizard);
  toolbar.after(tableBar.dom);

  const getText = () => writeWikitext(view.state.doc, origins);
  // The tags changed to apostrophes on opening are in "Your changes", but aren't a change of the user's own to lose
  const atStart = writeWikitext(doc, origins);
  const hasChanges = () => ![original, atStart].includes(getText());

  /** Puts another text in place of this one, as a change of its own to undo. False if it wouldn't be kept exactly. */
  function replaceText(text) {
    const { doc: other, exact } = readWikitext(text, origins);
    if (!exact) return false;
    view.dispatch(closeHistory(view.state.tr.replaceWith(0, view.state.doc.content.size, withApostrophes(other, origins).content)));
    view.dispatch(closeHistory(view.state.tr));
    select(0);
    return true;
  }

  // Made once there's a view to read the text from
  const makeAutoBio = () => createAutoBio({
    root,
    getText,
    replaceText,
    drawChanges,
    drawSideBySide,
    onChange(message) {
      clearTimeout(checkTimer);
      runChecks();
      if (!message) return;
      say(message);
      if (autoBioPanel.childElementCount && checksPanel.hidden && !narrow.matches) toggleChecks();
      checksPanel.scrollTop = 0;
    },
  });

  let autoBio;
  let statusTimer;
  function say(text) {
    status.textContent = text;
    clearTimeout(statusTimer);
    statusTimer = setTimeout(() => (status.textContent = ""), 5000);
  }

  /* ----- Opening and closing ----- */

  const warnBeforeLeaving = (event) => {
    if (!hasChanges()) return;
    event.preventDefault();
    event.returnValue = "";
  };

  function closeNow() {
    clearTimeout(checkTimer);
    clearTimeout(lookUpTimer);
    clearTimeout(statusTimer);
    findBar.destroy();
    tools.destroy();
    delete window.wbeOpenEditor;
    window.removeEventListener("beforeunload", warnBeforeLeaving);
    window.removeEventListener("resize", placeBubble);
    narrow.removeEventListener("change", closeChecksWhenNarrow);
    view?.destroy(); // (there's none if it couldn't be made)
    root.remove();
    if (previewKey) pagePreviewButton.setAttribute("accesskey", previewKey);
    document.body.classList.remove("wbe-ve-open");
    isOpen = false;
  }

  function close() {
    if (!hasChanges()) {
      closeNow();
      document.getElementById("wbeVisualEditorButton")?.focus({ preventScroll: true });
      return;
    }
    askDialog(root, {
      title: "Discard your changes?",
      text: "What you changed here hasn't been put in the edit box.",
      submit: "Discard changes",
      onSubmit: closeNow,
    });
  }

  function finish() {
    const text = getText();
    if (text === original && !tools.offerPlaces().content) {
      closeNow();
      return;
    }
    let isWarned = false;
    const places = autoBio.offerPlaces();
    const corrected = tools.offerPlaces(places.ids);
    const errors = issues.filter((issue) => issue.level === "error").length;
    const note = errors ? `The checks still show ${errors === 1 ? "one problem" : `${errors} problems`}. You can fix ${errors === 1 ? "it" : "them"} later.` : null;
    const sides = text === original ? null : drawSideBySide(original, text, ["In the edit box now", "With your changes"]);
    const { form } = openDialog(root, {
      title: "Your changes",
      wide: true,
      submit: "Put in the edit box",
      content: el(
        "div",
        { class: "wbe-ve-compare" },
        el("p", {}, "This is what will change in the edit box. To keep it, save the page as usual afterward."),
        note ? el("p", { class: "wbe-ve-note" }, note) : null,
        autoBio.hasOld() ? el("p", { class: "wbe-ve-note" }, "The old biography is still below the new one. Delete it here or on the edit page before you save.") : null,
        places.content,
        corrected.content,
        sides || el("p", {}, "The biography itself hasn't changed."),
        // (Instead of the two sides on a narrow screen)
        sides ? drawChanges(original, text) : null
      ),
      onSubmit() {
        put();
        return false;
      },
    });
    if (sides) {
      form.classList.add("wbe-ve-dialog-compare", "wbe-ve-dialog-done");
      sides.showFirst();
    }
    const dialog = root.querySelector(".wbe-ve-layer:last-child");
    dialog.querySelector(".wbe-ve-dialog-buttons button").textContent = "Keep editing";
    dialog.querySelector(".wbe-ve-button-main").focus();

    let isPutting = false;
    async function put() {
      if (isPutting) return;
      isPutting = true;
      try {
        await putInBox();
      } finally {
        isPutting = false;
      }
    }

    async function putInBox() {
      const problem = dialog.querySelector(".wbe-ve-problem");
      const now = await readEditBox();
      if (!form.isConnected) return; // "Keep editing" was pressed meanwhile
      if (!isWarned && now !== null && now !== original && now !== text) {
        isWarned = true;
        problem.textContent = "The edit box has changed since you opened the visual editor. Press the button again to replace what's there now.";
        problem.hidden = false;
        return;
      }
      let start = 0;
      if (text !== original) {
        let isDone = false;
        try {
          ({ start, isDone } = await writeEditBox(text));
        } catch (error) {
          console.error("[Visual editor] could not write the text", error);
        }
        if (!isDone) {
          // Everything stays open, so nothing is lost
          dialog.querySelector(".wbe-ve-button-main")?.focus();
          copyDialog(root, text);
          return;
        }
      }
      closeNow();
      places.apply();
      corrected.apply();
      if (text === original) return;
      // (this takes a moment, and someone may be typing by then)
      await revealInBiography(start).catch(() => false);
      if (hasAutoBio) autoBio.handOver(text, original).catch((error) => console.error("[Visual editor] Auto Bio's buttons not added", error));
    }
  }

  /* ----- Checks ----- */

  let issues = [];
  let bioScore = null; // null when Bio Check isn't used
  let checkTimer;
  let lookUpTimer;
  const asked = new Set();

  /** The editor's own issues, then Bio Check's. */
  function findAll() {
    // With the old biography still below the new one, everything would be there twice
    const end = hasAutoBio ? messageAt(view.state.doc) : null;
    const checked = end ? view.state.doc.cut(0, end) : view.state.doc;
    const own = findIssues(checked, { isProfile: isProfileEdit, profiles: knownProfiles });
    if (!hasBioCheck) return { found: own, score: null };
    try {
      const { score, issues: others } = runBioCheck(writeWikitext(checked, origins), checked, own);
      return { found: [...own, ...others], score };
    } catch (error) {
      console.error("[Visual editor] Bio Check could not run", error);
      return { found: own, score: null };
    }
  }

  function runChecks() {
    drawAutoBio();
    const { found, score } = findAll();
    const isSame = score === bioScore && JSON.stringify(found) === JSON.stringify(issues);
    issues = found;
    bioScore = score;
    if (isSame && checks.childElementCount) return;
    view.dispatch(view.state.tr.setMeta(issuesKey, issues).setMeta("addToHistory", false));
    drawIssues();
  }

  function drawAutoBio() {
    if (!hasAutoBio) return;
    autoBio.drawPanel(autoBioPanel);
    onlyNew.hidden = messageAt(view.state.doc) === null;
  }

  function drawIssues() {
    const focused = [checks, bioResults].find((list) => list.contains(document.activeElement));
    const important = issues.filter((issue) => issue.level !== "tip").length;
    count.textContent = String(important || "✓");
    const worst = ["error", "warning", "tip"].find((level) => issues.some((issue) => issue.level === level));
    count.className = `wbe-ve-count wbe-ve-count-${worst || "none"}`;
    checksButton.setAttribute("aria-label", important ? `Checks: ${important} to look at` : "Checks: nothing wrong found");
    const labels = { error: "Problem", warning: "Check", tip: "Tip" };
    const item = (issue) =>
      el(
        "div",
        { class: `wbe-ve-check-item wbe-ve-check-${issue.level}` },
        el(
          "button",
          { type: "button", class: "wbe-ve-check-text", disabled: issue.from === null, title: issue.from === null ? null : issue.places ? "Show each in turn" : "Show it", onclick: () => showIssue(issue) },
          el("strong", {}, labels[issue.level]),
          ` ${issue.message}`
        ),
        issue.help ? el("a", { class: "wbe-ve-check-help", href: `https://${mainDomain}/wiki/${issue.help.page}`, target: "_blank", rel: "noopener" }, issue.help.label) : null,
        issue.fix ? el("button", { type: "button", class: "wbe-ve-button wbe-ve-fix", onclick: () => fix(issue) }, issue.fix.label) : null
      );
    // Tips can be many on a long page, and none of them is urgent
    const own = issues.filter((issue) => !issue.isBioCheck);
    const urgent = own.filter((issue) => issue.level !== "tip");
    const tips = own.filter((issue) => issue.level === "tip");
    const wasOpen = Boolean(checks.querySelector("details[open]"));
    checks.replaceChildren(...urgent.slice(0, 60).map(item), ...(tips.length <= 3 ? tips.map(item) : []));
    if (urgent.length > 60) checks.append(el("p", {}, `And ${urgent.length - 60} more.`));
    if (tips.length > 3) {
      checks.append(el("details", { open: wasOpen }, el("summary", {}, `${tips.length} tips`), tips.slice(0, 60).map(item)));
    }
    if (!own.length) checks.append(el("p", { class: "wbe-ve-all-clear" }, "Nothing wrong found."));
    bioCheckPanel.hidden = bioScore === null;
    const others = issues.filter((issue) => issue.isBioCheck);
    bioResults.replaceChildren(
      el("p", { class: "wbe-ve-bio-score" }, `Bio Score: ${bioScore}`),
      ...others.slice(0, 60).map(item),
      ...(others.length > 60 ? [el("p", {}, `And ${others.length - 60} more.`)] : []),
      ...(others.length ? [] : [el("p", { class: "wbe-ve-all-clear" }, "Nothing wrong found.")])
    );
    if (focused) (focused.querySelector("button:not([disabled])") || checksButton).focus();
  }

  /** The same issue as things stand now: the text may have changed since the list was drawn. */
  function currentIssue(issue) {
    const { found: now } = findAll();
    return now.find(({ id }) => id === issue.id) || now.find(({ level, message }) => level === issue.level && message === issue.message);
  }

  let lastShown = {};

  function showIssue(issue) {
    const { message, from = null, to, places = [{ from, to }] } = currentIssue(issue) || {};
    if (from === null) return;
    // One about several places goes to the next each time
    const index = lastShown.message === message ? (lastShown.index + 1) % places.length : 0;
    lastShown = { message, index };
    select(places[index].from, places[index].to);
    if (places.length > 1) say(`${index + 1} of ${places.length}. Click again for the next one.`);
  }

  function select(from, to = from) {
    const { tr } = view.state;
    const $from = tr.doc.resolve(from);
    const selection = $from.parent.inlineContent ? TextSelection.create(tr.doc, from, to) : TextSelection.near($from);
    view.dispatch(tr.setSelection(selection));
    view.focus();
    const dom = view.nodeDOM(from) || view.domAtPos(from).node;
    const element = dom.nodeType === 1 ? dom : dom.parentElement;
    element.scrollIntoView({ block: "center" });
  }

  function fix(issue) {
    const current = currentIssue(issue);
    apply(current && fixIssue(view.state, current), "That can't be fixed from here any more.");
    clearTimeout(checkTimer);
    runChecks();
  }

  function apply(tr, problem = "That can't be done here.") {
    if (tr) view.dispatch(tr);
    else say(problem);
    return Boolean(tr);
  }

  async function lookUp() {
    const linked = linkedProfiles(view.state.doc);
    // (and the ones that may have been meant by those that don't exist)
    const similar = linked.filter((id) => knownProfiles.get(id)?.status === "missing").flatMap(similarProfiles);
    const ids = [...new Set([...linked, ...similar])].filter((id) => !knownProfiles.has(id) && !asked.has(id));
    if (!ids.length) return;
    const batch = ids.slice(0, 100);
    batch.forEach((id) => asked.add(id));
    try {
      if ((await lookUpProfiles(batch)) && root.isConnected) runChecks();
    } catch (error) {
      console.error("[Visual editor] profiles not looked up", error);
      return;
    }
    if (root.isConnected) await lookUp();
  }

  // On a narrow window the panel lies over the text
  function closeChecksWhenNarrow() {
    if (narrow.matches && !checksPanel.hidden) toggleChecks();
  }

  function toggleChecks() {
    checksPanel.hidden = !checksPanel.hidden;
    checksButton.setAttribute("aria-expanded", String(!checksPanel.hidden));
    placeBubble();
  }

  /* ----- Editing one thing ----- */

  // (a new profile or page has none yet)
  const photoOwner = profilePerson?.Name || "";

  function replaceItem(editor, pos, node, raw) {
    const { tr } = editor.state;
    const isBlock = node.isBlock;
    if (!raw.trim()) {
      editor.dispatch(tr.delete(pos, pos + node.nodeSize));
      return undefined;
    }
    const content = isBlock ? readFragment(raw) : readInlineFragment(raw);
    if (!content) return "This is in the middle of a paragraph, so it has to stay on one line.";
    const only = content.childCount === 1 ? content.firstChild : null;
    if (only?.type === node.type) editor.dispatch(tr.setNodeMarkup(pos, null, { ...node.attrs, kind: only.attrs.kind, raw: only.attrs.raw }));
    else {
      try {
        editor.dispatch(tr.replaceWith(pos, pos + node.nodeSize, content));
      } catch {
        return "That can't go in this place.";
      }
    }
    return undefined;
  }

  /** Where a photo is: "block", "paragraph", or "" for a list, a table and the like. */
  function photoPlace(editor, pos, node) {
    if (node.isBlock) return "block";
    const $pos = editor.state.doc.resolve(pos);
    return editor === view && $pos.depth === 1 && $pos.parent.type === nodes.paragraph ? "paragraph" : "";
  }

  /** Puts a photo on its own line above its paragraph. WikiTree would end the paragraph at an {{Image}} inside it. */
  function movePhotoOut(editor, pos, node, raw) {
    const { tr, doc } = editor.state;
    const $pos = doc.resolve(pos);
    const { parent } = $pos;
    const end = pos + node.nodeSize;
    const before = parent.textBetween(0, $pos.parentOffset, "\n", "x");
    const after = parent.textBetween($pos.parentOffset + node.nodeSize, parent.content.size, "\n", "x");
    const photo = nodes.wiki_block.create({ kind: "template", raw });
    if (!(before + after).trim()) tr.replaceWith($pos.before(), $pos.after(), photo);
    else {
      // One of the spaces at its sides goes with it
      if (/^ /.test(after) && (!before || / $/.test(before))) tr.delete(pos, end + 1);
      else if (!after && / $/.test(before)) tr.delete(pos - 1, end);
      else tr.delete(pos, end);
      tr.insert($pos.before(), photo);
    }
    editor.dispatch(tr);
  }

  function editItem(editor, pos, node) {
    stopTelling();
    const { kind, raw } = node.attrs;
    const onRemove = () => editor.dispatch(editor.state.tr.delete(pos, pos + node.nodeSize));
    const editRaw = (text = raw) =>
      wikitextDialog(root, {
        title: { comment: "Hidden note", image: "Image", table: "Table" }[kind] || "Wikitext",
        raw: text,
        onDone: (changed) => replaceItem(editor, pos, node, changed),
        onRemove,
      });
    if (kind === "ref" && editor === view) editSource(pos);
    else if (/^(?:image|template)$/.test(kind) && readPhoto(raw)) {
      photoDialog(root, {
        raw,
        owner: photoOwner,
        place: photoPlace(editor, pos, node),
        onDone(changed) {
          if (changed === raw) return undefined;
          if (!node.isBlock && isPhotoLink(raw) && !isPhotoLink(changed)) return movePhotoOut(editor, pos, node, changed);
          return replaceItem(editor, pos, node, changed);
        },
        onRemove,
        onRaw: () => setTimeout(editRaw),
      });
    }
    else if (kind === "template") {
      templateDialog(root, {
        raw,
        onDone: (changed) => changed !== raw && editor.dispatch(editor.state.tr.setNodeMarkup(pos, null, { ...node.attrs, raw: changed })),
        onRemove,
        onRaw: () => setTimeout(editRaw),
      });
    } else if (kind === "category") {
      categoryDialog(root, { raw, onDone: (changed) => editor.dispatch(editor.state.tr.setNodeMarkup(pos, null, { ...node.attrs, raw: changed })), onRemove });
    } else if (kind === "comment" && isNote(raw)) {
      noteDialog(root, { raw, onDone: (changed) => replaceItem(editor, pos, node, changed), onRemove });
    } else editRaw();
  }

  function editSource(pos) {
    const { sources } = sourcesKey.getState(view.state);
    const source = sources.at.get(pos);
    if (!source) return;
    if (!isEditable(source)) {
      say("This source's text is inside a template. Click the template to edit it.");
      return;
    }
    sourceDialog(root, {
      source,
      sources: sources.list,
      uses: source.uses.length,
      onDone: (changed) => apply(changeSource(view.state, source, changed), "This source is also used inside a template, so its name can't be changed here."),
      onRemove: () => apply(removeSource(view.state, pos)),
    });
  }

  function addSource() {
    const { sources } = sourcesKey.getState(view.state);
    sourceDialog(root, {
      sources: sources.list,
      unnumbered: listedSources(view.state.doc),
      onDone({ content, name, reuse, move, listed }) {
        if (listed) {
          if (apply(addListedSource(view.state, listed))) say("Source added at the end of the Sources section.");
          return;
        }
        if (reuse || move) {
          const { $to } = view.state.selection;
          if (!$to.parent.inlineContent) say("Click in the text where the source goes first.");
          else if (move) apply(moveToText(view.state, move, $to.pos), "Click in the text where the source goes first.");
          else apply(reuseSource(view.state, reuse, $to.pos), "That source is inside a template, so it can't be used again from here.");
          return;
        }
        insertInline(view, nodes.wiki_inline.create({ kind: "ref", raw: writeRef("<ref></ref>", { name, content: content.trim() }) }));
      },
    });
  }

  /** The text before a link, which may say who it's for. At the start of a list item, that's what the list comes under. */
  function textBefore(doc, pos) {
    const $pos = doc.resolve(pos);
    const own = $pos.parent.textBetween(0, $pos.parentOffset, " ", " ");
    return own.trim() ? own : doc.textBetween(Math.max(0, pos - 300), pos, "\n", " ").trim().split("\n").slice(-6).join(" ");
  }

  function editLink(editor) {
    const { state } = editor;
    const { $from, $to, from, to } = state.selection;
    if (!$from.parent.inlineContent || !$from.sameParent($to)) {
      say("Select the words for the link in one paragraph first.");
      return;
    }
    const link = linkAt(state);
    const [start, end] = link ? [link.from, link.to] : [from, to];
    linkDialog(root, {
      link: link?.mark.attrs,
      text: state.doc.textBetween(start, end),
      before: textBefore(state.doc, start),
      ownId: isProfileEdit ? profilePerson?.Name : "",
      userId: getUserWtId() || "",
      onDone(changed) {
        if (!changed) editor.dispatch(editor.state.tr.removeMark(start, end, marks.link));
        else if (start === end) {
          const mark = marks.link.create({ target: changed.target, external: changed.external });
          insertInline(editor, schema.text(changed.text, [...$from.marks().filter((other) => other.type !== marks.link), mark]));
        } else editor.dispatch(changeLink(editor.state, start, end, changed));
      },
    });
  }

  /** kind is WikiTree+'s name for one: "Sticker", "Project Box" and so on. */
  function addTemplate(kind) {
    templatePicker(root, (template) => {
      const insert = (raw) => {
        const type = template.type || "";
        if (/^project box$/i.test(type)) {
          if (apply(addProjectBox(view.state, raw))) say("Project box added above the biography.");
        } else if (/sticker|box/i.test(type)) apply(addSticker(view.state, raw)?.scrollIntoView());
        else insertInline(view, nodes.wiki_inline.create({ kind: "template", raw }));
      };
      const raw = `{{${template.name}}}`;
      if (!findTemplate(template.name)?.prop?.length) {
        insert(raw);
        return;
      }
      setTimeout(() => fillInTemplate({ name: template.name, raw, onDone: insert }));
    }, kind);
  }

  /** The template with the cursor beside it or in the selection, the only one there is, or one picked from a list. */
  function editTemplate() {
    const { doc: now, selection } = view.state;
    const items = [];
    now.descendants((node, pos) => {
      if (node.attrs.kind === "template") items.push({ node, pos });
    });
    if (!items.length) {
      say("There are no templates to edit.");
      return;
    }
    const isNear = ({ node, pos }) => pos <= selection.to && pos + node.nodeSize >= selection.from;
    const near = items.filter(isNear);
    const only = near.length === 1 ? near[0] : items.length === 1 ? items[0] : null;
    if (only) {
      editItem(view, only.pos, only.node);
      return;
    }
    chooseTemplate(
      root,
      items.map(({ node, pos }) => {
        const { name, params } = readTemplate(node.attrs.raw);
        return { name, detail: shorten(templateSummary(params), 160), value: { node, pos } };
      }),
      ({ node, pos }) => setTimeout(() => editItem(view, pos, node))
    );
  }

  /** Puts wikitext from Clipboard or Genie at the cursor: in the line if it's one line, or else as paragraphs of its own. */
  function insertWikitext(text) {
    const isInline = isOneLine(text);
    const inline = isInline && view.state.selection.$to.parent.inlineContent ? readInlineFragment(text) : null;
    if (!text.trim()) return false;
    try {
      if (inline) {
        const spaces = [text.match(/^\s*/)[0], text.match(/\s*$/)[0]].map((space) => (space ? [schema.text(" ")] : []));
        const { to } = view.state.selection;
        const content = [...spaces[0], ...inline.content, ...spaces[1]];
        const tr = view.state.tr.insert(to, content);
        const end = to + content.reduce((size, node) => size + node.nodeSize, 0);
        view.dispatch(tr.setSelection(TextSelection.create(tr.doc, end)).scrollIntoView());
      } else insertBlocks(view, readFragment(text).content);
      return true;
    } catch (error) {
      console.warn("[Visual editor] can't go here", error);
      say("That can't go in this place.");
      return false;
    }
  }

  const tools = createTools({
    root,
    features,
    getText,
    replaceText,
    insertText: (text, options) => apply(addText(view.state, readFragment(text), options)),
    say,
    actions: {
      autoBio: hasAutoBio ? () => autoBio.write() : null,
      find: () => findBar.open(),
      openWizard,
      addSource,
      addTemplate,
      editTemplate,
      addStickerImage: () => addStickerImage(),
      formatTemplates() {
        const tr = formatTemplates(view.state);
        if (tr) view.dispatch(tr);
        say(tr ? "The templates are tidied." : "The templates are already tidy.");
      },
      addCategory: (kind) => newCategory(kind),
    },
  });
  icons.append(...tools.icons);

  function fillInTemplate({ name, raw, onDone, ...shown }) {
    templateDialog(root, {
      raw,
      isNew: true,
      onDone,
      onRaw: () => setTimeout(() => wikitextDialog(root, { title: name, raw, submitUnchanged: true, onDone })),
      ...shown,
    });
  }

  const addStickerImage = () =>
    stickerImageDialog(root, ({ template, params, note, picture }) =>
      fillInTemplate({
        name: template,
        raw: writeTemplate(`{{${template}}}`, params),
        picture,
        hint: note,
        onDone: (raw) => apply(addSticker(view.state, raw)?.scrollIntoView()),
      })
    );

  const addPhoto = () =>
    photoDialog(root, {
      owner: photoOwner,
      onDone: (raw) => insertBlocks(view, [nodes.wiki_block.create({ kind: "template", raw })]),
    });

  const newCategory = (kind) =>
    categoryDialog(root, {
      kind,
      onDone(raw) {
        if (apply(addCategory(view.state, raw))) say("Category added at the top.");
      },
    });

  const addTable = () => tableDialog(root, (rows, hasHeadings) => insertBlocks(view, [tableFromRows(rows, hasHeadings)]));

  /* ----- Toolbars ----- */

  const controls = [];
  const command = (run) => () => {
    run(view.state, view.dispatch, view);
    view.focus();
  };

  function tool(label, title, run, { active, enabled, className = "" } = {}) {
    const button = el("button", { type: "button", class: `wbe-ve-tool ${className}`, title, "aria-label": title, onclick: run }, label);
    button.addEventListener("mousedown", (event) => event.preventDefault());
    controls.push((state) => {
      if (active) button.setAttribute("aria-pressed", String(Boolean(active(state))));
      if (enabled) button.disabled = !enabled(state);
    });
    return button;
  }

  const group = (...items) => el("div", { class: "wbe-ve-group" }, items);
  const can = (run) => (state) => run(state);
  const listMark = (mark) => (state) => state.selection.$from.parent.attrs.marker?.endsWith(mark);
  const key = /Mac|iP(?:hone|ad)/.test(navigator.platform) ? "⌘" : "Ctrl+";

  // The number is also how many = signs the heading has in wikitext
  const levelOption = (level) => el("option", { value: String(level) }, `Heading ${level}  ${"=".repeat(level)}`);
  const headingKeys = /Mac|iP(?:hone|ad)/.test(navigator.platform) ? "⌘⌥2 to ⌘⌥6" : "Ctrl+Alt+2 to 6";
  const style = el(
    "select",
    { class: "wbe-ve-style", "aria-label": "Text or heading level", title: `Text or heading level (${headingKeys})` },
    el("option", { value: "0" }, "Text"),
    [2, 3, 4, 5, 6].map(levelOption)
  );
  // Level 1 is the size of the page's own title, so it's only listed for a heading that already has it
  const levelOne = levelOption(1);
  style.addEventListener("change", () => {
    const level = Number(style.value);
    command(level ? setBlocks(nodes.heading, () => ({ level })) : setBlocks(nodes.paragraph))();
  });
  controls.push((state) => {
    const level = headingLevel(state);
    if (level === 1) style.options[0].after(levelOne);
    else levelOne.remove();
    style.value = String(level);
  });

  // Help:Recommended Tags: <u>, <s>, <sup> and <sub> are only for transcriptions. Said once each time the editor is open.
  let isTagRuleSaid = false;
  const sayTagRule = (name) => {
    if (isTagRuleSaid || !isTagActive(view.state, name)) return;
    isTagRuleSaid = true;
    say("Underline, strikethrough, superscript and subscript are only for transcriptions: copying a record as it was written.");
  };
  const tag = (name, label, title, className) => {
    const run = command(toggleTag(name));
    const toggle = () => {
      run();
      sayTagRule(name);
    };
    return tool(label, `${title}: only for transcriptions`, toggle, { active: (state) => isTagActive(state, name), className });
  };
  // (once the editor itself has dealt with the key)
  root.addEventListener(
    "keydown",
    (event) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "u") setTimeout(() => view.isDestroyed || sayTagRule("u"));
    },
    true
  );

  const addLine = () => {
    insertBlocks(view, [nodes.wiki_block.create({ kind: "line", raw: "----" })]);
    view.focus();
  };
  const addNote = () =>
    noteDialog(root, {
      onDone(raw) {
        insertInline(view, nodes.wiki_inline.create({ kind: "comment", raw }));
      },
    });

  // A page needs only one list of sources, so this is there only while it has none
  const sourceList = tool("Source list", "Add the list of sources", () => {
    apply(addSourceList(view.state));
    view.focus();
  });
  controls.push((state) => {
    let hasList = false;
    state.doc.descendants((node) => {
      if (/<references\b/i.test(node.attrs.raw || "")) hasList = true;
      return !hasList;
    });
    sourceList.hidden = hasList;
  });

  toolbar.append(
    group(
      tool("↶", `Undo (${key}Z)`, command(undo), { enabled: (state) => undoDepth(state) > 0, className: "wbe-ve-tool-icon" }),
      tool("↷", "Redo", command(redo), { enabled: (state) => redoDepth(state) > 0, className: "wbe-ve-tool-icon" })
    ),
    group(style),
    group(
      tool("B", `Bold (${key}B)`, command(toggleStyle(marks.strong)), { active: (state) => isMarkActive(state, marks.strong), className: "wbe-ve-tool-bold" }),
      tool("I", `Italics (${key}I)`, command(toggleStyle(marks.em)), { active: (state) => isMarkActive(state, marks.em), className: "wbe-ve-tool-italics" }),
      tool("Plain", "Make the selected text plain, with no formatting", command(clearFormatting), { enabled: can(clearFormatting) })
    ),
    group(
      el(
        "a",
        {
          class: "wbe-ve-group-label",
          href: `https://${mainDomain || "www.wikitree.com"}/wiki/Help:Recommended_Tags`,
          target: "_blank",
          rel: "noopener noreferrer",
          title: "Only for transcriptions: copying a record as it was written. Open WikiTree's help page about it.",
        },
        "Transcriptions only:"
      ),
      tag("u", "U", `Underline (${key}U)`, "wbe-ve-tool-underline"),
      tag("s", "S", "Strikethrough", "wbe-ve-tool-strike"),
      tag("sup", el("span", {}, "x", el("sup", {}, "2")), "Superscript"),
      tag("sub", el("span", {}, "x", el("sub", {}, "2")), "Subscript")
    ),
    group(
      tool("• List", "Bulleted list", command(toggleList("*")), { active: listMark("*") }),
      tool("1. List", "Numbered list", command(toggleList("#")), { active: listMark("#") }),
      tool("Quote", "Long quotation, shown indented: from a will, a letter or an obituary", command(toggleQuote), {
        active: (state) => Boolean(quoteAt(state)),
        enabled: can(toggleQuote),
      }),
      tool("⇤", "Move out (Shift+Tab)", command(changeIndent(-1)), { enabled: can(changeIndent(-1)) }),
      tool("⇥", "Move in (Tab in a list). For parts that need it: WikiTree asks for paragraphs not to be indented throughout a biography.", command(changeIndent(1)), { enabled: can(changeIndent(1)) })
    ),
    group(
      tool("Link", `Link to a person, page or website (${key}K)`, () => editLink(view), { active: (state) => Boolean(linkAt(state)) }),
      tool("Source", "Add a source: paste or type it, or use one again", addSource, { className: "wbe-ve-tool-add" }),
      tool("Sticker or box", "Add a sticker, project box or other template", () => addTemplate(), { className: "wbe-ve-tool-add" }),
      tool("Sticker image", "Find a picture for a sticker: occupations, religions, medals and more", addStickerImage, { className: "wbe-ve-tool-add" }),
      tool("Photo", "Add a photo that's on WikiTree, with a caption", addPhoto, { className: "wbe-ve-tool-add" }),
      tool("Category", "Add a category", () => newCategory(), { className: "wbe-ve-tool-add" }),
      tool("Table", "Add a table", addTable, { className: "wbe-ve-tool-add" }),
      tool("Line", "Add a line across the page", addLine),
      tool("Note", "Add a hidden note, which only people editing can see", addNote),
      sourceList
    ),
    tools.menus.length ? group(...tools.menus) : ""
  );

  /* ----- The link under the cursor ----- */

  let shownLink = null;

  function updateBubble() {
    const link = view.state.selection.empty ? linkAt(view.state) : null;
    shownLink = link;
    bubble.hidden = !link;
    if (!link) return;
    const { target, external } = link.mark.attrs;
    const known = external ? null : knownProfiles.get(profileIdOf(target));
    const person = known?.person?.Name ? describePerson(known.person) : null;
    const name = person ? `${person.name}${person.dates ? ` (${person.dates})` : ""} · ` : "";
    const domain = mainDomain || "www.wikitree.com";
    const url = external ? target : `https://${domain}/wiki/${encodeURI(target.trim().replace(/^:/, "").replace(/ /g, "_")).replace(/\?/g, "%3F")}`;
    bubble.replaceChildren(
      el("span", { class: "wbe-ve-bubble-text", title: target }, `${name}${target}`),
      /^(?:https?:)?\/\//i.test(url) ? el("a", { href: url, target: "_blank", rel: "noopener noreferrer" }, "Open") : "",
      el("button", { type: "button", onclick: () => editLink(view) }, "Edit"),
      el(
        "button",
        {
          type: "button",
          onclick() {
            view.dispatch(view.state.tr.removeMark(link.from, link.to, marks.link));
            view.focus();
          },
        },
        "Remove"
      )
    );
    placeBubble();
  }

  function placeBubble() {
    if (!shownLink || bubble.hidden) return;
    const at = view.coordsAtPos(Math.min(shownLink.from, view.state.doc.content.size));
    const area = place.parentElement.getBoundingClientRect();
    const isVisible = at.bottom > area.top && at.top < area.bottom;
    bubble.style.visibility = isVisible ? "visible" : "hidden";
    bubble.style.left = `${Math.max(8, Math.min(at.left, area.right - bubble.offsetWidth - 16))}px`;
    const below = at.bottom + 6;
    bubble.style.top = `${below + bubble.offsetHeight > window.innerHeight - 8 ? at.top - bubble.offsetHeight - 6 : below}px`;
  }

  /* ----- The item selected with the keyboard ----- */

  let isByKey = false;
  let toldItem = null;
  let told = null; // what was said about it
  root.addEventListener("keydown", () => (isByKey = true), true);
  root.addEventListener("mousedown", () => (isByKey = false), true);

  /** Takes away what was said about an item, once it's not selected or has been opened. */
  function stopTelling() {
    if (told && status.textContent === told) status.textContent = "";
    told = null;
  }

  /** Says what the arrow keys have come to: a screen reader can't tell, and nothing else shows that Enter opens it. */
  function tellItem() {
    const { selection } = view.state;
    const isList = (node) => node.attrs.kind === "references" && Boolean(view.nodeDOM(selection.from)?.querySelector(".wbe-ve-source > button"));
    const item = selection instanceof NodeSelection && (canOpen(selection.node) || isList(selection.node)) ? selection.node : null;
    if (item === toldItem) return;
    toldItem = item;
    stopTelling();
    if (!item || !isByKey || !view.hasFocus()) return;
    const number = sourcesKey.getState(view.state).sources.at.get(selection.from)?.number;
    told = isList(item) ? "List of sources. Press Enter to choose one to change." : `${itemName(item, number)}. Press Enter to change it or Delete to remove it.`;
    say(told);
  }

  /* ----- Putting it on the page ----- */

  const ui = {
    deleteOldBio: hasAutoBio ? () => autoBio.deleteOld() : null,
    editItem,
    editLink,
    onSourceListed: () => say("Nothing else uses that source, so it's now listed under Sources, without a number."),
    onChange(editor, docChanged) {
      controls.forEach((update) => update(editor.state));
      tableBar.update(editor.state);
      updateBubble();
      tellItem();
      if (!docChanged) return;
      findBar.changed();
      clearTimeout(checkTimer);
      checkTimer = setTimeout(runChecks, 300);
      clearTimeout(lookUpTimer);
      lookUpTimer = setTimeout(lookUp, 1000);
    },
  };
  root.wbeEditItem = editItem;
  root.wbeEditLink = editLink;
  // For a source's own editor
  root.wbeOpenWizard = features.wikitableWizard ? (editor, from) => tools.openWizard(wizardTable(editor, from)) : null;
  root.wbeFocus = () => view.focus();

  /** Clipboard, Notes, Genie or the Wikitable Wizard, open over the editor: Escape is for that, not for the editor. */
  const popupInFront = () => {
    const layerOf = (element) => Number(getComputedStyle(element).zIndex) || 0;
    return [...document.querySelectorAll(".wbe-popup, #wikitableWizardModal")]
      .filter((popup) => popup.offsetHeight && layerOf(popup) > layerOf(root))
      .sort((a, b) => layerOf(b) - layerOf(a))[0];
  };

  // WikiTree's page and other features listen for keys and typing: what happens here isn't for them
  for (const type of ["keydown", "keyup", "keypress", "input", "change", "paste", "copy", "cut"]) {
    root.addEventListener(type, (event) => event.stopPropagation());
  }
  root.addEventListener("keydown", (event) => {
    if (root.querySelector(".wbe-ve-layer")) return;
    if (event.key === "Escape") {
      event.preventDefault();
      const popup = popupInFront();
      if (popup) popup.querySelector(".close-popup, .wikitable-wizard-close")?.click();
      else if (findBar.isOpen()) findBar.close();
      else close();
    } else if (isFindKey(event)) {
      event.preventDefault();
      findBar.open();
    } else if (event.defaultPrevented) return;
    else if (event.key === "Tab") keepFocusInside(event, root);
    else if (event.key.toLowerCase() === "s" && (event.metaKey || event.ctrlKey)) event.preventDefault();
  });

  // The page's Preview button has a shortcut, which is for this one while the editor is open
  const pagePreviewButton = document.getElementById("previewButton");
  const previewKey = pagePreviewButton?.getAttribute("accesskey");
  if (previewKey) {
    pagePreviewButton.removeAttribute("accesskey");
    previewButton.setAttribute("accesskey", previewKey);
  }

  try {
    document.body.append(root);
    document.body.classList.add("wbe-ve-open");
    // For Clipboard and Notes and for Genie, which put things in the biography. Genie is a separate file in the app.
    window.wbeOpenEditor = {
      getText,
      insert: insertWikitext,
      run: tools.run,
      addCategory(name) {
        const same = (text) => text.replace(/[\s_]+/g, " ").trim().toLowerCase();
        const has = [...getText().matchAll(/\[\[\s*category\s*:([^\]|]*)/gi)].some(([, other]) => same(other) === same(name));
        return !has && apply(addCategory(view.state, `[[Category: ${name}]]`));
      },
    };
    if (narrow.matches) toggleChecks();
    narrow.addEventListener("change", closeChecksWhenNarrow);
    view = createEditor(place, doc, ui, { origins });
    autoBio = makeAutoBio();
    place.parentElement.addEventListener("scroll", placeBubble, { passive: true });
    window.addEventListener("resize", placeBubble);
    window.addEventListener("beforeunload", warnBeforeLeaving);
    ui.onChange(view, false);
    runChecks();
    lookUp();
    view.focus();
    if (atStart !== original) say("The bold or italic tags here now use apostrophes instead.");
  } catch (error) {
    closeNow(); // (takes away what has been put on the page so far)
    throw error;
  }
}
