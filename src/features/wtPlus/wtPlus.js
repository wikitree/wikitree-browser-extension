/*
Created By: Aleš Trtnik (Trtnik-2)
*/

import { mainDomain, isWikiEdit, isProfileEdit } from "../../core/pageType";
import { shouldInitializeFeature, getFeatureOptions } from "../../core/options/options_storage";
import { dataTables, dataTableTemplateFindByName, dataTablesLoad } from "../../core/API/wtPlusData";
import { selectCIB } from "./wtPlusDialogs";
import { pickList } from "./pickList";
import { hasPictures, pictureFill, PICTURE_PARAMS } from "./stickerSearch";
import { readEnhancedEditor, writeEnhancedEditor, revealInBiography, flashInEnhancedEditor } from "../../core/enhancedEditor";
import {
  templateSlot,
  slotLookup,
  placeTemplate,
  findTemplateInText,
  findSameSticker,
  isRepeatable,
} from "./templatePlacement";

export const tb = {};

const newTabIconURL = chrome.runtime.getURL("images/newTab.png");

shouldInitializeFeature("wtplus").then((result) => {
  if (result && isWikiEdit) {
    import("./wtPlus.css");
    initWTPlus();
  }
});

function paramsCopy(templateName) {
  tb.template = dataTableTemplateFindByName(templateName);
  tb.templateitems = tb.template.prop.map((item) => {
    return {
      name: item.name,
      type: item.type,
      usage: item.usage,
      numbered: item.numbered,
      initial: item.initial,
      help: item.help,
      example: item.example,
      group: item.group,
      values: item.values || [],
      value: "",
    };
  });
  tb.unknownParams = "";
}

function paramsFromSelection() {
  //finds menu item
  //    var params = tb.textSelected.split(/.*?\|\s*([^{}[\]|]*?(?:\[\[[^{}[\]|]*?(?:\|[^{}[\]|]*?)*?[^{}[\]|]*?\]\][^{}[\]|]*?|\{\{[^{}[\]|]*?(?:\|[^{}[\]|]*?)*?[^{}[\]|]*?\}\}[^{}[\]|]*?)*?[^{}[\]|]*?)\s*(?:(?=\|)|}})/g).map(par => par.trim()).filter(par => par != '');
  var params = tb.textSelected
    .split(
      /\|\s*([^{}[\]|]*?(?:\[\[[^{}[\]|]*?(?:\|[^{}[\]|]*?)*?[^{}[\]|]*?\]\][^{}[\]|]*?|\{\{[^{}[\]|]*?(?:\|[^{}[\]|]*?)*?[^{}[\]|]*?\}\}[^{}[\]|]*?)*?[^{}[\]|]*?)\s*(?:(?=\|)|}})/g
    )
    .map((par) => par.trim())
    .filter((par) => par != "");
  tb.textSelected = tb.textSelected.replace("{{", "").replace("}}", "");
  params[0] = params[0].replace("{{", "").replace("}}", "").replace("_", " ");
  tb.template = dataTableTemplateFindByName(params[0]);
  if (tb.template) {
    params.splice(0, 1);
    var paramsNumbered = params.filter((par) => !par.includes("="));
    var paramsNamed = params.filter((par) => par.includes("=")).map((item) => item.split("=").map((par) => par.trim()));
    tb.templateitems = tb.template.prop.map((item) => {
      var x;
      if (item.numbered) {
        x = paramsNumbered[item.numbered - 1];
      } else {
        x = paramsNamed
          .filter((par) => par[0].toUpperCase() === item.name.toUpperCase())
          .map((par) => par[1])
          .join("");
      }
      if (!x) {
        x = "";
      }
      return {
        name: item.name,
        type: item.type,
        usage: item.usage,
        numbered: item.numbered,
        initial: item.initial,
        help: item.help,
        example: item.example,
        group: item.group,
        values: item.values || [],
        value: x.trim(),
      };
    });
    var unknownNamed = paramsNamed.filter(
      (par) => !tb.templateitems.find((ti) => ti.name.toUpperCase() === par[0].toUpperCase())
    );
    var unknownNumbered = paramsNumbered.filter((par, i) => !tb.templateitems.find((ti) => ti.numbered === i + 1));
    tb.unknownParams = unknownNamed
      .map((i) => "|" + i[0] + "= " + i[1])
      .concat(unknownNumbered.map((i) => "|" + i))
      .join("\n");
  } else {
    alert('Template "' + params[0] + '" is not recognised by the extension');
  }
}

function paramsInitialValues() {
  if (tb.templateitems && tb.templateitems.length) {
    for (let prop of tb.templateitems) {
      if (prop.value === "" && prop.initial) {
        if (prop.initial.startsWith("Title:")) {
          prop.value = document.title.replace(RegExp(prop.initial.substring(6)), "$1");
        }
        if (prop.initial.startsWith("Category:") && tb.categories) {
          var r = RegExp(prop.initial.substring(9), "mg");
          var a = tb.categories.match(r);
          prop.value = a ? a.join("\n").replace(r, "$1") : "";
        }
      }
    }
  }
}

function reformatCoortoURL(s) {
  return "https://www.openstreetmap.org/#map=18/" + s.replace(",", "/").replace("%20", "");
}

