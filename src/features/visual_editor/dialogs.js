/* The visual editor's own dialogs: links, sources, stickers, categories, tables and wikitext. */
import { wtAPICatCIBSearch } from "../../core/API/wtPlusAPI";
import { dataTables, dataTablesLoad } from "../../core/API/wtPlusData";
import { tidySource } from "../wtPlus/tidySource";
import { KINDS, findStickers } from "../wtPlus/stickerSearch";
import { parseSeparatedValues } from "../wikitable_wizard/separatedValues";
import { profileIdOf, similarProfiles } from "./checks";
import { readInlineFragment, readWikitext, withApostrophes, writeWikitext } from "./converter";
import { createEditor, insertBlocks, isMarkActive, tableFromRows } from "./editorSetup";
import { drawPicture, el, findTemplate, templateKind, waiting } from "./nodeViews";
import { readTarget } from "./linkTarget";
import {
  isPhotoLink,
  isPhotoName,
  isSafeCaption,
  newPhoto,
  profilePhotos,
  readPhoto,
  readPhotoName,
  writePhoto,
} from "./photo";
import { getInlineText } from "./plainText";
import {
  datesAfterName,
  everyoneKnown,
  findLocal,
  fold,
  readHint,
  readPage,
  readQuery,
  whereToLook,
} from "./linkPeople";
import { createPeopleSearch, describePerson, knownProfiles, lookUpProfiles } from "./profileLookup";
import { readSavedPeople } from "./savedPeople";
import { schema } from "./schema";
import { createTableBar, wizardTable } from "./tableTools";
import { isSafeValue, readTemplate, writeTemplate } from "./templateText";
import { readRef } from "./wikitextScan";
import { toggleStyle } from "./typedApostrophes";

let nextId = 1;
const newId = () => `wbeVe${nextId++}`;

function debounce(run, wait) {
  let timer;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => run(...args), wait);
  };
}

export function field(label, input, help) {
  input.id = input.id || newId();
  return el(
    "div",
    { class: "wbe-ve-field" },
    el("label", { for: input.id }, label),
    input,
    help ? el("small", {}, help) : null
  );
}

/**
 * Opens a dialog over the editor.
 * onSubmit gets nothing and returns false (or a message) to keep the dialog open.
 * actions are extra buttons: {label, run, danger}; a dialog closes after one, unless it returns false.
 */
export function openDialog(root, { title, content, submit = "OK", onSubmit, actions = [], wide = false, onClose }) {
  const before = document.activeElement;
  const problem = el("p", { class: "wbe-ve-problem", role: "alert", hidden: true });
  const titleId = newId();
  const close = () => {
    layer.remove();
    onClose?.();
    if (!root.isConnected) return;
    // An editor is focused through its view, which puts the cursor back too
    if (before?.isConnected && before.closest(".wbe-ve-layer") && !before.wbeFocus)
      before.focus({ preventScroll: true });
    else if (before?.isConnected && before.wbeFocus) before.wbeFocus();
    else root.wbeFocus?.();
  };
  const finish = (run) => {
    const result = run?.();
    if (result === false) return;
    if (typeof result === "string") {
      problem.textContent = result;
      problem.hidden = false;
      // Back to where it can be put right, unless onSubmit has already chosen the field
      if (!form.querySelector(".wbe-ve-dialog-content").contains(document.activeElement)) focusFirst();
      problem.scrollIntoView({ block: "nearest" });
      return;
    }
    close();
  };
  const form = el(
    "div",
    {
      class: `wbe-ve-dialog${wide ? " wbe-ve-dialog-wide" : ""}`,
      role: "dialog",
      "aria-modal": "true",
      "aria-labelledby": titleId,
    },
    el("div", { id: titleId, class: "wbe-ve-title", role: "heading", "aria-level": "2" }, title),
    el("div", { class: "wbe-ve-dialog-content" }, content, problem),
    el(
      "div",
      { class: "wbe-ve-dialog-buttons" },
      actions.map(({ label, run, danger }) =>
        el(
          "button",
          {
            type: "button",
            class: `wbe-ve-button${danger ? " wbe-ve-button-danger" : ""}`,
            onclick: () => finish(run),
          },
          label
        )
      ),
      el("span", { class: "wbe-ve-spacer" }),
      el("button", { type: "button", class: "wbe-ve-button", onclick: close }, onSubmit ? "Cancel" : "Close"),
      onSubmit
        ? el(
            "button",
            { type: "button", class: "wbe-ve-button wbe-ve-button-main", onclick: () => finish(onSubmit) },
            submit
          )
        : null
    )
  );
  // Not a real form: the page and other features watch for forms being submitted
  form.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" || event.defaultPrevented || event.isComposing) return;
    if (!event.target.matches("input:not([type=file]), select")) return;
    event.preventDefault();
    if (onSubmit) finish(onSubmit);
  });
  const layer = el("div", { class: "wbe-ve-layer" }, form);
  layer.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close();
    } else if (event.key === "Tab" && !event.defaultPrevented) keepFocusInside(event, form);
  });
  root.append(layer);
  const focusFirst = () => {
    const fields = [
      ...form.querySelectorAll("[data-focus], .wbe-ve-dialog-content :is(input, textarea, select, .ProseMirror)"),
    ];
    const first =
      fields.find((input) => input.matches("[data-focus]")) || fields.find((input) => input.offsetParent !== null);
    (first || form.querySelector(".wbe-ve-button-main") || form.querySelector("button")).focus();
  };
  focusFirst();
  return { close, form, submit: () => finish(onSubmit) };
}

export function keepFocusInside(event, container) {
  const stops = [
    ...container.querySelectorAll("button, input, select, textarea, a[href], [contenteditable=true]"),
  ].filter((stop) => !stop.disabled && stop.offsetParent !== null && stop.tabIndex >= 0);
  if (!stops.length) return;
  const [first, last] = [stops[0], stops[stops.length - 1]];
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
}

/** A list of choices under a search box. The arrow keys move through it and Enter picks. */
function suggestions(input, pick) {
  const list = el("div", { class: "wbe-ve-results", role: "listbox", id: newId() });
  let current = -1;
  let shown = [];
  input.setAttribute("role", "combobox");
  input.setAttribute("aria-controls", list.id);
  input.setAttribute("aria-expanded", "false");
  input.setAttribute("autocomplete", "off");
  const options = () => [...list.querySelectorAll("[role=option]")];
  const move = (to) => {
    const all = options();
    if (!all.length) return;
    current = (to + all.length) % all.length;
    all.forEach((option, index) => option.setAttribute("aria-selected", String(index === current)));
    input.setAttribute("aria-activedescendant", all[current].id);
    all[current].scrollIntoView({ block: "nearest" });
  };
  input.addEventListener("keydown", (event) => {
    if (event.key === "ArrowDown") move(current + 1);
    else if (event.key === "ArrowUp") move(current - 1);
    else if (event.key === "Enter" && current >= 0) options()[current].click();
    else return;
    event.preventDefault();
  });
  return {
    list,
    /** Picks the one the arrow keys are on, if any. */
    pickCurrent: () => options()[current]?.click(),
    message(text) {
      current = -1;
      input.removeAttribute("aria-activedescendant");
      input.setAttribute("aria-expanded", "false");
      list.replaceChildren(text ? el("p", { role: "status" }, text) : ""); // (text can be waiting(…))
    },
    /** heading goes above the items. */
    show(items, heading = "") {
      // People may be added while the arrow keys are on one of them
      const kept = current >= 0 ? shown[current]?.Name : "";
      current = -1;
      shown = items.map(({ value }) => value);
      input.removeAttribute("aria-activedescendant");
      input.setAttribute("aria-expanded", String(items.length > 0));
      list.replaceChildren(
        heading ? el("p", { role: "status" }, heading) : "",
        ...items.map(({ title, detail, value }) =>
          el(
            "button",
            {
              type: "button",
              role: "option",
              id: newId(),
              tabindex: "-1",
              "aria-selected": "false",
              onclick: () => pick(value),
            },
            el("strong", {}, title),
            detail ? el("span", {}, detail) : null
          )
        )
      );
      const index = kept ? shown.findIndex((value) => value?.Name === kept) : -1;
      if (index >= 0) move(index);
    },
  };
}

