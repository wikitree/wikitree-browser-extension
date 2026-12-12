/*
The lists in WT+'s Select template and Select category dialogs (2026-12-12): one row is always highlighted
(the first, whenever the list changes), so ↑ and ↓ work straight away; the mouse moves the highlight too, and
Enter or a click on a row picks it. There's no separate Select button: picking only opens the next step,
which can still be closed.
*/

const ACTIVE = "wtPickActive";

/**
 * @param {Object} options
 * @param {HTMLElement} options.list - What holds the rows (a table).
 * @param {string} options.rowSelector - A row that can be picked.
 * @param {HTMLElement[]} options.keyTargets - Where ↑, ↓ and Enter work: the filter box and the like.
 * @param {HTMLElement} [options.home] - Where the cursor stays: a click on anything in the dialog that isn't
 * a box, button or link (a row, a kind, the heading, a gap) leaves it there, so the keys still work after it.
 * @param {HTMLElement} [options.root] - What those clicks are in: the list's .wtPick by default.
 * @param {(row: HTMLElement) => void} options.onPick
 * @returns {{refresh: () => void, setReady: (ready: boolean) => void}} refresh: call after the rows change;
 * setReady(false) while new rows are on their way, so Enter doesn't pick an old one.
 */
export function pickList({ list, rowSelector, keyTargets, home, root = list.closest(".wtPick"), onPick }) {
  let ready = true;
  const rows = () => [...list.querySelectorAll(rowSelector)];
  const active = () => list.querySelector("." + ACTIVE);

  const activate = (row, scroll) => {
    const current = active();
    if (current === row) return;
    if (current) {
      current.classList.remove(ACTIVE);
      current.setAttribute("aria-selected", "false");
    }
    if (!row) return;
    row.classList.add(ACTIVE);
    row.setAttribute("aria-selected", "true");
    if (scroll) row.scrollIntoView({ block: "nearest" });
  };

  const refresh = () => {
    list.setAttribute("role", "listbox");
    const all = rows();
    all.forEach((row) => {
      row.setAttribute("role", "option");
      row.setAttribute("aria-selected", "false");
    });
    list.querySelector("." + ACTIVE)?.classList.remove(ACTIVE);
    activate(all[0], false);
    list.parentElement.scrollTop = 0; // (the list's scrolling box)
  };

  const pick = (row) => {
    if (row && ready) onPick(row);
  };

  // (mousemove, not mouseover: a list scrolled by the keys mustn't move the highlight to whatever is now under
  // a pointer that hasn't moved)
  list.addEventListener("mousemove", (event) => {
    const row = event.target.closest(rowSelector);
    if (row && list.contains(row)) activate(row, false);
  });
  list.addEventListener("click", (event) => {
    if (event.target.closest("a")) return; // (the icon that opens the template or category page)
    const row = event.target.closest(rowSelector);
    if (row && list.contains(row)) pick(row);
  });

  const onKey = (event) => {
    if (event.isComposing) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const all = rows();
      if (!all.length) return;
      const at = all.indexOf(active());
      const next = event.key === "ArrowDown" ? Math.min(at + 1, all.length - 1) : Math.max(at - 1, 0);
      activate(all[at === -1 ? 0 : next], true);
    } else if (event.key === "Enter") {
      event.preventDefault(); // (never the edit form's own Enter)
      pick(active());
    }
  };
  keyTargets.forEach((target) => target.addEventListener("keydown", onKey));

  // (Without this, a click on a gap took the cursor out of the filter box, and ↑ and ↓ then scrolled the
  // page; 2026-12-12. The click itself still happens: a row is still picked, a kind still ticked.)
  if (home && root) {
    root.addEventListener("mousedown", (event) => {
      if (event.button !== 0) return;
      if (event.target.closest("input, button, a, select, textarea")) return;
      if (event.target === list.parentElement) return; // (its scroll bar)
      event.preventDefault();
      if (document.activeElement !== home) home.focus();
    });
  }

  return {
    refresh,
    setReady: (value) => {
      ready = value;
    },
  };
}