function reformatURLtoCoor(s) {
  if (
    s.match(/^ *[\d]* *° *[\d]* *[′'] *([\d.]* *[″”"])? *[NS][, ]*[\d]* *° *[\d]* *[′'] *([\d.]* *[″”"])? *[EW] *$/gim)
  ) {
    // 32°42'16.02"N, 17°8'0.67"W
    let s1 = s.replace(
      /^ *([\d]{1,2}) *° *([\d]{1,2}) *[′'] *(([\d.]{1,5}) *[″”"])? *([NS])[, ]*([\d]{1,3}) *° *([\d]{1,2}) *[′'] *(([\d.]{1,5}) *[″”"])? *([EW]) *$/gim,
      "$1;$2;$4;$5;$6;$7;$9;$10"
    );
    let arr = s1.split(";");
    var lon, lat;
    lat = (arr[3] == "S" ? -1 : 1) * (Number(arr[0]) + Number(arr[1]) / 60 + Number(arr[2]) / 3600);
    lon = (arr[7] == "W" ? -1 : 1) * (Number(arr[4]) + Number(arr[5]) / 60 + Number(arr[6]) / 3600);
    return parseFloat(lat.toFixed(6)) + ", " + parseFloat(lon.toFixed(6));
  } else if (s.match(/^https:\/\/www\.openstreetmap\.org\/#map=[\d]*\/[\d.-]*\/[\d.-]*$/gim)) {
    // https://www.openstreetmap.org/#map=15/32.7051/-17.1220
    let s1 = s.replace(/^https:\/\/www\.openstreetmap\.org\/#map=[\d]{1,2}\/([\d.-]*)\/([\d.-]*)$/gim, "$1, $2");
    return s1;
  } else {
    return s.replace("/", ", ");
  }
}

function reformatTexttoWiki(s) {
  return s.replace(/ /g, "_");
}

function reformatWikitoText(s) {
  return decodeURIComponent(s.replace(/_/g, " "));
}

function getNumbertoSlash(s) {
  return s.replace(/(\d*)\/.*/g, "$1");
}

const urlMappings = [
  { type: "", placeholder: "Undefined type" },
  { type: "typeText", placeholder: "Enter text" },
  { type: "typeNumber", placeholder: "Enter a number" },
  { type: "typeDate", placeholder: "Enter date (d mmm yyyy)" },
  { type: "typeYear", placeholder: "Enter year (yyyy)" },
  { type: "typeYes", placeholder: "Enter yes" },
  { type: "typeNo", placeholder: "Enter no" },
  { type: "typeURL", placeholder: "Enter URL https://...", prefixURL: "", sufixURL: "", emptyURL: "" },
  {
    type: "typeWikitreeID",
    placeholder: "Enter profile's WikitreeID",
    prefixURL: "https://" + mainDomain + "/wiki/",
    sufixURL: "",
    emptyURL: "",
    toURL: reformatTexttoWiki,
    fromURL: reformatWikitoText,
  },
  {
    type: "typeUser",
    placeholder: "Enter user's WikitreeID",
    prefixURL: "https://" + mainDomain + "/wiki/",
    sufixURL: "",
    emptyURL: "",
    toURL: reformatTexttoWiki,
    fromURL: reformatWikitoText,
  },
  {
    type: "typePage",
    placeholder: "Enter Page name with Namespace",
    prefixURL: "https://" + mainDomain + "/wiki/",
    sufixURL: "",
    emptyURL: "",
    toURL: reformatTexttoWiki,
    fromURL: reformatWikitoText,
  },
  {
    type: "typeCategory",
    placeholder: "Enter Category on WikiTree",
    prefixURL: "https://" + mainDomain + "/wiki/Category:",
    sufixURL: "",
    emptyURL: "",
    toURL: reformatTexttoWiki,
    fromURL: reformatWikitoText,
  },
  {
    type: "typeProjectNeedsCategory",
    placeholder: "Enter Project Needs category",
    prefixURL: "",
    sufixURL: "",
    emptyURL: "",
  },
  {
    type: "typeProject",
    placeholder: "Enter Project on WikiTree",
    prefixURL: "https://" + mainDomain + "/wiki/Project:",
    sufixURL: "",
    emptyURL: "",
    toURL: reformatTexttoWiki,
    fromURL: reformatWikitoText,
  },
  {
    type: "typeTeam",
    placeholder: "Enter Team of the project on WikiTree",
    prefixURL: "https://" + mainDomain + "/wiki/Space:",
    sufixURL: " Team",
    emptyURL: "",
    toURL: reformatTexttoWiki,
    fromURL: reformatWikitoText,
  },
  {
    type: "typeSpace",
    placeholder: "Enter Space page on WikiTree",
    prefixURL: "https://" + mainDomain + "/wiki/Space:",
    sufixURL: "",
    emptyURL: "",
    toURL: reformatTexttoWiki,
    fromURL: reformatWikitoText,
  },
  {
    type: "typeImage",
    placeholder: "Enter Image name",
    prefixURL: "https://" + mainDomain + "/wiki/Image:",
    sufixURL: "",
    emptyURL: "",
    toURL: reformatTexttoWiki,
    fromURL: reformatWikitoText,
  },
  {
    type: "typeG2G",
    placeholder: "Enter question ID",
    prefixURL: "https://" + mainDomain + "/g2g/",
    sufixURL: "",
    emptyURL: "",
    fromURL: getNumbertoSlash,
  },
  {
    type: "typeWikiTreeBlog",
    placeholder: "Enter blog name",
    prefixURL: "https://" + mainDomain + "/blog/",
    sufixURL: "/",
    emptyURL: "",
  },
  {
    type: "typeWikiData",
    placeholder: "Enter WikiData code",
    prefixURL: "https://www.wikidata.org/wiki/",
    sufixURL: "",
  },
  {
    type: "typeYouTube",
    placeholder: "Enter YouTube code",
    prefixURL: "https://www.youtube.com/watch?v=",
    sufixURL: "",
  },
  {
    type: "typeFAGID",
    placeholder: "Enter FindAGrave ID",
    prefixURL: "https://www.findagrave.com/memorial/",
    sufixURL: "",
    emptyURL: "",
    fromURL: getNumbertoSlash,
  },
  {
    type: "typeFAGCemID",
    placeholder: "Enter FindAGrave Cemetery ID",
    prefixURL: "https://www.findagrave.com/cemetery/",
    sufixURL: "",
    emptyURL: "",
    fromURL: getNumbertoSlash,
  },
  {
    type: "typeFAGLocID",
    placeholder: "Enter FindAGrave Location ID",
    prefixURL: "https://www.findagrave.com/cemetery/search?locationId=",
  },
  {
    type: "typeBGID",
    placeholder: "Enter BillionGraves ID",
    prefixURL: "https://billiongraves.com/cemetery/Cemetery/",
    sufixURL: "",
    emptyURL: "https://billiongraves.com/",
  },
  {
    type: "typeCoor",
    placeholder: "Enter coordinate 15.123, -33.213",
    prefixURL: "",
    sufixURL: "",
    emptyURL: "https://www.openstreetmap.org/",
    toURL: reformatCoortoURL,
    fromURL: reformatURLtoCoor,
  },
  { type: "typeTOC", placeholder: "Not enough prfiles" },
  { type: "typeReadOnly" },
];

/* Setting result */

// A short note that fades away (the extension's .copied-message style, core/common.css).
export function wtPlusNotice(message) {
  const note = document.createElement("div");
  note.className = "copied-message";
  note.textContent = message;
  document.body.appendChild(note);
  setTimeout(() => note.remove(), 4000);
}

// Points out from..to in the biography without changing it. The enhanced editor highlights it for a few
// seconds, with the cursor at its start (a selection would paint over the highlight); the plain box,
// which can't highlight, selects it.
export async function wtSelectInEdit(from, to) {
  if (tb.editorText) {
    await writeEnhancedEditor(tb.textAll, from, from);
    if (await flashInEnhancedEditor(from, to)) return true;
  } else {
    tb.elText.focus();
    tb.elText.setSelectionRange(from, to);
  }
  return revealInBiography(from);
}

// Resolves once the text is in the editor.
export function wtUpdateEdit() {
  let written = Promise.resolve();
  if (tb.editorText) {
    // The enhanced editor is on: the result goes into it (one undoable change), and it copies it to the box.
    tb.elText.value = tb.textResult;
    written = writeEnhancedEditor(tb.textResult, tb.selStart, tb.selEnd);
  } else {
    if (tb.elEnhancedActive) {
      tb.elEnhanced.click();
    }
    tb.elText.value = tb.textResult;
    if (tb.elEnhancedActive) {
      tb.elEnhanced.click();
    }
    tb.elText.setSelectionRange(tb.selStart, tb.selEnd);
  }

  if (tb.birthLocationResult) {
    tb.elBirthLocation.value = tb.birthLocationResult;
  }
  if (tb.deathLocationResult) {
    tb.elDeathLocation.value = tb.deathLocationResult;
  }

  if (tb.elSummary) {
    //tb.elSummary.focus();
    var s = tb.elSummary.value;
    if (s) {
      if (s.indexOf(tb.addToSummary) == -1) {
        s += " " + tb.addToSummary;
      }
    } else {
      s = tb.addToSummary;
    }
    tb.elSummary.value = s;
  }
  if (!tb.editorText) tb.elText.focus();
  tb.addToSummary = "";

  // Let the page know that changes have been made so that the "Save Changes" button works
  //    if ("createEvent" in document) {
  var evt = document.createEvent("HTMLEvents");
  evt.initEvent("change", false, true);
  tb.elText.dispatchEvent(evt);
  //      } else {
  //        textbox.fireEvent("onchange");
  //      }
  return written;
}

/**************************/
/* edit Template          */
/**************************/

// For text put inside an HTML attribute or element.
const escapeHtml = (s) =>
  String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

// A note under the heading of the Edit Template dialog.
function editTemplateNote(message) {
  tb.elDlg
    .querySelector(".wtPlusDlgTop")
    ?.insertAdjacentHTML("afterend", '<p class="wtPlusAlreadyThere">' + escapeHtml(message) + "</p>");
}

// picked: the sticker chosen in the sticker image picker ({params, note}), if that's where this came from.
function editTemplate(summaryPrefix, picked) {
  // A new box on a profile goes in its place (Help:Biographies#Proper_order), not at the cursor. A sticker goes
  // at the cursor when that's in the biography, and below the Biography heading otherwise.
  // (isProfileEdit, not tb.nameSpace: that looks for an "Edit Person" title, and the page is now "Edit Profile of …")
  tb.placeAt = summaryPrefix === "Added" && isProfileEdit ? templateSlot(tb.template) : null;
  // A box or sticker is only wanted once: if it's already there, open that one instead (2026-12-11).
  // But a person can have two occupations or medals, so those are only "already there" when it's the same
  // picture or medal, which is only known when one was picked (2026-12-12).
  const sameName = tb.placeAt !== null && tb.template ? findTemplateInText(tb.textAll, tb.template.name) : null;
  let existing = sameName;
  if (sameName && picked) existing = findSameSticker(tb.textAll, tb.template.name, picked.params);
  else if (sameName && isRepeatable(tb.template.name)) existing = null;
  if (existing) {
    const name = tb.template.name;
    tb.textBefore = tb.textAll.slice(0, existing.start);
    tb.textSelected = tb.textAll.slice(existing.start, existing.end);
    tb.textAfter = tb.textAll.slice(existing.end);
    tb.selStart = existing.start;
    tb.selEnd = existing.end;
    paramsFromSelection();
    if (!tb.template) return;
    editTemplate("Edited");
    editTemplateNote(
      (picked ? "This " + name + " sticker" : name) +
        " is already on this profile, so this edits it rather than adding another."
    );
    wtSelectInEdit(existing.start, existing.end);
    return;
  }
  if (tb.template) {
    var group, groupExpanded;
    tb.elDlg.innerHTML =
      dialogTop(
        'Editing <a href="/wiki/Template:' + tb.template.name + '" target="_blank">Template:' + tb.template.name + "</a>",
        "Edit_Template",
        "onDlgEditTemplateBtn"
      ) +
      '<table style="margin-bottom: 10px;"><tr><td style="white-space: nowrap;padding-right: 10px;">' +
      (tb.template.type ? "Type: <b>" + tb.template.type + "</b><br>" : "") +
      (tb.template.group ? "Group: <b>" + tb.template.group + "</b><br>" : "") +
      (tb.template.subgroup ? "SubGroup: <b>" + tb.template.subgroup + "</b>" : "") +
      "</td><td>" +
      tb.template.help +
      "</td></tr></table>" +
      '<div id="wtPlusDlgParams">' +
      '<table style="width: 100%;">' +
      tb.templateitems
        .map((item, i) => {
          var itemDef = urlMappings.filter((a) => a.type == item.type)[0];
          if (!itemDef) {
            console.log("Missing " + item.type + " type");
            itemDef = urlMappings[0];
          }
          // Sets TOC parameter
          if (item.type === "typeTOC") {
            var has_link = [].some.call(document.links, function (link) {
              return link.innerHTML.endsWith(" 200");
            });
            item.value = has_link ? "yes" : "";
          }
          var x = "";
          // Group
          if (item.group !== group) {
            if (item.group) {
              groupExpanded = Boolean(tb.templateitems.find((a) => a.group == item.group && a.value));
              x +=
                '<tr class="wtPlus' +
                item.group +
                '"><td colspan="2"><label>' +
                item.group +
                ":</label></td><td>" +
                '<button id="groupBtn' +
                item.group +
                '" title="Expand/Collapse" class="dlgClick" data-op="onDlgEditTemplateExpCol" data-id="' +
                item.group +
                '">' +
                (groupExpanded ? "Collapse" : "Expand") +
                '</button></td><td colspan="3"></td></tr>';
            }
            group = item.group;
          }
          x +=
            '<tr class="wtPlus' +
            item.usage +
            (item.group ? " group" + item.group + '" ' + (groupExpanded ? "" : 'style="visibility: collapse;') : "") +
            '">';
          // Name
          x += "<td><label>" + item.name + ":</label></td>";
          // Help: WikiTree's own (SVG) icon--help, not the blurry help.gif (2026-12-12). Its hint is the
          // browser's own: WikiTree's Bootstrap tooltips only attach to icons there when the page loaded.
          const hint = item.help
            ? "Usage: " + item.usage + "\n" + item.help + (item.example ? "\nExample: " + item.example : "")
            : "";
          x +=
            "<td>" +
            (hint
              ? '<span class="icon--help wtPlusHint" role="img" aria-label="' +
                escapeHtml(hint) +
                '" title="' +
                escapeHtml(hint) +
                '"></span>'
              : "") +
            "</td>";
          // Input
          x +=
            '<td><input type="text" name="wtparam' +
            i +
            '" class="dlgPaste' +
            /*((item.type === "typeCategory") ? ' dlgCat' : '' ) + */ '" ' +
            'data-op="onDlgEditTemplatePaste" data-id="' +
            i +
            '" value="' +
            escapeHtml(item.value) +
            '" ';
          x += 'placeholder="' + itemDef.placeholder + '" ';
          x += 'list="wtPlusAutoComplete' + i + '" ';
          if (item.type === "typeReadOnly" || item.type === "typeTOC") {
            x += "readonly ";
          }
          if (i === 0) {
            x += "autofocus ";
          }
          x += '/><datalist id="wtPlusAutoComplete' + i + '">';
          x += item.values.map((item) => '<option value="' + item + '"/>').join("\n");
          x += "</datalist></td>";
          //Buttons
          x +=
            "<td>" +
            // (words, not R, A and O; Restore only shows once the box has been changed; 2026-12-12)
            (item.type != "typeReadOnly" && item.type != "typeTOC"
              ? '<button title="Put back what this box had when the form opened" class="dlgClick wtPlusFieldBtn wtPlusRestore" data-op="onDlgEditTemplateRestore" data-id="' +
                i +
                '" tabindex="-1">Restore</button>'
              : "") +
            "</td>";
          x +=
            "<td>" +
            (item.initial
              ? '<button title="Fill this in from the profile" class="dlgClick wtPlusFieldBtn" data-op="onDlgEditTemplateInitial" data-id="' +
                i +
                '" tabindex="-1">Fill in</button>'
              : "") +
            "</td>";
          x +=
            "<td>" +
            (urlMappings
              .filter((a) => a.prefixURL !== undefined)
              .map((a) => a.type)
              .includes(item.type)
              ? '<button title="Open what this box names in a new tab" class="dlgClick wtPlusFieldBtn" data-op="onDlgEditTemplateFollow" data-id="' +
                i +
                '" tabindex="-1">Open</button>'
              : "") +
            "</td>";
          x += "</tr>";

          return x;
        })
        .join("") +
      "</table>" +
      "</div>" +
      // The key: always there, one line, instead of a Legend that popped up cut off (2026-12-12). (section,
      // not div: WBE Dark Mode paints every div)
      '<section class="wtPlusKey">' +
      '<span><i class="wtPlusRequired"></i>Required</span>' +
      '<span><i class="wtPlusPreferred"></i>Preferred</span>' +
      '<span><i class="wtPlusOptional"></i>Optional</span>' +
      '<span><span class="icon--help wtPlusHint" aria-hidden="true"></span>Hover for a hint</span>' +
      "</section>" +
      '<section class="wtPlusDlgActions">' +
      '<button class="dlgClick" data-op="onDlgEditTemplateBtn" data-id="1" value="default">Update changes</button>' +
      "</section>";

    tb.elDlgParams = document.getElementById("wtPlusDlgParams");

    attachEvents("button.dlgClick", "click");
    attachEvents("input.dlgPaste", "paste");
    attachEvents("input.dlgPaste", "keypress");
    // A box's Restore shows once its value differs from what it had when the form opened.
    tb.elDlgParams.addEventListener("input", (event) => {
      const input = event.target.closest("input.dlgPaste");
      const item = input && tb.templateitems[input.dataset.id];
      if (item) input.closest("tr").classList.toggle("wtPlusChanged", input.value !== (item.value ?? ""));
    });

    tb.addToSummary = summaryPrefix + " Template:" + tb.template.name;
    if (tb.unknownParams)
      alert("Unrecognized parameters:\n" + tb.unknownParams + "\n\nThey will be removed, unless you cancel.");
    if (picked?.note) editTemplateNote(picked.note);
    if (sameName) {
      const article = /^[aeiou]/i.test(tb.template.name) ? "an " : "a ";
      editTemplateNote("There's already " + article + tb.template.name + " sticker on this profile. This adds another.");
    }
    tb.elDlg.showModal();
    tb.pictureFilled = picked ? { ...picked.params } : {};
    if (hasPictures(tb.template.name)) addPictureSearch(summaryPrefix);
  }
}

/*********************************/
/* Find a picture (in the form)  */
/*********************************/

// "Find a picture" above the fields of a sticker with collected pictures (2026-12-12): type what it shows,
// pick one, and its picture and wording are filled in (stickerPicker.js).
async function addPictureSearch(summaryPrefix) {
  const params = tb.elDlgParams;
  let found;
  try {
    const { pictureSearch } = await import(/* webpackChunkName: "sticker-picker" */ "./stickerPicker");
    if (!params.isConnected || tb.elDlgParams !== params) return; // (that form has gone meanwhile)
    const inputs = params.querySelectorAll("input");
    const imageAt = tb.templateitems.findIndex((item) => PICTURE_PARAMS.includes(item.name.toLowerCase()));
    found = pictureSearch({
      template: tb.template.name,
      image: imageAt === -1 ? "" : inputs[imageAt]?.value,
      onPick: fillFromPicture,
    });
  } catch (error) {
    console.error("WT+ pictures:", error);
    return;
  }
  if (!found) return;
  params.before(found.element);
  // (a new sticker starts with the search; one being edited, or filled in already, with its fields)
  if (summaryPrefix === "Added" && !tb.templateitems.some((item) => item.value)) found.search.focus();
}

// Fills the form from a picture picked in it (stickerSearch.js pictureFill says what changes). Returns a note
// when wording of yours was kept, or "".
function fillFromPicture(picked) {
  const inputs = [...tb.elDlgParams.querySelectorAll("input")];
  const fields = tb.templateitems.map((item, i) => ({
    name: item.name,
    value: inputs[i]?.value ?? "",
    readOnly: !inputs[i] || inputs[i].readOnly,
  }));
  const { values, kept } = pictureFill(fields, tb.pictureFilled || {}, picked.params);
  values.forEach((value, i) => {
    if (inputs[i] && inputs[i].value !== value) {
      inputs[i].value = value;
      inputs[i].dispatchEvent(new Event("input", { bubbles: true }));
    }
  });
  tb.pictureFilled = { ...picked.params };
  if (!kept.length) return "";
  const theirs = kept.map((name) => "“" + picked.params[name.toLowerCase()] + "”").join(", ");
  return "Your " + kept.join(" and ") + " was kept (the picture's: " + theirs + ").";
}
/*

	if ($('#addCategoryInput').length) {
		$('#addCategoryInput').autoComplete({
			cache: false,
			source: function(term, suggest) {
				wtCategorySuggestion(term, suggest);
			},
			renderItem: function(category, search) {
				return wtCategorySuggestionItemRender(category, search);
			},
			onSelect: function(e, term, item) {
				changesMade = 1;
				var categoryText = "[[Category:" + term + "]]\n";
				categoryText = categoryText.replace(/_/g, ' ');
				if ((typeof coloredEditor !== 'undefined') && (coloredEditor)) {
					coloredEditor.setCursor(0, 0);
					var cursor = coloredEditor.getCursor();
					coloredEditor.replaceRange(categoryText, cursor, cursor);
					coloredEditor.focus();
				} else {
					var textArea = document.editform.wpTextbox1;
					var textScroll = textArea.scrollTop;
					textArea.value = categoryText + textArea.value;
					textArea.selectionStart = 0;
					textArea.selectionEnd = categoryText.length;
					textArea.scrollTop = textScroll;
					textArea.focus();
				}
				$('#addCategoryInput').val('').hide();
				e.preventDefault();
				return false;
			},
		});
	}
});
function wtCategorySuggestion(term, suggest) {
	var includeAll = 0;
	if ($('#categorySuggestionIncludeAll').length && $('#categorySuggestionIncludeAll').val()) {
		includeAll = 1;
	}
	sajax_do_call("Title::ajaxCategorySearch", [term, includeAll], function(result) {
		var suggestions = JSON.parse(result.responseText);
		suggest(suggestions);
	});
}
function wtCategorySuggestionItemRender(item, search) {
	search = search.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&');
	var re = new RegExp("(" + search.split(' ').join('|') + ")","gi");
	var html = '';
	html += '<div class="autocomplete-suggestion" data-val="' + item + '">';
	html += item.replace(re, "<b>$1</b>");
	html += '</div>';
	return html;
}

*/
// The slot of each template in WT+'s data, by name (for the boxes and stickers already in a biography).
let slotOfCache = null;
function templateSlotOf() {
  if (!slotOfCache || slotOfCache.templates !== dataTables.templates) {
    slotOfCache = { templates: dataTables.templates, slotOf: slotLookup(dataTables.templates || []) };
  }
  return slotOfCache.slotOf;
}

function onDlgEditTemplateBtn(update) {
  tb.elDlg.close();
  if (update === "1") {
    var a = tb.elDlgParams.querySelectorAll("input");
    for (var i in tb.templateitems) {
      tb.templateitems[i].value = a[i].value.trim();
    }
    tb.inserttext = "";
    var line = "";
    if (tb.templateitems && tb.templateitems.length) {
      line = "\n";
      for (let prop of tb.templateitems) {
        if (prop.numbered) {
          line = "";
          if (prop.value) {
            tb.inserttext += "|" + prop.value;
          } else {
            switch (prop.usage) {
              case "Required":
              case "Preferred":
                tb.inserttext += "|";
                break;
            }
          }
        } else {
          if (prop.value) {
            tb.inserttext += "\n|" + prop.name + "= " + prop.value;
          } else {
            switch (prop.usage) {
              case "Required":
              case "Preferred":
                tb.inserttext += "\n|" + prop.name + "= ";
                break;
            }
          }
        }
      }
    }
    tb.inserttext = "{{" + tb.template.name + tb.inserttext + line + "}}";
    const placed =
      tb.placeAt !== null && tb.placeAt !== undefined
        ? placeTemplate(tb.textAll, tb.inserttext, tb.placeAt, templateSlotOf(), {
            start: tb.selStart,
            end: tb.selEnd,
          })
        : null;
    if (placed) {
      // (the selection, if any, stays as it was: nothing is replaced)
      tb.textResult = placed.text;
      tb.selStart = placed.start;
      tb.selEnd = placed.end;
    } else {
      tb.inserttext += tb.textAfter[0] === "\n" ? "" : line;
      tb.textResult = tb.textBefore + tb.inserttext + tb.textAfter;
      tb.selStart = tb.textBefore.length;
      tb.selEnd = tb.selStart + tb.inserttext.length;
    }
    tb.birthLocationResult = "";
    tb.deathLocationResult = "";
    const written = wtUpdateEdit();
    // Show where it went, which may be far from where the cursor was.
    if (placed) written.then(() => revealInBiography(placed.start));
  }
  tb.elDlg.innerHTML = "";
  tb.addToSummary = "";
  return false;
}

//listener for paste event
function onDlgEditTemplatePaste(i, evt) {
  if (evt.type == "keypress") {
    var key = evt.which || evt.keyCode;
    if (key === 13) {
      onDlgEditTemplateBtn("1");
    }
  }
  if (evt.type == "paste") {
    let clipdata = evt.clipboardData || window.clipboardData;
    var s = clipdata.getData("text/plain");
    s = decodeURIComponent(s);
    for (const j of urlMappings) {
      if (tb.templateitems[i].type === j.type) {
        if (s.startsWith(j.prefixURL)) {
          s = s.replace(j.prefixURL, "");
          if (j.sufixURL != "" && s.endsWith(j.sufixURL)) {
            s = s.replace(j.sufixURL, "");
          }
          s = j.fromURL ? j.fromURL(s) : s;
          document.execCommand("insertHTML", false, s);
          evt.preventDefault();
        }
      }
    }
  }
}

function onDlgEditTemplateFollow(i) {
  var item = tb.templateitems[i];
  var e = tb.elDlgParams.querySelectorAll("input")[i];
  var s = e.value;

  for (const i of urlMappings) {
    if (item.type === i.type) {
      if (s) {
        s = i.prefixURL === "" ? encodeURI(s) : encodeURIComponent(s);
        s = i.toURL ? i.toURL(s) : s;
        s = i.prefixURL + s + i.sufixURL;
      } else {
        s = i.emptyURL !== undefined ? i.emptyURL : i.prefixURL;
      }
    }
  }

  if (s.startsWith("http")) {
    window.open(s, "_blank");
  }
  return false;
}

function onDlgEditTemplateInitial(i) {
  var item = tb.templateitems[i];
  var e = tb.elDlgParams.querySelectorAll("input")[i];
  if (item.initial.startsWith("Title:")) {
    e.value = document.title.replace(RegExp(item.initial.substring(6)), "$1");
  }
  if (item.initial.startsWith("Category:") && tb.categories) {
    var r = RegExp(item.initial.substring(9), "mg");
    e.value = tb.categories.match(r).join("\n").replace(r, "$1");
  }
  e.dispatchEvent(new Event("input", { bubbles: true }));
  return false;
}

function onDlgEditTemplateRestore(i) {
  var item = tb.templateitems[i];
  var e = tb.elDlgParams.querySelectorAll("input")[i];
  e.value = item.value;
  e.dispatchEvent(new Event("input", { bubbles: true }));
  return false;
}

function onDlgEditTemplateExpCol(gName) {
  var e = tb.elDlg.getElementsByClassName("group" + gName);
  var b = document.getElementById("groupBtn" + gName);
  var ei;
  if (b.innerHTML == "Expand") {
    b.innerHTML = "Collapse";
    for (ei of e) {
      ei.style.visibility = "visible";
    }
  } else {
    b.innerHTML = "Expand";
    for (ei of e) {
      ei.style.visibility = "collapse";
    }
  }
  return false;
}

/* to add autocomplete on category parameter
function WikiTreeGetCategory(query, fixed) {
  fetch("https://" + mainDomain + "/index.php?action=ajax&rs=Title::ajaxCategorySearch&rsargs[]=" + query + "&rsargs[]=1")
    .then((resp) => resp.json())
    .then((jsonData) => {
      console.log("cat: " + jsonData);
      return jsonData;
    });
}
*/

/**************************/
/* Select template to add */
/**************************/

// The kinds of template the Select template dialog can be narrowed to: [value, label].
const TEMPLATE_KINDS = [
  ["Project Box", "Project Box"],
  ["Sticker", "Sticker"],
  ["Profile Box", "Research Note"],
  ["External Link", "External Link"],
  ["CategoryInfoBox", "CategoryInfoBox"],
];

// The hint under the Select template and Select category lists.
export const PICK_HINT = '<span class="wtPickHint">↑ ↓ to move · Enter or click to choose</span>';

/**
 * A WT+ dialog's top line (2026-12-12): its heading, then Help, then a × at the top right that closes it, as
 * the Close button at the bottom used to (same op and data-id 0, so its handler and the tour still find it).
 * @param {string} heading - HTML.
 * @param {string} helpAnchor - The part of Space:WikiTree_Plus_Chrome_Extension that says how it works.
 * @param {string} closeOp - The dialog's button handler.
 */
export function dialogTop(heading, helpAnchor, closeOp) {
  return (
    '<section class="wtPlusDlgTop"><h3>' +
    heading +
    '</h3><a class="wtPlusDlgHelp" href="https://' +
    mainDomain +
    "/wiki/Space:WikiTree_Plus_Chrome_Extension#" +
    helpAnchor +
    '" target="_blank">Help</a>' +
    // (out of the Tab order, so it isn't where the cursor starts: Esc closes it too)
    '<button type="button" class="dlgClick wtPlusDlgClose" data-op="' +
    closeOp +
    '" data-id="0" tabindex="-1" aria-label="Close" title="Close (Esc)">×</button></section>'
  );
}

function selectTemplate(data) {
  // (section and label, not div: WBE Dark Mode paints every div; 2026-12-12)
  tb.elDlg.innerHTML =
    '<section class="wtPick">' +
    dialogTop("Select template", "Add_Template", "onDlgSelectTemplateBtn") +
    '<section class="wtPickKinds" role="group" aria-label="Kinds of template">' +
    TEMPLATE_KINDS.map(
      ([value, label], i) =>
        '<label class="wtPickKind"><input type="checkbox" class="cbFilter" id="cb' +
        (i + 1) +
        '" name="cb' +
        (i + 1) +
        '" data-op="onDlgSelectTemplateFlt" data-id="' +
        (i + 1) +
        '" value="' +
        value +
        '"' +
        (data == value ? " checked" : "") +
        "> " +
        label +
        "</label>"
    ).join("") +
    "</section>" +
    '<label class="wtPickFilter" for="flt1"><span>Filter:</span><input type="text" class="cbFilter" id="flt1" name="flt1" data-op="onDlgSelectTemplateFlt" data-id="9" placeholder="Name or group" autocomplete="off" autofocus></label>' +
    '<section class="wtPickScroll"><table id="tb" aria-label="Templates"></table></section>' +
    '<section class="wtPickButtons">' +
    PICK_HINT +
    "</section>" +
    "</section>";
  attachEvents("button.dlgClick", "click");
  attachEvents("input.cbFilter", "input");
  // A click on a template, or Enter, opens it: there's no Select button (2026-12-12).
  tb.templatePicker = pickList({
    list: tb.elDlg.querySelector("#tb"),
    rowSelector: "tr.trSelect",
    keyTargets: [...tb.elDlg.querySelectorAll("input.cbFilter")],
    home: tb.elDlg.querySelector("#flt1"),
    onPick: (row) => addPickedTemplate(row.dataset.name),
  });
  onDlgSelectTemplateFlt();
  tb.elDlg.showModal();
}

function onDlgSelectTemplateFlt() {
  var lb = tb.elDlg.querySelector("#tb");
  var types = [];
  for (let i = 1; i <= 5; i++) {
    if (tb.elDlg.querySelector("#cb" + i).checked) types.push(tb.elDlg.querySelector("#cb" + i).value.toLowerCase());
  }
  // A pattern ("Ireland|Scotland", "^Died") when it is one; otherwise plain text, so a lone "(" or "[" no
  // longer stops the list updating (2026-12-12).
  var words = tb.elDlg.querySelector("#flt1").value.trim();
  let has;
  try {
    const pattern = new RegExp(words, "i");
    has = (value) => pattern.test(String(value || ""));
  } catch {
    const text = words.toLowerCase();
    has = (value) => String(value || "").toLowerCase().includes(text);
  }

  lb.innerHTML = dataTables.templates
    .filter(
      (item) =>
        item.status?.toLowerCase() === "approved" &&
        (!types.length || types.some((type) => String(item.type || "").toLowerCase().includes(type))) &&
        (!words || has(item.name) || has(item.group) || has(item.subgroup))
    )
    .map(
      (item) =>
        '<tr class="trSelect" data-name="' +
        escapeHtml(item.name) +
        '">' +
        `<td><a target="_blank" href="https://${mainDomain}/wiki/Template:${item.name}" title="Open the template's page in a new tab"><img src="${newTabIconURL}" alt="Template page"></a></td>` +
        "<td>" +
        item.name +
        "</td><td>" +
        item.group +
        "</td><td>" +
        item.subgroup +
        "</td></tr>"
    )
    .join("\n");
  if (!lb.rows.length) lb.innerHTML = '<tr><td class="wtPickNone">No templates match.</td></tr>';
  tb.templatePicker?.refresh();
}

function addPickedTemplate(templateName) {
  tb.elDlg.close();
  paramsCopy(templateName);
  paramsInitialValues();
  editTemplate("Added");
}

function onDlgSelectTemplateBtn() {
  tb.elDlg.close();
  tb.elDlg.innerHTML = "";
  tb.addToSummary = "";
  return false;
}

/*********************************/
/* Find a sticker image          */
/*********************************/

// Picks a sticker from the collected pictures, then opens the Edit Template dialog filled in with it.
async function findStickerImage() {
  let picked;
  try {
    const { pickSticker } = await import(/* webpackChunkName: "sticker-picker" */ "./stickerPicker");
    picked = await pickSticker();
  } catch (error) {
    console.error("WT+ sticker images:", error);
    alert("The sticker images couldn't be opened. Reload the page and try again.");
    return;
  }
  if (!picked) return;
  if (!dataTables.templates || !dataTableTemplateFindByName(picked.template)) {
    alert('Template "' + picked.template + '" is not recognised by the extension');
    return;
  }
  paramsCopy(picked.template);
  for (const item of tb.templateitems) {
    item.value = picked.params[item.name.toLowerCase()] || "";
  }
  paramsInitialValues();
  editTemplate("Added", picked);
}

function doSelectCIB(data) {
  selectCIB(data, isProfileEdit).then((result) => {
    result;
  });
}

/*********************************/
/* Automatic update like EditBOT */
/*********************************/

function AutoUpdate() {
  let s0 = "";
  let s1 = "";
  let s2 = "";
  let s3 = "";
  for (var loc = 0; loc < 3; loc++) {
    let actArr = "";
    if (loc == 0) {
      if (tb.birthLocation) {
        s0 = "Birth Location";
        s1 = tb.birthLocation;
        actArr = dataTables.locations;
      }
    } else if (loc == 1) {
      if (tb.deathLocation) {
        s0 = "Death Location";
        s1 = tb.deathLocation;
        actArr = dataTables.locations;
      }
    } else if (loc == 2) {
      if (tb.textAll) {
        s0 = "Bio";
        s1 = tb.textAll;
        actArr = dataTables.cleanup;
      }
    }
    if (actArr) {
      for (var j = 0; j < actArr.length; j++) {
        let clean = actArr[j];
        s3 = "";
        for (var i = 0; i < clean.actions.length; i++) {
          let s = s1;
          let action = clean.actions[i];
          switch (action.action) {
            case "replaceRegEx": {
              let reg = RegExp(action.from, action.flags);
              s1 = s1.replace(reg, action.to);
              break;
            }
            case "replace":
              s1 = s1.replace(action.from, action.to);
              break;
            default:
              alert("Unknown action: " + action.action + " defined for source: " + clean.name);
              s1 = "";
          }
          if (s1 == "") break;
          if (s1 !== "" && s !== s1) {
            s3 += (s3 !== "" ? ", " : "") + action.description;
          }
        }
        if (s3 !== "") {
          s2 +=
            '<input type="checkbox" class="cb' +
            loc +
            "_" +
            j +
            '" id="cb' +
            loc +
            "_" +
            j +
            '" name="cb' +
            loc +
            "_" +
            j +
            '" data-op="onDlgPasteSourceCB" data-id="1" value="' +
            loc +
            "_" +
            j +
            '" checked>' +
            '<label for="cb' +
            loc +
            "_" +
            j +
            '"> ' +
            s0 +
            " " +
            clean.description +
            " " +
            " (" +
            s3 +
            ")</label><br>\n";
        }
      }
    }
  }
  if (s2 == "") {
    alert("Nothing to change.");
  } else {
    tb.elDlg.innerHTML =
      dialogTop("Automated cleanup", "Profile_Cleanup", "onDlgProfileCleanupBtn") +
      s2 +
      '<section class="wtPlusDlgActions">' +
      '<button class="dlgClick" data-op="onDlgProfileCleanupBtn" data-id="1" value="default">Select</button>' +
      "</section>";
    attachEvents("button.dlgClick", "click");
    attachEvents("input.cbInline", "input");
    tb.elDlg.showModal();
  }
}

function onDlgProfileCleanupBtn(update) {
  tb.elDlg.close();
  if (update === "1") {
    //Set updated text

    let s0 = "";
    let s1 = "";
    let s2 = "";
    let actArr = [];
    for (var loc = 0; loc < 3; loc++) {
      if (loc == 0) {
        s0 = "Birth Location";
        s1 = tb.birthLocation;
        actArr = dataTables.locations;
      } else if (loc == 1) {
        s0 = "Death Location";
        s1 = tb.deathLocation;
        actArr = dataTables.locations;
      } else if (loc == 2) {
        s0 = "Bio";
        s1 = tb.textAll;
        actArr = dataTables.cleanup;
      }
      if (actArr) {
        for (var j = 0; j < actArr.length; j++) {
          var cb = tb.elDlg.querySelectorAll("#cb" + loc + "_" + j)[0];
          if (cb && cb.checked) {
            let clean = actArr[j];

            let s = "";
            let s3 = "";
            for (var i = 0; i < clean.actions.length; i++) {
              s = s1;
              let action = clean.actions[i];
              switch (action.action) {
                case "replaceRegEx": {
                  let reg = RegExp(action.from, action.flags);
                  s1 = s1.replace(reg, action.to);
                  break;
                }
                case "replace":
                  s1 = s1.replace(action.from, action.to);
                  break;
                default:
                  s1 = "";
              }
              if (s1 == "") break;
              if (s1 !== "" && s !== s1) {
                s3 += (s3 !== "" ? ", " : "") + action.description;
              }
            }
            if (s3 !== "") {
              s2 += (s2 !== "" ? ", " : "") + "+" + s0 + " " + clean.description + " (" + s3 + ")";
            }
          }
        }
      }
      if (loc == 0) {
        tb.birthLocationResult = s1;
      } else if (loc == 1) {
        tb.deathLocationResult = s1;
      } else if (loc == 2) {
        tb.textResult = s1;
      }
    }
    tb.addToSummary = s2;
    wtUpdateEdit();
  } else {
    tb.elDlg.innerHTML = "";
    tb.addToSummary = "";
  }
  return false;
}

/**************************/
/* Paste source reformat  */
/**************************/

function pasteSource() {
  tb.elDlg.innerHTML =
    dialogTop("Paste source", "Paste_Sources", "onDlgPasteSourceBtn") +
    '<label for="srcPaste">Clipboard:</label><br>' +
    '<textarea class="srcPaste" data-op="onDlgPasteSourcePaste" data-id="1" placeholder="Paste a source or URL here." rows="5" cols="80" autofocus></textarea><br>' +
    '<input type="checkbox" class="cbInline" id="cb1" name="cb1" data-op="onDlgPasteSourceCB" data-id="1" value="Inline"' +
    (tb.options.wtplusSourceInline ? " checked" : "") +
    '><label for="cb1"> Inline citation</label><br>' +
    '<label for="resultFld">Citation to add:</label><br>' +
    '<textarea class="resultFld" rows="5" cols="80"></textarea>' +
    '<section class="wtPlusDlgActions">' +
    '<button class="dlgClick" data-op="onDlgPasteSourceBtn" data-id="1" value="default">Select</button>' +
    "</section>";
  attachEvents("button.dlgClick", "click");
  attachEvents("input.cbInline", "input");
  attachEvents("textarea.srcPaste", "paste");
  tb.elDlg.showModal();
}

function onDlgPasteSourceBtn(update) {
  tb.elDlg.close();
  if (update === "1") {
    //Add template
    tb.inserttext = tb.elDlg.querySelectorAll(".resultFld")[0].value;
    tb.inserttext += tb.textAfter[0] === "\n" ? "" : "\n";
    tb.textResult = tb.textBefore + tb.inserttext + tb.textAfter;
    tb.selStart = tb.textBefore.length;
    tb.selEnd = tb.selStart + tb.inserttext.length;
    tb.birthLocationResult = "";
    tb.deathLocationResult = "";
    wtUpdateEdit();
  } else {
    tb.elDlg.innerHTML = "";
    tb.addToSummary = "";
  }
  return false;
}

// eslint-disable-next-line no-unused-vars
function onDlgPasteSourceCB(i, evt) {
  var e = tb.elDlg.querySelectorAll(".resultFld")[0];
  let s = e.value.replace("<ref>", "").replace("</ref>", "").replace("* ", "");
  if (tb.elDlg.querySelectorAll(".cbInline")[0].checked) {
    e.value = "<ref>" + s + "</ref>";
  } else {
    e.value = "* " + s;
  }
}

//listener for paste event
function onDlgPasteSourcePaste(i, evt) {
  if (evt.type == "keypress") {
    var key = evt.which || evt.keyCode;
    if (key === 13) {
      onDlgPasteSourceBtn("1");
    }
  }
  if (evt.type == "paste") {
    var clipdata = evt.clipboardData || window.clipboardData;
    var s = clipdata.getData("text/plain");
    var s1 = "";
    s = decodeURIComponent(s);

    if (dataTables.sources) {
      for (let source of dataTables.sources) {
        var b = false;
        for (let condition of source.conditions) {
          switch (condition.action) {
            case "startsWith":
              b = s.startsWith(condition.find);
              break;
            case "includes":
              b = s.includes(condition.find);
              break;
            default:
              alert("Unknown condition: " + condition.action + " defined for source: " + source.name);
          }
          if (b) break;
        }
        if (b) {
          s1 = s;
          for (let action of source.actions) {
            switch (action.action) {
              case "replaceRegEx": {
                let reg = RegExp(action.from, "mg");
                s1 = s1.replace(reg, action.to);
                break;
              }
              case "replace":
                s1 = s1.replace(action.from, action.to);
                break;
              default:
                alert("Unknown action: " + action.action + " defined for source: " + source.name);
                s1 = "";
            }
            if (s1 == "") break;
          }
          if (s1 !== "") {
            tb.addToSummary = "Added " + source.description;
            break;
          }
        }
      }
    }

    // Adding inline citation
    if (s1 !== "") {
      if (tb.elDlg.querySelectorAll(".cbInline")[0].checked) {
        s1 = "<ref>" + s1 + "</ref>";
      } else {
        s1 = "* " + s1;
      }
    }
    tb.elDlg.querySelectorAll(".resultFld")[0].value = s1;
  }
}

/**************************/
/* Menu events            */
/**************************/

/* for coloredEditor
function posToOffset(txt, pos) {
  const arr = txt.split("\n");
  var len = 0;
  for (var i = 0; i < pos.line; i++) len += length(arr[i]) + 1;
  return len + pos.ch;
}
*/
export async function wtPlus(params) {
  // With the enhanced editor on, work on its text where it is (core/cm_text.js), rather than
  // switching it off (2026-10-14). Only if that fails is it switched off, as before.
  // (The category picker was left switching it off and on until 2026-12-11.)
  tb.editorText = null;
  if (tb.elText.style.display == "none") {
    tb.editorText = await readEnhancedEditor();
    if (!tb.editorText && params.action !== "AddCIBCategory") {
      alert("Enhanced editor is not supported.\n\nTurning it off to use the extension.");
      tb.elEnhanced.click();
      console.log("wt+");
    }
  }

  //Sets all edit variables
  tb.elEnhancedActive = !tb.editorText && tb.elText.style.display == "none";
  if (tb.elEnhancedActive) {
    console.log("wt+ temp Off");
    tb.elEnhanced.click();

    //            alert ('Enhanced editor is not supported.<br>Turn it off to use WikiTree+ extension.');
    /*
		if (window.coloredEditor) {
			tb.textAll = coloredEditor.getValue().replace(/\r\n|\n\r|\n|\r/g, '\n')
			tb.selStart = posToOffset (tb.textAll, coloredEditor.getCursor("from"))
			tb.selEnd = posToOffset (tb.textAll, coloredEditor.getCursor("to"))
*/
  }

  if (tb.editorText) {
    tb.selStart = tb.editorText.from;
    tb.selEnd = tb.editorText.to;
    tb.textAll = tb.editorText.text;
  } else {
    tb.selStart = tb.elText.selectionStart;
    tb.selEnd = tb.elText.selectionEnd;
    tb.textAll = tb.elText.value;
  }
  if (tb.elBirthLocation) {
    tb.birthLocation = tb.elBirthLocation.value;
  }
  if (tb.elDeathLocation) {
    tb.deathLocation = tb.elDeathLocation.value;
  }
  if (tb.elEnhancedActive) {
    tb.elEnhanced.click();
    console.log("wt+ temp On");
  }

  tb.textBefore = tb.textAll.substring(0, tb.selStart);
  tb.textSelected = tb.selEnd == tb.selStart ? "" : tb.textAll.substring(tb.selStart, tb.selEnd);
  tb.textAfter = tb.textAll.substring(tb.selEnd);
  tb.categories = tb.textAll.match(/\[\[Category:.*?\]\]/gim);
  if (tb.categories) {
    tb.categories = tb.categories.join("\n").replace(/\[\[Category:\s*(.*?)\s*\]\]/gim, "$1");
  }
  tb.textResult = tb.textAll;

  if (params.template) {
    //Add template
    paramsCopy(params.template);
    paramsInitialValues();
    editTemplate("Added");
  } else {
    switch (params.action) {
      case "":
        break;
      case "EditTemplate": //Edit template
        //            var expression = /{{[\s\S]*?}}/g
        var expression =
          /\{\{.*?(\[\[[^{}[\]]*?\]\][^{}[\]]*?|\[[^{}[\]]*?\][^{}[\]]*?|\{\{[^{}[\]]*?\}\}[^{}[\]]*?)*?[^{}[\]]*?\}\}/gms;
        var s;
        if (tb.selStart != tb.selEnd) {
          let tem = tb.textSelected.match(expression);
          if (tem && tem.length == 1) {
            s = tb.textSelected.split(expression);
            tb.textBefore += s[0];
            tb.textSelected = tem[0];
            tb.textAfter = s[2] + tb.textAfter;
            tb.selStart = tb.textBefore.length;
            tb.selEnd = tb.selStart + tb.textSelected.length;
            paramsFromSelection();
            editTemplate("Edited");
          } else {
            alert("There is no template in selected text");
          }
        } else {
          let tem = tb.textAll.match(expression);
          if (tem) {
            if (tem.length == 1) {
              s = tb.textAll.split(expression);
              tb.textBefore = s[0];
              tb.textSelected = tem[0];
              tb.textAfter = s[2];
              tb.selStart = tb.textBefore.length;
              tb.selEnd = tb.selStart + tb.textSelected.length;
              paramsFromSelection();
              editTemplate("Edited");
            } else {
              let match = "";
              while ((match = expression.exec(tb.textAll))) {
                if (match.index < tb.selStart && expression.lastIndex > tb.selStart) {
                  tb.textBefore = tb.textAll.substring(0, match.index);
                  tb.textSelected = match[0];
                  tb.textAfter = tb.textAll.substring(expression.lastIndex);
                  tb.selStart = tb.textBefore.length;
                  tb.selEnd = tb.selStart + tb.textSelected.length;
                  paramsFromSelection();
                  editTemplate("Edited");
                  return;
                }
              }
              alert("There is no template at cursor position.");
            }
          } else {
            alert("There is no template on the page.");
          }
        }
        break;

      case "AutoFormat": //automatic formting
        tb.textResult = tb.textAll.replace(/^ *\| *([^ =|]*) *= */gm, "|$1= ");
        tb.birthLocationResult = "";
        tb.deathLocationResult = "";
        tb.addToSummary = "";
        wtUpdateEdit();
        break;

      case "AutoUpdate": //automatic corrections
        AutoUpdate();
        break;

      case "EditBOTConfirm": //EditBOT confirmation
        tb.textResult = tb.textAll.replace(/\|(Review|Manual)\}\}/gm, "|Confirmed}}");
        tb.textResult = tb.textResult.replace(/\s\s\}\}/gm, " ");
        tb.birthLocationResult = "";
        tb.deathLocationResult = "";
        tb.addToSummary = "Confirmation for EditBOT";
        wtUpdateEdit();
        break;

      case "AddTemplate": //add any template
        selectTemplate(params.data);
        break;

      case "FindStickerImage": //add a sticker by its picture
        findStickerImage();
        break;

      case "AddCIBCategory": //add any category
        doSelectCIB(params.data);
        break;

      case "PasteSource": //paste a source citation
        pasteSource();
        break;

      default:
        alert("Unknown event " + params.action);
    }
  }
}

/* Classes */

// eslint-disable-next-line no-unused-vars
const attachClass = (selector, className) => {
  document.querySelectorAll(selector).forEach((i) => i.classList.add(className));
};

/* Events */

const attachEvents = (selector, eventType) => {
  document.querySelectorAll(selector).forEach((i) => i.addEventListener(eventType, (event) => mainEventLoop(event)));
};
function mainEventLoop(event) {
  let element = event.srcElement;
  if (element.tagName == "TD") {
    if (!element.dataset.op) element = element.parentElement;
  }
  const op = element.dataset.op;
  const id = element.dataset.id;
  // (not when this run is working on the enhanced editor's own text)
  if (tb.elText.style.display == "none" && !tb.editorText) {
    alert("Enhanced editor is not supported.\n\nTurning it off to use the extension.");
    console.log("Main");
    tb.elEnhanced.click();
  }

  if (op === "wtPlus") {
    event.preventDefault();
    return wtPlus(id);
  }
  if (op === "onDlgEditTemplateExpCol") {
    event.preventDefault();
    return onDlgEditTemplateExpCol(id);
  }
  if (op === "onDlgEditTemplateRestore") {
    event.preventDefault();
    return onDlgEditTemplateRestore(id);
  }
  if (op === "onDlgEditTemplateInitial") {
    event.preventDefault();
    return onDlgEditTemplateInitial(id);
  }
  if (op === "onDlgEditTemplateFollow") {
    event.preventDefault();
    return onDlgEditTemplateFollow(id);
  }
  if (op === "onDlgEditTemplateBtn") {
    event.preventDefault();
    return onDlgEditTemplateBtn(id);
  }
  if (op === "onDlgEditTemplatePaste") return onDlgEditTemplatePaste(id, event);

  if (op === "onDlgPasteSourcePaste") return onDlgPasteSourcePaste(id, event);
  if (op === "onDlgPasteSourceCB") return onDlgPasteSourceCB(id, event);
  if (op === "onDlgPasteSourceBtn") {
    event.preventDefault();
    return onDlgPasteSourceBtn(id);
  }

  if (op === "onDlgProfileCleanupBtn") {
    event.preventDefault();
    return onDlgProfileCleanupBtn(id);
  }

  if (op === "onDlgSelectTemplateFlt") return onDlgSelectTemplateFlt();
  if (op === "onDlgSelectTemplateBtn") {
    event.preventDefault();
    return onDlgSelectTemplateBtn(id);
  }

  if (op === "onDlgNone") {
    event.preventDefault();
    return;
  }

  console.error("Missing data-op on ", element);
}

function initWTPlus() {
  /* Initialization */
  getFeatureOptions("wtplus").then((result) => {
    tb.options = result;
    //    console.log(tb.options);
  });
  tb.nameSpace = document.title.startsWith("Edit Person ") ? "Profile" : "";
  let w = document.querySelector("h1 > .copyWidget");
  if (w) {
    tb.wikitreeID = w.getAttribute("data-copy-text");
  }
  tb.elText = document.getElementById("wpTextbox1");
  tb.elBirthLocation = document.getElementById("mBirthLocation");
  tb.elDeathLocation = document.getElementById("mDeathLocation");

  tb.elSummary = document.getElementById("wpSummary");
  tb.elEnhanced = document.getElementById("toggleMarkupColor");

  document.getElementById("toolbar").insertAdjacentHTML("beforeend", '<dialog id="wtPlusDlg"></dialog>');
  tb.elDlg = document.getElementById("wtPlusDlg");

  dataTablesLoad("wtPlus");
}