/* ---------- Links ---------- */

const DATES_KEY = "wbe_visual_editor_link_dates"; // whether the last link had its person's dates
const SHOWN = 8; // people at first, and how many more each time
// Years and a place that were changed in the link box, kept until the page is left
let ownLook = null;

const button = (label, onclick, className = "") =>
  el("button", { type: "button", class: `wbe-ve-button ${className}`.trim(), onclick }, label);

/** "born 1811–1891, in Tennessee or Ohio" */
const describeStep = ({ from, to, place }) =>
  [
    from && to ? `born ${from}–${to}` : from ? `born from ${from}` : to ? `born up to ${to}` : "",
    place ? `in ${place.split(/,\s*/).join(" or ")}` : "",
  ]
    .filter(Boolean)
    .join(", ");

/** Where to search, the narrowest first. */
function searchSteps({ from, to, regions, countries }) {
  const steps = [
    { from, to, place: regions.join(", ") },
    { from, to, place: countries.join(", ") },
    { from, to, place: "" },
    { from: 0, to: 0, place: "" },
  ];
  const isNew = (step, index) => !steps.slice(0, index).some((other) => describeStep(other) === describeStep(step));
  return steps.filter((step, index) => (step.place || index > 1) && isNew(step, index));
}

/**
 * before is the text in front of the link, which may say who it's for ("his wife"). ownId is the ID of the page's person,
 * and userId the member's.
 * onDone({target, external, text}) or onDone(null) to take the link away.
 */
