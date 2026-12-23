import $ from "jquery";
import { addPeopleTable } from "../my_connections/my_connections";
import { shouldInitializeFeature, getFeatureOptions } from "../../core/options/options_storage";
import { familyKeyHTML } from "./family_counts";
import { EXTRA_COLUMN_IDS } from "./extra_columns";

// The user's column choices for the Category Table: { headerId: shown? }.
// Columns not in it use their default, so new columns start as designed.
const COLUMN_CHOICES_KEY = "categoryTable_columns";
// Always shown: the name columns (the given name links to the profile) and birth date.
const FIXED_COLUMNS = new Set(["firstname", "lnab", "lnc", "birthdate"]);
// Hidden until the user ticks them (Created/Edited used to appear only in Wide Table).
const DEFAULT_HIDDEN_COLUMNS = new Set(["created", "edited", ...EXTRA_COLUMN_IDS]);
// Columns whose visibility other CSS also controls (the Wide Table rules), so
// "shown" has to be forced as well as "hidden".
const FORCED_COLUMNS = new Set(["created", "edited"]);

shouldInitializeFeature("categoryTables").then((result) => {
  if (result) {
    import("./category_tables.css");
    addCategoryTableButton();
  }
});

function getPageType() {
  if (window.location.href.match(/Category:Supercentenarians/)) return "superCentenarians";
  if (window.location.href.match(/Category:Centenarians/)) return "centenarians";
  return "category";
}

async function addCategoryTableButton() {
  const personProfilesh2 = $("h2:contains(Person Profiles)");

  personProfilesh2.append(
    $(
      "<button class='small btn btn-secondary categoryTablesButton' title='Build a sortable and filterable table of these profiles'>Table</button>"
    )
  );
  $("button.categoryTablesButton").on("click", async function (e) {
    e.preventDefault();

    if ($(this).hasClass("beenClicked")) {
      $(".tableContainer,.wideTableButton,#buttonBox,#categoryTableOptions").slideToggle();
      $(this).attr("title", "Hide/Show the table");
      return;
    }
    $(this).addClass("beenClicked");

    const superIDs = $("#profile-list a[href^='/wiki/']")
      .map(function () {
        return $(this).attr("href").split("/wiki/")[1].replace(/ /g, "_");
      })
      .get();

    const aTableID = getPageType();

    // If there are more than 200 IDs, you might want to handle that differently
    // For now, let's just take the first 200
    const idsToUse = superIDs.slice(0, 200).join(",");

    // Call addPeopleTable with up to 200 IDs
    await addPeopleTable(idsToUse, aTableID, $("#Persons"), "category");
    await addColumnChooser($("table.peopleTable.category").eq(0));

    const onlyUnconnected = $("<button id='onlyUnconnected' class='small btn btn-secondary'>Only Unconnected</button>");
    onlyUnconnected.appendTo(personProfilesh2);
    onlyUnconnected.on("click", function (e) {
      e.preventDefault();
      // CSS hides the connected rows. The column filters set each row's inline
      // display, so a class on the table lets both apply together.
      const active = !$(this).hasClass("active");
      $(this).toggleClass("active", active);
      $(".peopleTable").toggleClass("onlyUnconnected", active);
    });
  });

  // Add Esc to close family sheet
  $(document).on("keyup", function (e) {
    if (e.key === "Escape") {
      // Find the .familySheet with the highest z-index
      let highestZIndex = 0;
      let lastFamilySheet = null;

      $(".familySheet:visible:not(body.profile .familySheet)").each(function () {
        const zIndex = parseInt($(this).css("z-index"), 10);
        if (zIndex > highestZIndex) {
          highestZIndex = zIndex;
          lastFamilySheet = $(this);
        }
      });

      // Close the .familySheet with the highest z-index
      if (lastFamilySheet) {
        lastFamilySheet.fadeOut();
      }
    }
  });
}

async function getColumnChoices() {
  try {
    const stored = await chrome.storage.local.get(COLUMN_CHOICES_KEY);
    return stored?.[COLUMN_CHOICES_KEY] || {};
  } catch (error) {
    return {};
  }
}

function saveColumnChoices(choices) {
  try {
    chrome.storage.local.set({ [COLUMN_CHOICES_KEY]: choices });
  } catch (error) {
    /* storage unavailable: the choice just isn't remembered */
  }
}

/**
 * "Show columns:" checkboxes above the table, plus the family-colour key.
 * Hiding is by header id; each column's cells (header, filter row, body) are
 * tagged by position. Hidden columns still sort and filter.
 */
async function addColumnChooser(table) {
  if (!table.length || $("#categoryTableOptions").length) return;

  const headers = table.find("thead tr").first().children("th");
  const columns = [];
  headers.each(function (index) {
    const id = this.id;
    if (!id) return;
    const className = "wbeCol-" + id;
    table.find("tr").each(function () {
      $(this).children().eq(index).addClass(className);
    });
    if (!FIXED_COLUMNS.has(id)) {
      columns.push({
        id,
        label: $(this).clone().children().remove().end().text().trim() || id,
        className,
        family: $(this).hasClass("famCount"),
      });
    }
  });

  const choices = await getColumnChoices();
  const hidden = new Set(
    columns
      .map((column) => column.id)
      .filter((id) => (id in choices ? !choices[id] : DEFAULT_HIDDEN_COLUMNS.has(id)))
  );
  // A two-column grid: a label on the left, its controls on the right.
  const options = $("<div id='categoryTableOptions'></div>");
  const addRow = (label, title = "") => {
    $("<div class='optionsLabel'></div>").text(label).attr("title", title).appendTo(options);
    return $("<div class='optionsControls'></div>").appendTo(options);
  };
  const columnRow = addRow("Columns");

  const applyColumn = (column) => {
    const cells = table.find("." + column.className);
    cells.toggleClass("wbeColHidden", hidden.has(column.id));
    if (FORCED_COLUMNS.has(column.id)) cells.toggleClass("wbeColShown", !hidden.has(column.id));
  };
  let keyRow = $();
  const updateKey = () => {
    keyRow.toggle(table.find("thead th.famCount:not(.wbeColHidden)").length > 0);
  };

  // Ordinary columns in table order, then the family counts as their own group.
  const addChoice = (column, container) => {
    const box = $("<input type='checkbox'>").prop("checked", !hidden.has(column.id));
    box.on("change", function () {
      if (this.checked) hidden.delete(column.id);
      else hidden.add(column.id);
      choices[column.id] = this.checked;
      saveColumnChoices(choices);
      applyColumn(column);
      updateKey();
    });
    $("<label class='columnChoice'></label>")
      .append(box, " " + column.label)
      .appendTo(container);
    applyColumn(column);
  };
  columns.filter((column) => !column.family).forEach((column) => addChoice(column, columnRow));
  if (columns.some((column) => column.family)) {
    const countsNote = "How many of each are on WikiTree (numbers only, not the people)";
    const familyRow = addRow("Family counts", countsNote);
    columns.filter((column) => column.family).forEach((column) => addChoice(column, familyRow));
    $("<span class='optionsNote'></span>").text("numbers only, not the people").attr("title", countsNote).appendTo(familyRow);

    const keyLabel = $("<div class='optionsLabel'>Key</div>").appendTo(options);
    const keyControls = $("<div class='optionsControls familyKey'></div>").html(familyKeyHTML()).appendTo(options);
    keyRow = keyLabel.add(keyControls);
  }
  updateKey();

  // Above the table (or the wrapper the Wide Table button puts it in).
  const anchor = table.parent(".tableContainer").length ? table.parent(".tableContainer") : table;
  options.insertBefore(anchor);
}
