import { wtAPICatCIBSearch } from "../../core/API/wtPlusAPI";
import { tb, wtUpdateEdit, wtPlusNotice, wtSelectInEdit, PICK_HINT, dialogTop } from "./wtPlus";
import { mainDomain, isProfileEdit } from "../../core/pageType";
import { revealInBiography } from "../../core/enhancedEditor";
import { categoryRank, placeCategory, findCategoryInText } from "./templatePlacement";
import { pickList } from "./pickList";

/**************************/
/* Select category to add */
/**************************/

export async function selectCIB(data, hideTopLevel) {
  let picker;
  let search = 0; // (an answer to an older search, arriving late, is dropped)
  const onDlgSelectCIBFlt = function () {
    let lb = tb.elDlgCIB.querySelector("#tb");
    let cntr = tb.elDlgCIB.querySelector("#cntr");
    var s0 = tb.elDlgCIB.querySelector("#cb1").value;
    var s1 = tb.elDlgCIB.querySelector("#flt1").value;
    const thisSearch = ++search;

    if (s1.length < 3) {
      cntr.innerHTML = "enter word(s) to find";
      lb.innerHTML = "";
      picker.refresh();
    } else {
      // Retrieve categories (Enter waits for them, rather than picking one from the last search)
      cntr.innerHTML = "Retrieving...";
      picker.setReady(false);
      wtAPICatCIBSearch("wtPlus_CIBPicker", s0, s1)
        .then((jsonData) => {
          if (thisSearch !== search) return;
          let c = jsonData.response.categories;
          if (!c) {
            c = [];
          }
          switch (c.length) {
            case 0:
              cntr.innerHTML = "no matches";
              break;
            case 1:
              cntr.innerHTML = c.length + " match";
              break;
            case 100:
              cntr.innerHTML = "more than 100 matches";
              break;
            default:
              cntr.innerHTML = c.length + " matches";
          }
          lb.innerHTML = c
            .map((item) =>
              hideTopLevel && item.topLevel
                ? ""
                : '<tr class="trSelect">' +
                  `<td><a target="_blank" href="https://${mainDomain}/wiki/Category:${item.category}" title="Open the category's page in a new tab"><img src="${newTabIconURL}" alt="Category page"></a></td>` +
                  '<td class="tdSelect" title="' +
                  (item.name ? "&#10;Name: " + item.name : "") +
                  (item.aka ? "&#10;aka:&#10;&nbsp;&nbsp;" + item.aka.replaceAll(";", "&#10;&nbsp;&nbsp;") : "") +
                  (item.parent ? "&#10;Parent: " + item.parent : "") +
                  (item.gParent ? "&#10;&nbsp;&nbsp;" + item.gParent : "") +
                  (item.ggParent ? "&#10;&nbsp;&nbsp;&nbsp;&nbsp;" + item.ggParent : "") +
                  (item.gggParent ? "&#10;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;" + item.gggParent : "") +
                  (item.parent1 ? "&#10;Parent 1: " + item.parent1 : "") +
                  (item.gParent1 ? "&#10;&nbsp;&nbsp;" + item.gParent1 : "") +
                  (item.parent2 ? "&#10;Parent 2: " + item.parent2 : "") +
                  (item.gParent2 ? "&#10;&nbsp;&nbsp;" + item.gParent2 : "") +
                  (item.location ? "&#10;Location: " + item.location : "") +
                  (item.locationParent ? "&#10;&nbsp;&nbsp;" + item.locationParent : "") +
                  (item.location1 ? "&#10;Location 1: " + item.location1 : "") +
                  (item.location1Parent ? "&#10;&nbsp;&nbsp;" + item.location1Parent : "") +
                  (item.succ1prev ? "&#10;Succession: " + item.succ1prev : "") +
                  (item.succ1next ? "&#10;&nbsp;" + item.succ1next : "") +
                  (item.succ1prev1 ? "&#10;Succession: " + item.succ1prev1 : "") +
                  (item.succ1next1 ? "&#10;&nbsp;" + item.succ1next1 : "") +
                  (item.succ1prev2 ? "&#10;Succession: " + item.succ1prev2 : "") +
                  (item.succ1next2 ? "&#10;&nbsp;" + item.succ1next2 : "") +
                  (item.succ1prev3 ? "&#10;Succession: " + item.succ1prev3 : "") +
                  (item.succ1next3 ? "&#10;&nbsp;" + item.succ1next3 : "") +
                  (item.succ2prev ? "&#10;Succession: " + item.succ2prev : "") +
                  (item.succ2next ? "&#10;&nbsp;" + item.succ2next : "") +
                  (item.other ? "&#10;Other:&#10;&nbsp;&nbsp;" + item.other.replaceAll(";", "&#10;&nbsp;&nbsp;") : "") +
                  '">' +
                  item.category +
                  "</td>" +
                  "</tr>"
            )
            .join("\n");
          picker.refresh();
          picker.setReady(true);
        })
        .catch((error) => {
          if (thisSearch !== search) return;
          lb.innerHTML =
            '<tr><td style="color:var(--wbe-cb-danger, red)">Error in WikiTree+ server: ' + (error?.message || error) + "</td></tr>";
          picker.refresh();
          picker.setReady(true);
        });
    }
  };

  // A click on a category, or Enter, adds it: there's no Select button (2026-12-12).
  const onDlgSelectCIBBtn = function (update, row) {
    if (update === "1") {
      tb.elDlgCIB.close();
      //Add template

      const category = row.querySelector("td.tdSelect").innerText;
      const kind = tb.elDlgCIB.querySelector("#cb1").value;
      // Already there: show that one rather than adding it again (2026-12-11).
      const existing = findCategoryInText(tb.textAll, category);
      if (existing) {
        tb.addToSummary = "";
        tb.elDlgCIB.innerHTML = "";
        wtSelectInEdit(existing.start, existing.end);
        wtPlusNotice("Category:" + category + " is already on this profile.");
        return false;
      }
      // On a profile, a category for the birth place goes before one for the death place, and a
      // cemetery's after both (2026-12-11); anything else goes at the top, as before.
      const places = isProfileEdit ? { birth: tb.birthLocation, death: tb.deathLocation } : {};
      const placed = placeCategory(
        tb.textAll,
        "[[Category:" + category + "]]",
        isProfileEdit ? categoryRank(category, places, kind) : null,
        places
      );
      tb.textResult = placed.text;
      tb.selStart = placed.start;
      tb.selEnd = placed.end;
      tb.birthLocationResult = "";
      tb.deathLocationResult = "";
      tb.addToSummary = "Added " + kind + " Category. ";
      wtUpdateEdit().then(() => revealInBiography(placed.start));
    } else {
      tb.elDlgCIB.close();
      tb.addToSummary = "";
    }
    tb.elDlgCIB.innerHTML = "";
    return false;
  };

  /* Events */

  const attachEvents = (selector, eventType) => {
    document.querySelectorAll(selector).forEach((i) => i.addEventListener(eventType, (event) => mainEventLoop(event)));
  };

  const mainEventLoop = function (event) {
    let element = event.srcElement;
    if (element.tagName == "TD") {
      if (!element.dataset.op) element = element.parentElement;
    }
    const op = element.dataset.op;
    const id = element.dataset.id;
    if (op === "onDlgSelectCIBFlt") return onDlgSelectCIBFlt();
    if (op === "onDlgSelectCIBBtn") {
      event.preventDefault();
      return onDlgSelectCIBBtn(id);
    }
  };

  const newTabIconURL = chrome.runtime.getURL("images/newTab.png");

  // (one dialog, made the first time: each opening used to add another)
  if (!document.getElementById("wtPlusDlgCIB")) {
    document.getElementById("toolbar").insertAdjacentHTML("beforeend", '<dialog id="wtPlusDlgCIB"></dialog>');
  }
  tb.elDlgCIB = document.getElementById("wtPlusDlgCIB");

  // (section and label, not div: WBE Dark Mode paints every div. The kind was a tick box that changed
  // nothing, so it's a hidden value now; 2026-12-12.)
  tb.elDlgCIB.innerHTML =
    '<section class="wtPick">' +
    dialogTop("Select " + data + " Category", "Add_Template", "onDlgSelectCIBBtn") +
    '<input type="hidden" class="cbFilter" id="cb1" value="' +
    data +
    '">' +
    '<label class="wtPickFilter" for="flt1"><span>Filter:</span><input type="text" class="cbFilter" id="flt1" name="flt1" data-op="onDlgSelectCIBFlt" data-id="9" placeholder="At least 3 letters" autocomplete="off" autofocus>' +
    '<span id="cntr" class="wtPickStatus" role="status">enter word(s) to find</span></label>' +
    '<section class="wtPickScroll"><table id="tb" aria-label="Categories"></table></section>' +
    '<section class="wtPickButtons">' +
    PICK_HINT +
    "</section>" +
    "</section>";
  attachEvents("button.dlgClick", "click");
  attachEvents("input.cbFilter", "input");
  picker = pickList({
    list: tb.elDlgCIB.querySelector("#tb"),
    rowSelector: "tr.trSelect",
    keyTargets: [...tb.elDlgCIB.querySelectorAll("input.cbFilter")],
    home: tb.elDlgCIB.querySelector("#flt1"),
    onPick: (row) => onDlgSelectCIBBtn("1", row),
  });
  onDlgSelectCIBFlt();
  tb.elDlgCIB.showModal();
}