export function linkDialog(root, { link, text, before = "", ownId = "", userId = "", onDone }) {
  const target = el("input", {
    type: "text",
    spellcheck: "false",
    dir: "auto",
    "data-focus": true,
    placeholder: "Name, WikiTree ID, page or web address",
    value: link?.target || "",
  });
  const words = el("input", { type: "text", dir: "auto", value: text || "" });
  let ownWords = Boolean(text);
  words.addEventListener("input", () => (ownWords = true));

  /* ----- The dates after the name ----- */

  const withDates = el("input", { type: "checkbox" });
  const datesText = el("span", {});
  const datesRow = el("label", { class: "wbe-ve-check", hidden: true }, withDates, datesText);
  let dates = "";
  const wordsWithoutDates = () =>
    dates && words.value.endsWith(dates) ? words.value.slice(0, -dates.length) : words.value;
  const applyDates = (isOn) => {
    const plain = wordsWithoutDates().trim() || (linked && describePerson(linked).name) || "";
    words.value = isOn && plain ? plain + dates : plain;
  };
  let linked = null; // the person the link goes to, once that's known
  /** isNew is for someone just picked, who gets the dates if the last one did. */
  const setLinked = (person, isNew) => {
    if (person?.Name && person.Name === linked?.Name && datesAfterName(person) === dates) return;
    const plain = wordsWithoutDates();
    if (plain !== words.value) words.value = plain;
    linked = person;
    dates = person ? datesAfterName(person) : "";
    datesRow.hidden = !dates;
    if (!dates) return;
    datesText.textContent = `Include the dates:${dates}`;
    withDates.checked = words.value.endsWith(dates) || (isNew && localStorage.getItem(DATES_KEY) === "1");
    if (withDates.checked) applyDates(true);
  };
  withDates.addEventListener("change", () => {
    localStorage.setItem(DATES_KEY, withDates.checked ? "1" : "0");
    applyDates(withDates.checked);
  });

  const choose = (person) => {
    // Words that are only the ID that was wrong aren't worth keeping
    const shown = words.value.trim();
    const isOnlyId = [target.value.trim(), readTarget(target.value).target, link?.target].includes(shown);
    stop();
    target.value = person.Name;
    if (!ownWords || !shown || isOnlyId) words.value = describePerson(person).name;
    results.message(`Links to ${describePerson(person).name} (${person.Name})`);
    const id = profileIdOf(person.Name);
    setLinked(person, true);
    if (!knownProfiles.get(id)?.person) {
      const wasChosen = latest;
      knownProfiles.set(id, { status: "found", name: person.Name, ...(person.shown ? {} : { person }) });
      // Someone on the page whose dates haven't come yet
      if (person.shown) {
        familyLookUp.then(() => {
          const full = knownProfiles.get(id)?.person;
          if (full && wasChosen === latest) setLinked(full, true);
        });
      }
    }
    words.focus();
  };
  const results = suggestions(target, choose);

  /* ----- Who to offer ----- */

  const page = readPage(document, ownId);
  // Words that were selected can be the name to look for ("Andrew Brown"), or say who it is ("his wife")
  const selected =
    !link && /^\p{Lu}/u.test(text || "") && text.trim().split(/\s+/).length < 7 && !readHint(text) ? text.trim() : "";
  const hint = readHint(`${before} ${selected ? "" : text || ""}`);
  const familyIds = page.family.map(({ id }) => id);
  const familyLookUp = lookUpProfiles(familyIds).catch((error) =>
    console.warn("[Visual editor] family not looked up", error)
  );
  let saved = { people: [], ids: [] };
  let latest = 0;
  let warnedOf = "";
  let lastLength = target.value.length;
  let timer = null;
  let search = null; // of WikiTree, for what's typed now
  let found = [];
  let visible = SHOWN;
  let status = ""; // what's said above the people
  const stop = () => {
    latest++;
    clearTimeout(timer);
    search = null;
    found = [];
    status = "";
    visible = SHOWN;
    more.replaceChildren();
  };
  const more = el("div", { class: "wbe-ve-more" });

  const queryNow = () => readQuery(target.value.trim() ? readTarget(target.value).target : selected, page.surnames);
  const localPeople = (query) =>
    findLocal(everyoneKnown(page, saved.people), query, { hint, look: whereToLook(page, hint, query.year), page });

  /** Shows the people here, then the ones found, and what can be done to get more. */
  const render = (query, local) => {
    const here = new Set(local.people.map(({ person }) => person.Name));
    const all = [...local.people, ...found.filter((person) => !here.has(person.Name)).map((person) => ({ person }))];
    const items = all.slice(0, visible).map(({ person, label }) => personItem(person, label));
    if (items.length) results.show(items, typeof status === "string" ? status : "");
    else results.message(status);
    const isName = !query.id && query.words.length > 0;
    const showMore = () => {
      const first = results.list.querySelectorAll("[role=option]").length;
      visible += SHOWN;
      if (all.length <= first) searchWikiTree(query, latest);
      else render(query, local);
      results.list.querySelectorAll("[role=option]")[first]?.scrollIntoView({ block: "nearest" });
    };
    const hasMore = all.length > items.length || search?.hasMore();
    more.replaceChildren(
      ...[
        hasMore && items.length ? button("Show more people", showMore) : null,
        isName && !search
          ? button(`Search WikiTree for ${[query.first, query.last].filter(Boolean).join(" ")}`, () =>
              searchWikiTree(query, latest)
            )
          : null,
      ].filter(Boolean)
    );
    if (typeof status !== "string" && items.length) more.prepend(status);
  };

  const searchWikiTree = async (query, turn) => {
    const isFirst = !search;
    if (isFirst) {
      const steps = ownLook && !query.year ? [ownLook] : searchSteps(whereToLook(page, hint, query.year));
      search = createPeopleSearch(query, steps);
    }
    const mine = search;
    status = waiting("Searching WikiTree…");
    render(query, localPeople(query));
    more.querySelectorAll("button").forEach((each) => (each.disabled = true));
    try {
      const { people, step } = await mine.next();
      if (turn !== latest || mine !== search) return;
      if (!isFirst || visible > SHOWN) visible = Math.max(visible, found.length + people.length);
      // "Andrew" before "Charles Andrew"
      const isFirstName = (person) => fold(person.FirstName).startsWith(fold(query.first.split(" ")[0]));
      found.push(...people.filter(isFirstName), ...people.filter((person) => !isFirstName(person)));
      const where = step && describeStep(step);
      status = people.length
        ? `Searched WikiTree for people ${where || "of any time and place"}:`
        : found.length
        ? "No one else found."
        : `No one found${
            ownLook && where
              ? ` ${where}. Try other years or another place in the search settings`
              : ". Try fewer names, or another spelling"
          }.`;
    } catch (error) {
      console.error("[Visual editor] search failed", error);
      if (turn !== latest) return;
      search = null;
      status = "WikiTree's search didn't answer. You can still type a WikiTree ID, such as Smith-1.";
    }
    render(query, localPeople(query));
  };

  /** Says what's wrong with an ID, with the profiles that may have been meant. */
  const suggestFor = async (wrongId, message, turn) => {
    results.message(message);
    const ids = similarProfiles(wrongId);
    if (!ids.length) return;
    await lookUpProfiles(ids);
    if (turn !== latest) return;
    const people = new Map();
    for (const id of ids) {
      const person = knownProfiles.get(id)?.person;
      if (person?.Name) people.set(person.Name, person);
    }
    if (people.size)
      results.show(
        [...people.values()].map((person) => personItem(person)),
        `${message} Did you mean:`
      );
  };

  const lookUpId = async (id, turn) => {
    try {
      await lookUpProfiles([id]);
      if (turn !== latest) return;
      const known = knownProfiles.get(id);
      if (known?.status === "missing") await suggestFor(id, `There's no profile ${id}.`, turn);
      else if (known?.person?.Name) {
        status = "";
        render(queryNow(), localPeople(queryNow()));
        setLinked(known.person, !link || profileIdOf(link.target) !== id);
      } else results.message("");
    } catch (error) {
      console.error("[Visual editor] search failed", error);
      if (turn === latest) results.message("WikiTree didn't answer, so this ID hasn't been checked.");
    }
  };

  /** Offers the people here at once, and asks WikiTree after a pause if they aren't likely to be enough. */
  const update = () => {
    stop();
    const turn = latest;
    // (not pasted, or there already)
    const isTyping = Math.abs(target.value.length - lastLength) === 1;
    lastLength = target.value.length;
    const after = (wait, run) => (timer = setTimeout(() => turn === latest && run(), wait));
    const { target: value, external, problem } = readTarget(target.value);
    const id = profileIdOf(value.replace(/#.*/, ""));
    if (!id || id !== linked?.Name) setLinked(null);
    if (external || /^(?:https?:)?\/\/|^#|^:?[\w ]+:/.test(value)) {
      results.message(external ? "This will be a link to another website." : problem || "");
      return;
    }
    if (problem) {
      results.message(problem);
      after(450, () => suggestFor(value.replace(/#.*/, ""), problem, turn).catch(() => {}));
      return;
    }
    const query = queryNow();
    const local = localPeople(query);
    const isFamily = !query.id && !query.words.length;
    if (isFamily && local.people.some(({ from }) => from === "family")) status = "Family on this page:";
    render(query, local);
    if (query.id) {
      const exact = id && knownProfiles.get(id);
      if (exact?.person) setLinked(exact.person, !link || profileIdOf(link.target) !== id);
      // Only once the number has stopped growing
      if (id) after(exact ? 0 : isTyping ? 900 : 100, () => lookUpId(id, turn));
      else if (!local.people.length) after(450, () => nameSavedIds(query, turn));
      return;
    }
    // A single name is usually the start of two, and would find thousands of people
    const isWhole =
      query.first &&
      query.last.length > 1 &&
      (target.value.trim() || query.words.every((word) => /^\p{Lu}|^(?:de|van|von|der|la|le|du)$/u.test(word)));
    if (!isWhole || local.isSure) return;
    // (longer when someone here could be who's being typed)
    after(local.people.length ? 1500 : 600, async () => {
      await nameSavedIds(query, turn);
      if (turn === latest && !localPeople(query).isSure) searchWikiTree(query, turn);
    });
  };

  /** Profiles seen before, of which only the ID was saved, are asked about together if they have this last name. */
  const nameSavedIds = async (query, turn) => {
    const name = fold(query.id ? query.id.name : query.last);
    const ids = saved.ids.filter((id) => fold(id.replace(/-\d+$/, "")) === name && !knownProfiles.has(id));
    if (!ids.length) return;
    await lookUpProfiles(ids).catch(() => {});
    if (turn === latest) render(query, localPeople(query));
  };

  /* ----- Search settings ----- */

  const from = el("input", { type: "text", inputmode: "numeric", maxlength: "4" });
  const to = el("input", { type: "text", inputmode: "numeric", maxlength: "4" });
  const place = el("input", { type: "text", placeholder: "Anywhere" });
  const fillSettings = () => {
    const look = ownLook || whereToLook(page, hint);
    from.value = look.from || "";
    to.value = look.to || "";
    place.value = ownLook ? ownLook.place : look.regions.join(", ");
    reset.hidden = !ownLook;
  };
  const changeSettings = (values) => {
    ownLook = values;
    reset.hidden = !ownLook;
    if (!values) fillSettings();
    update();
    const query = queryNow();
    if (query.id || !query.words.length || search) return;
    clearTimeout(timer);
    const turn = latest;
    timer = setTimeout(() => turn === latest && searchWikiTree(query, turn), 700);
  };
  const reset = button("Use this profile's dates and places", () => changeSettings(null));
  const readSettings = () => ({ from: Number(from.value) || 0, to: Number(to.value) || 0, place: place.value.trim() });
  const settings = el(
    "details",
    { class: "wbe-ve-search-settings" },
    el("summary", {}, "Search settings"),
    el("div", { class: "wbe-ve-row" }, field("Born from", from), field("Born up to", to)),
    field("Birth place", place, "More than one can be given, with commas between them"),
    el(
      "div",
      { class: "wbe-ve-more" },
      button("Any time, anywhere", () => {
        [from, to, place].forEach((input) => (input.value = ""));
        changeSettings(readSettings());
      }),
      reset
    )
  );
  [from, to, place].forEach((input) => {
    input.addEventListener("input", () => changeSettings(readSettings()));
    // (Enter is for the search here, not for adding the link)
    input.addEventListener("keydown", (event) => event.key === "Enter" && event.preventDefault());
  });
  fillSettings();

  target.addEventListener("input", update);

  const dialog = openDialog(root, {
    title: link ? "Edit link" : "Add a link",
    submit: link ? "Change link" : "Add link",
    content: el(
      "div",
      {},
      field(
        "Link to",
        target,
        "Type a name to search for a person, or paste a web address. For another kind of page on WikiTree, start with Space:, Category:, Help: or Project:"
      ),
      results.list,
      more,
      settings,
      field("Words to show", words),
      datesRow
    ),
    actions: link ? [{ label: "Remove link", run: () => onDone(null) }] : [],
    onClose: () => stop(),
    onSubmit() {
      results.pickCurrent();
      const { target: to, external, problem } = readTarget(target.value);
      if (!to) return "Say where the link goes: a person, a page or a web address.";
      // (a profile that's been found is right, whatever its ID looks like)
      if (problem && knownProfiles.get(profileIdOf(to))?.status !== "found") return problem;
      if (/[[\]|{}<>\n]/.test(to) || (external && /\s/.test(to)))
        return "That address has characters in it that would break the link.";
      if (!external && !profileIdOf(to) && !/[:#/]/.test(to))
        return "Pick a person from the list, type a WikiTree ID such as Smith-1, or give a web address such as example.com.";
      const id = external ? "" : profileIdOf(to.replace(/#.*/, ""));
      if (id && id !== warnedOf && knownProfiles.get(id)?.status === "missing") {
        warnedOf = id; // (it may have been made since)
        return `There's no profile ${id}. Pick one from the list or change the ID, or press the button again to link to it anyway.`;
      }
      onDone({ target: to, external, text: words.value.trim() || (external ? to : knownName(to.replace(/^:/, ""))) });
      return undefined;
    },
  });
  if (!link?.external) update();
  // What's being looked up now only adds to what's shown, unless someone has been picked or WikiTree has been asked
  const refresh = () => {
    if (!dialog.form.isConnected || results.list.querySelector("[role=status]")?.textContent.startsWith("Links to "))
      return;
    const query = queryNow();
    if (search || readTarget(target.value).problem || readTarget(target.value).external || /:/.test(target.value))
      return;
    if (!query.id) render(query, localPeople(query));
  };
  familyLookUp.then(refresh);
  readSavedPeople(userId)
    .then((people) => {
      saved = people;
      refresh();
    })
    .catch((error) => console.warn("[Visual editor] saved people not read", error));
}

const knownName = (id) => {
  const person = knownProfiles.get(profileIdOf(id))?.person;
  return (person && describePerson(person).name) || id;
};

/** label says who they are here: "Wife", "On your watchlist". */
function personItem(person, label = "") {
  const { name, dates, place } = describePerson(person);
  return {
    title: `${name}${dates ? ` (${dates})` : ""}`,
    detail: [label, person.Name, place].filter(Boolean).join(" · "),
    value: person,
  };
}

/* ---------- Sources ---------- */

/**
 * A small editor for a source's text, so that it needs no wikitext either. An address or citation pasted into it while
 * it's empty is turned into WikiTree's template for it, where there is one, as Paste sources does.
 * onTable is called when there's a table in it, which needs more room.
 */
function sourceEditor(content, root, onTable) {
  const { doc: read, origins } = readWikitext(content);
  const doc = withApostrophes(read, origins);
  const place = el("div", { class: "wbe-ve-mini" });
  const buttons = [
    ["B", "Bold", schema.marks.strong],
    ["I", "Italics", schema.marks.em],
  ].map(([label, title, mark]) => {
    const button = el(
      "button",
      { type: "button", class: `wbe-ve-tool wbe-ve-tool-${title.toLowerCase()}`, title, "aria-label": title },
      label
    );
    button.addEventListener("mousedown", (event) => event.preventDefault());
    button.addEventListener("click", () => {
      toggleStyle(mark)(view.state, view.dispatch);
      view.focus();
    });
    return { button, mark };
  });
  const tidied = el("p", { class: "wbe-ve-note", role: "status", hidden: true });
  const isEmpty = () => !view.state.doc.textContent.trim() && !writeWikitext(view.state.doc, origins).trim();
  const fill = (text) =>
    view.dispatch(
      view.state.tr.replaceWith(
        0,
        view.state.doc.content.size,
        withApostrophes(readWikitext(text, origins).doc, origins).content
      )
    );
  const ui = {
    tidyPaste(pasted) {
      const tidy = isEmpty() && tidySource(pasted.trim(), dataTables.sources);
      if (!tidy?.isChanged) return null;
      const keep = el(
        "button",
        {
          type: "button",
          class: "wbe-ve-button",
          onclick() {
            fill(pasted.trim());
            tidied.hidden = true;
            view.focus();
          },
        },
        "Keep what I pasted"
      );
      tidied.replaceChildren("Changed to WikiTree's own way of writing it. ", keep);
      tidied.hidden = false;
      return tidy.text.trim();
    },
    editLink: (editor) => root.wbeEditLink(editor),
    editItem: (editor, pos, node) => root.wbeEditItem(editor, pos, node),
    onChange(editor) {
      buttons.forEach(({ button, mark }) =>
        button.setAttribute("aria-pressed", String(isMarkActive(editor.state, mark)))
      );
      tableBar.update(editor.state);
      showTable(editor.state.doc);
    },
  };
  const link = el("button", { type: "button", class: "wbe-ve-tool", title: "Link" }, "Link");
  link.addEventListener("mousedown", (event) => event.preventDefault());
  link.addEventListener("click", () => ui.editLink(view));
  const table = el("button", { type: "button", class: "wbe-ve-tool", title: "Add a table" }, "Table");
  table.addEventListener("mousedown", (event) => event.preventDefault());
  table.addEventListener("click", () =>
    tableDialog(root, (rows, hasHeadings) => insertBlocks(view, [tableFromRows(rows, hasHeadings)]))
  );
  const tableBar = createTableBar(root, () => view, root.wbeOpenWizard && (() => root.wbeOpenWizard(view, origins)));
  const showTable = (now) => {
    let hasTable = false;
    now.descendants((node) => {
      if (node.type === schema.nodes.table) hasTable = true;
      return !hasTable;
    });
    if (hasTable) onTable();
  };
  const dom = el(
    "div",
    { class: "wbe-ve-mini-editor" },
    el(
      "div",
      { class: "wbe-ve-mini-tools" },
      buttons.map(({ button }) => button),
      link,
      table
    ),
    tableBar.dom,
    place,
    tidied
  );
  const view = createEditor(place, doc, ui, { label: "Source", origins });
  return { dom, view, read: () => writeWikitext(view.state.doc, origins), showTable: () => showTable(view.state.doc) };
}

/**
 * Adds or edits a source.
 * onDone gets {content, name} for a source with its own text, {reuse: source} to use another again, {move: item} for one
 * of unnumbered (see listedSources in changes.js), or {listed} with inline content for one that only goes in the list.
 */
export function sourceDialog(root, { source, sources, unnumbered = [], uses = 1, onDone, onRemove }) {
  let dialog = null;
  // (it stays big, so that nothing jumps about when a table is deleted)
  const makeBig = () => dialog?.form.classList.add("wbe-ve-dialog-source");
  const editor = sourceEditor(source?.content || "", root, makeBig);
  const name = el("input", { type: "text", spellcheck: "false", value: source?.name || "", placeholder: "Optional" });
  const nameField = field(
    "Short name",
    name,
    "Only needed for using this source more than once, for example: 1880 census"
  );
  const listed = el("input", { type: "checkbox", onchange: () => (nameField.hidden = listed.checked) });
  const own = el(
    "div",
    { class: "wbe-ve-source" },
    el("p", { class: "wbe-ve-label" }, source ? "What the source says" : "Paste or type the source"),
    editor.dom,
    source
      ? null
      : el(
          "p",
          { class: "wbe-ve-help" },
          "Addresses from Find a Grave, FamilySearch, Ancestry, Wikipedia and some others become WikiTree's own links when you paste them."
        ),
    source
      ? null
      : el("label", { class: "wbe-ve-tick" }, listed, " List it under Sources only, with no number in the text"),
    nameField
  );
  const others = source ? [] : sources.filter((other) => other.content.trim());
  let chosen = null; // {reuse} or {move}
  const choice = (result, text) => {
    const pick = () => (chosen = result);
    const radio = el("input", { type: "radio", name: "wbeVeReuse", onchange: pick });
    const choose = () => {
      pick();
      dialog.submit();
    };
    return el("label", { ondblclick: choose }, radio, el("span", {}, text));
  };
  const reuseList = el(
    "div",
    { class: "wbe-ve-reuse" },
    others.map((other) => choice({ reuse: other }, `${other.number}. ${getInlineText(other.content)}`)),
    unnumbered.length
      ? el(
          "p",
          { class: "wbe-ve-label" },
          others.length
            ? "Also listed under Sources, with no number in the text. "
            : "Listed under Sources, with no number in the text. ",
          "Choosing one moves it into the text."
        )
      : null,
    unnumbered.map((item) => choice({ move: item }, getInlineText(item.content)))
  );
  // Mostly, the source is one that's here already
  const hasOthers = others.length + unnumbered.length > 0;
  let mode = hasOthers ? "again" : "new";
  own.hidden = mode !== "new";
  reuseList.hidden = mode === "new";
  const tab = (value, label) =>
    el(
      "button",
      {
        type: "button",
        class: "wbe-ve-tab",
        "aria-pressed": String(value === mode),
        onclick(event) {
          mode = value;
          own.hidden = mode !== "new";
          reuseList.hidden = mode === "new";
          event.target.parentElement
            .querySelectorAll("button")
            .forEach((button) => button.setAttribute("aria-pressed", String(button === event.target)));
          if (mode === "new") editor.view.focus();
        },
      },
      label
    );
  const tabs = hasOthers
    ? el("div", { class: "wbe-ve-tabs" }, tab("again", "Use one that's already here"), tab("new", "New source"))
    : null;
  const note =
    uses > 1
      ? el("p", { class: "wbe-ve-note" }, `This source is used in ${uses} places. Changes show in all of them.`)
      : null;
  dialog = openDialog(root, {
    title: source ? "Edit source" : "Add a source",
    submit: source ? "Save source" : "Add source",
    wide: true,
    content: el("div", {}, tabs, note, own, reuseList),
    actions: onRemove ? [{ label: uses > 1 ? "Remove from here" : "Remove source", danger: true, run: onRemove }] : [],
    onClose: () => editor.view.destroy(),
    onSubmit() {
      if (mode === "again") {
        if (!chosen) return "Choose one of the sources first.";
        onDone(chosen);
        return undefined;
      }
      let content = editor.read();
      // A whole citation was pasted, tags and all
      const pasted = content.trim().match(/^<ref[^<>]*>[\s\S]*<\/ref\s*>$/i);
      if (pasted && (content.match(/<ref/gi) || []).length === 1) {
        const ref = readRef(content.trim());
        content = ref.content;
        if (!name.value.trim()) name.value = ref.name;
      }
      if (!content.trim()) return "This source is empty. Say where the information is from.";
      if (/<\/?ref[\s>]/i.test(content)) return "A source can't have another source inside it.";
      if (listed.checked) {
        const line = readInlineFragment(content.trim().replace(/\s*\n\s*/g, " "));
        if (!line || /^[*#:;{|]/m.test(content.trim().replace(/^\{\{/, "")))
          return "A source in the list has to be one paragraph, without a table or a list in it.";
        onDone({ listed: line });
        return undefined;
      }
      const newName = name.value.trim();
      if (/[<>"/]/.test(newName) || /^\d+$/.test(newName))
        return "A short name needs at least one letter, and can't have < > \" or / in it.";
      if (sources.some((other) => other !== source && other.name === newName && newName))
        return `Another source is already called “${newName}”.`;
      if (source && uses > 1 && !newName) return "This source is used more than once, so it needs a name.";
      onDone({ content, name: newName });
      return undefined;
    },
  });
  editor.showTable();
}

/* ---------- Templates and stickers ---------- */

const TEMPLATE_GROUPS = [
  ["Stickers", /^sticker$/i],
  ["Project boxes", /^project box$/i],
  ["Note and other boxes", /box$/i],
  ["Links to other sites", /^external link$/i],
  ["Other", /./],
];
const UNUSED = /^(?:Deprecated|Retired|Delete|System|Unknown|Dormant|Development)$/i;

// The edit page's menu has an entry for each of these: WikiTree+'s name for the kind, and what to call it here
const PICKER_TITLES = {
  "Project Box": "Add a project box",
  Sticker: "Add a sticker",
  "Profile Box": "Add a research note box",
  "External Link": "Add an external link",
};

/** kind is one of PICKER_TITLES, or nothing for every kind. */
export async function templatePicker(root, onPick, kind) {
  const search = el("input", { type: "search", "data-focus": true, placeholder: "Search, for example: Died Young" });
  const list = suggestions(search, (template) => {
    dialog.close();
    onPick(template);
  });
  list.list.classList.add("wbe-ve-results-tall");
  const dialog = openDialog(root, {
    title: PICKER_TITLES[kind] || "Add a sticker, box or template",
    content: el("div", {}, field("Find", search), list.list),
    wide: true,
  });
  list.message(waiting("Loading…"));
  try {
    await dataTablesLoad("VisualEditor");
  } catch (error) {
    console.error("[Visual editor] templates not loaded", error);
  }
  const groupOf = (template) => TEMPLATE_GROUPS.findIndex(([, type]) => type.test(template.type || "Other"));
  const all = (dataTables.templates || [])
    .filter((template) => !kind || (template.type || "").toLowerCase().includes(kind.toLowerCase()))
    .filter(
      (template) =>
        !UNUSED.test(template.status || "") &&
        !/^(?:internal|categoryinfobox|category templates|navigation box)/i.test(template.type || "")
    )
    .map((template) => ({
      template,
      group: groupOf(template),
      words: `${template.name} ${template.group} ${template.subgroup}`.toLowerCase(),
    }))
    .sort((a, b) => a.group - b.group || a.template.name.localeCompare(b.template.name));
  const show = () => {
    const words = search.value.toLowerCase().split(/\s+/).filter(Boolean);
    const found = all.filter((item) => words.every((word) => item.words.includes(word)));
    const starts = (item) => (words.length && item.template.name.toLowerCase().startsWith(words.join(" ")) ? 0 : 1);
    found.sort((a, b) => starts(a) - starts(b));
    if (!found.length) list.message(all.length ? "Nothing found." : "The list of templates couldn't be loaded.");
    else {
      list.show(
        found.slice(0, 80).map(({ template }) => ({
          title: template.name,
          detail: [template.type, getInlineText(template.help || "").slice(0, 140)].filter(Boolean).join(" · "),
          value: template,
        }))
      );
    }
  };
  search.addEventListener("input", show);
  if (search.isConnected) show();
}

/** Which of the page's templates to edit. items are {name, detail, value}. */
export function chooseTemplate(root, items, onPick) {
  const search = el("input", { type: "search", "data-focus": true });
  const list = suggestions(search, (value) => {
    close();
    onPick(value);
  });
  list.list.classList.add("wbe-ve-results-tall");
  const { close } = openDialog(root, {
    title: "Edit which template?",
    content: el("div", {}, field("Find", search), list.list),
  });
  const show = () => {
    const words = search.value.toLowerCase().split(/\s+/).filter(Boolean);
    const found = items.filter(({ name, detail }) =>
      words.every((word) => `${name} ${detail}`.toLowerCase().includes(word))
    );
    if (found.length) list.show(found.map(({ name, detail, value }) => ({ title: name, detail, value })));
    else list.message("Nothing found.");
  };
  search.addEventListener("input", show);
  show();
}

const isTrue = (pattern, value) => pattern.test(value || "");

/** The pictures collected for stickers. onPick gets {template, params, note, picture}. */
export async function stickerImageDialog(root, onPick) {
  const search = el("input", {
    type: "search",
    "data-focus": true,
    placeholder: "blacksmith, nurse, Methodist, medal…",
  });
  const kind = el(
    "select",
    {},
    KINDS.map(({ id, label }) => el("option", { value: id }, label))
  );
  const count = el("p", { class: "wbe-ve-help", role: "status" }, waiting("Loading…"));
  const list = el("div", { class: "wbe-ve-pictures" });
  const { close, form } = openDialog(root, {
    title: "Find a sticker image",
    wide: true,
    content: el(
      "div",
      {},
      el("div", { class: "wbe-ve-row" }, field("What it shows", search), field("Kind of sticker", kind)),
      count,
      list
    ),
  });
  form.classList.add("wbe-ve-dialog-full");
  let stickers;
  try {
    stickers = await import(/* webpackChunkName: "sticker-picker" */ "../wtPlus/stickerPicker");
  } catch (error) {
    console.error("[Visual editor] sticker images not loaded", error);
    count.textContent = "The pictures couldn't be loaded. Reload the page and try again.";
    return;
  }
  const card = (sticker) =>
    el(
      "button",
      {
        type: "button",
        title: sticker.also ? `Also: ${sticker.also}` : null,
        onclick() {
          close();
          onPick({
            template: sticker.template,
            params: sticker.params,
            note: sticker.note || (sticker.suggested ? stickers.SUGGESTED : ""),
            picture: stickers.picture(sticker),
          });
        },
      },
      el("span", { class: "wbe-ve-picture" }, stickers.picture(sticker)),
      el("strong", {}, sticker.name),
      el(
        "span",
        {},
        sticker.params.text ||
          (/^(?:Occupation|Religion)$/.test(sticker.template) ? "Add your own wording" : sticker.template)
      )
    );
  const show = () => {
    const found = findStickers(stickers.allStickers, search.value, kind.value);
    count.textContent = found.length
      ? `${found.length === 1 ? "1 picture" : `${found.length} pictures`}. Click one to use it.`
      : "Nothing found. Try another word, or All.";
    list.replaceChildren(...found.map(card));
    list.scrollTop = 0;
  };
  search.addEventListener("input", debounce(show, 120));
  kind.addEventListener("change", show);
  show();
}

/** A template as a form. onDone gets its new wikitext. picture and hint are shown above the form. */
export function templateDialog(root, { raw, isNew, onDone, onRemove, onRaw, picture, hint }) {
  const { name, params } = readTemplate(raw);
  const definition = findTemplate(name);
  const props = (definition?.prop || []).map((prop) => ({
    ...prop,
    key: prop.numbered ? String(prop.numbered) : prop.name,
  }));
  const given = new Map(params.map((param) => [param.name, param.value]));
  const inputs = [];
  const makeField = (key, prop) => {
    // A numbered value can be written by its name too
    const written = prop && !given.has(key) && given.has(prop.name) ? prop.name : key;
    const value = given.get(written) ?? "";
    given.delete(written);
    let choices = (prop?.values || []).flatMap((choice) => String(choice).split(/\s*;\s*/)).filter(Boolean);
    if (!choices.length && /^type(?:yes|no)$/i.test(prop?.type || "")) choices = [prop.type.slice(4).toLowerCase()];
    let input;
    if (choices.length && (!value || choices.includes(value))) {
      input = el(
        "select",
        {},
        el("option", { value: "" }, "—"),
        choices.map((choice) => el("option", { value: choice }, choice))
      );
      input.value = value;
    } else if (value.length > 80 || value.includes("\n")) {
      input = el("textarea", { rows: 3 });
      input.value = value;
    } else
      input = el("input", { type: "text", value, placeholder: prop?.example ? `For example: ${prop.example}` : null });
    inputs.push({ key: written, input, value, required: isTrue(/^required$/i, prop?.usage), label: prop?.name || key });
    const label = `${prop?.name || (/^\d+$/.test(key) ? `Value ${key}` : key)}${
      isTrue(/^required$/i, prop?.usage) ? " (required)" : ""
    }`;
    return field(label, input, prop?.help ? getInlineText(prop.help).slice(0, 260) : null);
  };
  const isGiven = (prop) => given.has(prop.key) || given.has(prop.name);
  const usable = props.filter((prop) => isGiven(prop) || !isTrue(/^(?:deprecated|defunct)$/i, prop.usage));
  const main = usable.filter((prop) => isGiven(prop) || isTrue(/^(?:required|preferred)$/i, prop.usage));
  const more = usable.filter((prop) => !main.includes(prop));
  const mainFields = main.map((prop) => makeField(prop.key, prop));
  const extraFields = more.map((prop) => makeField(prop.key, prop));
  const unknownFields = [...given.keys()].map((key) => makeField(key));
  openDialog(root, {
    title: `${templateKind(name)}: ${name}`,
    submit: isNew ? "Add it" : "Save",
    wide: true,
    content: el(
      "div",
      {},
      picture ? el("div", { class: "wbe-ve-picture" }, picture) : null,
      definition?.help ? el("p", { class: "wbe-ve-note" }, getInlineText(definition.help).slice(0, 420)) : null,
      hint ? el("p", { class: "wbe-ve-hint" }, hint) : null,
      mainFields,
      unknownFields,
      extraFields.length
        ? el("details", {}, el("summary", {}, `More choices (${extraFields.length})`), extraFields)
        : null,
      !inputs.length ? el("p", {}, "There's nothing to fill in for this one.") : null
    ),
    actions: [
      ...(onRemove ? [{ label: "Remove", danger: true, run: onRemove }] : []),
      { label: "Edit as wikitext", run: onRaw },
    ],
    onSubmit() {
      const unsafe = inputs.find(({ input, value }) => input.value !== value && !isSafeValue(input.value));
      if (unsafe) {
        unsafe.input.focus();
        return `“${unsafe.label}” has a | or {{ }} in it, which would break the template.`;
      }
      const missing = inputs.find(({ input, required }) => required && !input.value.trim());
      if (missing && isNew) {
        missing.input.focus();
        return `“${missing.label}” is needed.`;
      }
      const values = Object.fromEntries(
        inputs.filter(({ input, value }) => input.value.trim() !== value).map(({ key, input }) => [key, input.value])
      );
      onDone(writeTemplate(raw, values));
      return undefined;
    },
  });
}

/* ---------- Photos ---------- */

const PHOTO_SIDES = { left: "Left", center: "Center", right: "Right" };
const LINK_HELP = {
  block: "WikiTree ignores the side of an [[Image:…]]. Pick one and it's rewritten as {{Image}}, so it works.",
  paragraph:
    "WikiTree ignores the side of an [[Image:…]]. Pick one and it's rewritten as {{Image}}, on its own line above this paragraph.",
  "": "To put this photo on one side, take it out of the line it's in and add it on its own line.",
};

/**
 * A photo, new or already there. owner is the WikiTree ID whose photos can be picked. onDone gets the wikitext.
 * place is where a [[Image:…]] is: "block", "paragraph", or "" where it can't be made an {{Image}}.
 */
export function photoDialog(root, { raw, owner, place = "block", onDone, onRemove, onRaw }) {
  const old = raw ? readPhoto(raw) : { file: "", side: "right", size: "m", caption: "" };
  const isLink = isPhotoLink(raw || "");
  const file = el("input", {
    type: "text",
    spellcheck: "false",
    "data-focus": true,
    placeholder: "Smith-1.jpg",
    value: old.file,
  });
  const caption = el(old.caption.includes("\n") ? "textarea" : "input", { type: "text", rows: 3 });
  caption.value = old.caption;
  const sides = { ...(isLink && { "": "As it is now" }), ...PHOTO_SIDES };
  const side = el(
    "select",
    {},
    Object.entries(sides).map(([value, label]) => el("option", { value }, label))
  );
  side.value = old.side;
  const sizes = isLink
    ? [["", "As WikiTree shows it"]]
    : [
        ["s", "Small"],
        ["m", "Medium"],
        ["l", "Large"],
      ];
  const size = el(
    "select",
    {},
    [...sizes, ["px", "A width in pixels"]].map(([value, label]) => el("option", { value }, label))
  );
  const isWidth = /^\d+$/.test(old.size);
  size.value = isWidth ? "px" : old.size;
  const width = el("input", { type: "number", min: "20", max: "1000", step: "10", value: isWidth ? old.size : "250" });
  const widthField = field("Width", width);
  const showWidth = () => (widthField.hidden = size.value !== "px");
  size.addEventListener("change", showWidth);
  showWidth();

  const preview = el("div", { class: "wbe-ve-photo-preview" });
  let shown = null;
  const show = () => {
    const name = readPhotoName(file.value);
    if (name === shown) return;
    shown = name;
    preview.replaceChildren(isPhotoName(name) ? drawPicture(name, "That picture can't be shown. Check its name.") : "");
  };
  file.addEventListener("input", debounce(show, 500));
  show();

  let ownCaption = Boolean(old.caption);
  caption.addEventListener("input", () => (ownCaption = Boolean(caption.value.trim())));
  const list = el("div", { class: "wbe-ve-pictures wbe-ve-photos", hidden: true });
  const status = el("p", { class: "wbe-ve-help", role: "status" });
  const card = (photo) =>
    el(
      "button",
      {
        type: "button",
        "aria-label": photo.title || photo.file,
        onclick() {
          file.value = photo.file;
          if (!ownCaption && isSafeCaption(photo.title)) caption.value = photo.title;
          list.querySelectorAll("button").forEach((button) => button.removeAttribute("aria-pressed"));
          this.setAttribute("aria-pressed", "true");
          show();
        },
      },
      el(
        "span",
        { class: "wbe-ve-picture" },
        drawPicture(photo.file, /\.pdf$/i.test(photo.file) ? "PDF" : "No preview")
      ),
      el("span", {}, photo.title || photo.file)
    );
  const load = async () => {
    status.replaceChildren(waiting("Loading this profile's photos…"));
    try {
      const photos = await profilePhotos(owner);
      status.textContent = photos.length
        ? "Click one of this profile's photos, or type another's name:"
        : "This profile has no photos yet. You can use any photo that's on WikiTree.";
      list.replaceChildren(...photos.map(card));
      list.hidden = !photos.length;
    } catch (error) {
      console.error("[Visual editor] photos not loaded", error);
      status.textContent = "This profile's photos couldn't be loaded. You can still type a photo's name.";
    }
  };
  if (owner) load();

  openDialog(root, {
    title: raw ? "Photo" : "Add a photo",
    submit: raw ? "Save" : "Add photo",
    wide: true,
    content: el(
      "div",
      {},
      status,
      list,
      field(
        "Photo",
        file,
        "Its name on WikiTree, or the address of its page. A new photo has to be uploaded to WikiTree first."
      ),
      preview,
      field("Caption", caption),
      el(
        "div",
        { class: "wbe-ve-row" },
        isLink && !place ? null : field("Side", side),
        field("Size", size),
        widthField
      ),
      isLink ? el("p", { class: "wbe-ve-help" }, LINK_HELP[place]) : null
    ),
    actions: [
      ...(onRemove ? [{ label: "Remove", danger: true, run: onRemove }] : []),
      ...(onRaw ? [{ label: "Edit as wikitext", run: onRaw }] : []),
    ],
    onSubmit() {
      const name = readPhotoName(file.value);
      if ((!raw || name !== old.file) && !isPhotoName(name)) {
        file.focus();
        return "Type the photo's name on WikiTree, with its ending, such as Smith-1.jpg.";
      }
      const words = caption.value.trim();
      if ((words !== old.caption || (isLink && side.value)) && !isSafeCaption(words)) {
        caption.focus();
        return "The caption has a | or an unfinished link or template in it, which would break the photo.";
      }
      if (size.value === "px" && !/^[1-9]\d{1,3}$/.test(width.value)) {
        width.focus();
        return "Give the width in pixels, such as 250.";
      }
      const photo = {
        file: name,
        side: side.value,
        size: size.value === "px" ? width.value : size.value,
        caption: words,
      };
      return onDone(raw ? writePhoto(raw, photo) : newPhoto(photo));
    },
  });
}

/* ---------- Categories ---------- */

export const categoryName = (raw) =>
  raw
    .replace(/^\[\[\s*category\s*:\s*|\]\]$/gi, "")
    .split("|")[0]
    .replace(/_/g, " ")
    .trim();

/** WikiTree+'s kinds of category search, by the names that the edit page's menu uses for them. */
const CATEGORY_KINDS = {
  Any: { cib: "category", title: "Add a category", example: "Start typing a place, cemetery or topic" },
  Location: { cib: "location", title: "Add a location category", example: "Start typing a place: Leeds Yorkshire" },
  Cemetery: {
    cib: "cemetery",
    title: "Add a cemetery category",
    example: "Start typing a cemetery or its place: Oak Hill Alabama",
  },
  NameStudy: { cib: "nameStudy", title: "Add a One Name Study category", example: "Start typing a surname" },
};

export function categoryDialog(root, { raw, kind = "Any", onDone, onRemove }) {
  const { cib, title, example } = CATEGORY_KINDS[kind];
  const old = raw ? categoryName(raw) : "";
  const input = el("input", {
    type: "text",
    spellcheck: "false",
    "data-focus": true,
    value: old,
    placeholder: example,
  });
  const results = suggestions(input, (value) => {
    input.value = value;
    results.message("");
    input.focus();
  });
  let latest = 0;
  const search = debounce(async () => {
    const text = input.value.trim();
    const turn = ++latest;
    if (text.length < 3) {
      results.message("");
      return;
    }
    results.message(waiting("Searching…"));
    try {
      const { response } = await wtAPICatCIBSearch("VisualEditor", cib, encodeURIComponent(text));
      if (turn !== latest) return;
      const found = (response?.categories || []).filter((item) => !item.topLevel).slice(0, 40);
      if (found.length)
        results.show(
          found.map((item) => ({
            title: item.category,
            detail: [item.parent ? `in ${item.parent}` : "", item.location].filter(Boolean).join(" · "),
            value: item.category,
          }))
        );
      else results.message("No category found with those words. Check the name before you add it.");
    } catch (error) {
      console.error("[Visual editor] category search failed", error);
      if (turn === latest)
        results.message("The category search didn't answer. You can still type a category's exact name.");
    }
  }, 400);
  input.addEventListener("input", search);
  openDialog(root, {
    title: raw ? "Change category" : title,
    submit: raw ? "Change it" : "Add it",
    content: el("div", {}, field("Category", input), results.list),
    actions: onRemove ? [{ label: "Remove", danger: true, run: onRemove }] : [],
    onSubmit() {
      const name = input.value.trim().replace(/^\[*\s*(?:category\s*:)?\s*|\]+$/gi, "");
      if (!name) return "Type the category's name.";
      if (/[[\]{}|<>#\n]/.test(name)) return "A category's name can't have [ ] { } | < > or # in it.";
      if (name !== old)
        onDone(raw ? raw.replace(/(category\s*:\s*)[^|\]]*/i, (whole, start) => start + name) : `[[Category:${name}]]`);
      return undefined;
    },
  });
}

/* ---------- Tables ---------- */

async function rowsFromFile(file) {
  if (/\.(?:csv|tsv|txt)$/i.test(file.name)) return rowsFromText(await file.text());
  const XLSX = await import("xlsx");
  const workbook = XLSX.read(await file.arrayBuffer(), { type: "array" });
  return XLSX.utils.sheet_to_json(workbook.Sheets[workbook.SheetNames[0]], { header: 1, raw: false, defval: "" });
}

function rowsFromText(text) {
  const first = text.split("\n")[0];
  const separator = ["\t", ";", ","].map((mark) => [mark, first.split(mark).length]).sort((a, b) => b[1] - a[1])[0][0];
  return parseSeparatedValues(text, separator).filter((row) => row.some((value) => value.trim()));
}

/** onDone(rows, hasHeadings) */
export function tableDialog(root, onDone) {
  const number = (value, max) => el("input", { type: "number", min: 1, max, value });
  const rows = number(3, 200);
  const columns = number(3, 30);
  const headings = el("input", { type: "checkbox", checked: true });
  const text = el("textarea", { rows: 5, placeholder: "Paste rows from a spreadsheet, or comma-separated text" });
  const file = el("input", { type: "file", accept: ".csv,.tsv,.txt,.xlsx,.xls,.ods" });
  let fromFile = null;
  const status = el("p", { role: "status", class: "wbe-ve-note", hidden: true });
  file.addEventListener("change", async () => {
    fromFile = null;
    if (!file.files[0]) return;
    status.hidden = false;
    status.replaceChildren(waiting("Reading the file…"));
    try {
      const read = (await rowsFromFile(file.files[0])).filter((row) => row.some((value) => String(value ?? "").trim()));
      if (!read.length) throw new Error("no rows");
      fromFile = read;
      status.textContent = `${read.length} rows read. The first starts with “${String(
        read[0].find((value) => String(value ?? "").trim())
      ).slice(0, 60)}”.`;
    } catch (error) {
      console.error("[Visual editor] file not read", error);
      status.textContent = "That file couldn't be read as a table.";
    }
  });
  openDialog(root, {
    title: "Add a table",
    submit: "Add table",
    content: el(
      "div",
      {},
      el("div", { class: "wbe-ve-row" }, field("Rows", rows), field("Columns", columns)),
      el("label", { class: "wbe-ve-check" }, headings, " The first row is headings"),
      el(
        "details",
        {},
        el("summary", {}, "Fill it from a spreadsheet or text"),
        field("Paste rows here", text),
        field("Or choose a file (CSV, Excel or ODS)", file),
        status
      )
    ),
    onSubmit() {
      const count = (input, max) => Math.min(max, Math.max(1, Number.parseInt(input.value, 10) || 1));
      let made = fromFile || (text.value.trim() ? rowsFromText(text.value) : null);
      if (made && made.length > 1000) return "That's more than 1,000 rows, which is too long for a biography.";
      made = made || Array.from({ length: count(rows, 200) }, () => Array(count(columns, 30)).fill(""));
      onDone(made, headings.checked);
      return undefined;
    },
  });
}

/* ---------- Wikitext, captions and questions ---------- */

export function wikitextDialog(root, { title = "Wikitext", raw, submitUnchanged = false, onDone, onRemove }) {
  const text = el("textarea", { class: "wbe-ve-wikitext", rows: 10, spellcheck: "false" });
  text.value = raw;
  openDialog(root, {
    title,
    submit: "Save",
    wide: true,
    content: field("As it's written on the edit page", text),
    actions: onRemove ? [{ label: "Remove", danger: true, run: onRemove }] : [],
    onSubmit() {
      return submitUnchanged || text.value !== raw ? onDone(text.value) : undefined;
    },
  });
}

const NOTE = /^<!--(\s*)([\s\S]*?)(\s*)-->$/;

/** Whether this comment can be edited as a plain note. */
export const isNote = (raw) => NOTE.test(raw);

/** A comment in the wikitext, without its <!-- and -->. */
export function noteDialog(root, { raw = "<!-- -->", onDone, onRemove }) {
  const [, before, note, after] = raw.match(NOTE);
  const text = el("textarea", { rows: 4 });
  text.value = note;
  openDialog(root, {
    title: "Hidden note",
    submit: onRemove ? "Save note" : "Add note",
    content: field("Note", text, "Only people editing the biography see this. It isn't shown on the page."),
    actions: onRemove ? [{ label: "Remove", danger: true, run: onRemove }] : [],
    onSubmit() {
      const value = text.value.trim();
      if (!value) return "Type the note first.";
      if (value.includes("-->")) return "A note can't have --> in it.";
      if (!note) return onDone(`<!-- ${value} -->`);
      return value === note ? undefined : onDone(`<!--${before}${value}${after}-->`);
    },
  });
}

export function textDialog(root, { title, label, help, value, submit = "OK", onDone }) {
  const input = el("input", { type: "text", value });
  openDialog(root, { title, submit, content: field(label, input, help), onSubmit: () => onDone(input.value.trim()) });
}

export function askDialog(root, { title, text, actions, submit, onSubmit }) {
  openDialog(root, { title, content: el("p", {}, text), actions, submit, onSubmit });
}

/** For a text that couldn't be put in the edit box: all of it, to copy. */
export function copyDialog(root, text) {
  const box = el("textarea", { rows: "12", readonly: "", spellcheck: "false", "data-focus": "" });
  box.value = text;
  const status = el("p", { role: "status" });
  async function copy() {
    let isCopied = false;
    try {
      await navigator.clipboard.writeText(text);
      isCopied = true;
    } catch {
      box.focus();
      box.select();
      isCopied = document.execCommand("copy");
    }
    status.textContent = isCopied ? "Copied." : "It couldn't be copied. Select the text and copy it yourself.";
  }
  openDialog(root, {
    title: "The text couldn't be put in the edit box",
    wide: true,
    content: el(
      "div",
      {},
      el(
        "p",
        {},
        "Nothing is lost: your text is still in the editor. Close this to try again. To be safe, copy the text first."
      ),
      field("Your text", box),
      el("button", { type: "button", class: "wbe-ve-button", onclick: copy }, "Copy the text"),
      status
    ),
  });
}
