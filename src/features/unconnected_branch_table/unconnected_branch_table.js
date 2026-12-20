import $ from "jquery";
import "./unconnected_branch_table.css";
import { checkIfFeatureEnabled, shouldInitializeFeature } from "../../core/options/options_storage";
import { mainDomain, isUnconnectedNotables, isProfilePage } from "../../core/pageType";
import { WikiTreeAPI } from "../../core/API/WikiTreeAPI";
import { showFamilySheet } from "../familyGroup/familyGroup";
import { assignPersonNames } from "../auto_bio/auto_bio_person";
import { addFiltersToWikitables, repositionFilterRow } from "../table_filters/table_filters";
import { profilePerson } from "../../core/common";
import { isOK } from "../../core/common";
import "jquery-ui/ui/widgets/draggable";

const WBE_UB_APP_ID = "WBE_unconnected_branch";
const WBE_UBT_APP_ID = "WBE_unconnected_branch_table";

async function initUnconnectedBranch() {
  if (isUnconnectedNotables) {
    doNotablesSpace();
    return;
  }
  // The button is only for profiles more than a day old. Most pages show that without asking the API.
  if (!isModifiedDaysAgo()) {
    const profileID = profilePerson.Id;
    const [, , people] = await WikiTreeAPI.getPeople(WBE_UB_APP_ID, profileID, "Id,Created,Name");
    const profile = people[profileID];
    if (!profile?.Created || isLessThan24HoursAgo(profile.Created)) return;
  }
  // Add a button to the profile page
  const $unconnectedButton = $(
    `<a href="#n" id="unconnectedBranchButton" class="wbe-button" data-tooltip="Unconnected Branch Table"><span class="icon--unconnected"></span></a>`
  );
  $unconnectedButton.attr("href", "#n");
  if ($("span.clipboardContainer").length > 0) {
    $("span.clipboardContainer").first().append($unconnectedButton);
  } else {
    $unconnectedButton.appendTo(".profile--actions.float-end");
  }
  $("#unconnectedBranchButton").on("click", function (event) {
    event.preventDefault();
    if ($("#unconnectedBranchTable").length == 0) {
      addShakingTree(event);
      unconnectedBranch(event);
    } else {
      $("#unconnectedBranchTable").slideToggle();
    }
  });
}

$(document).on("click", ".unconnectedBranch", function (event) {
  console.log("Unconnected branch clicked");
  const profileID = $(this).data("id");
  console.log("Profile ID:", profileID);
  if ($("#unconnectedBranchTable").length == 0) {
    console.log("Unconnected branch table not found, adding shaking tree and initializing unconnected branch");
    addShakingTree(event);
    unconnectedBranch(event);
  } else if ($("#unconnectedBranchTable").data("id") == profileID) {
    console.log("Toggling unconnected branch table visibility");
    $("#unconnectedBranchTable").slideToggle();
  } else {
    console.log("Different profile ID, sliding up and reinitializing unconnected branch");
    $("#unconnectedBranchTable").slideUp("swing", function () {
      setTimeout(function () {
        $("#unconnectedBranchTable").remove();
        setTimeout(function () {
          addShakingTree(event);
          unconnectedBranch(event);
        }, 500);
      }, 500);
    });
  }
});

const littleTree = chrome.runtime.getURL("images/tree.jpg");
async function doNotablesSpace() {
  const $table = $("table.wikitable");

  // Get all ids for getPerson and
  // add a new column to the start of the table
  const ids = [];
  const rowMap = new Map();

  $table.find("tr").each(function () {
    // add a new column to the start of the table
    const td = $(`<td></td>`);
    $(this).prepend(td);

    const $link = $(this).find("a:first");
    if (!$link.length) return;

    const href = $link.attr("href") || "";
    if (!href.includes("/wiki/")) return;

    const id = decodeURIComponent(href.split("/").pop());
    ids.push(id);
    rowMap.set(id, $(this));

    // Populate the ne column with an icon for unconnected branch
    const realName = $link.text();
    const img = $(`<img src="${littleTree}" title="See Unconnected Branch Table" class="unconnectedBranch">`)
      .data("id", id)
      .data("realName", realName);
    td.append(img);
  });

  function addConnctedClass(id) {
    const $row = rowMap.get(id);
    if ($row) {
      $row.addClass("connected");
    }
  }
  function findAndMarkConnected(people) {
    if (people) {
      Object.values(people).forEach((person) => {
        if (person.Connected) {
          addConnctedClass(person.Name);
        }
      });
    }
  }

  // Get all the people with getPeople (just Name and Connected) so we can flag anyone that became connected in the mean time
  if (ids.length) {
    // Kick off the initial request while we apply other changes to the table
    let chunk = ids.splice(0, 1000);
    console.log(`Retrieiving connected status for ${chunk.length} people (${ids.length} more to go)`);
    WikiTreeAPI.getPeople(WBE_UBT_APP_ID, chunk, "Name,Connected").then(async ([, , people]) => {
      // Add the "connected" class to the row of any connected person
      do {
        findAndMarkConnected(people);
        if (!ids.length) break;
        chunk = ids.splice(0, 1000);
        console.log(`Retrieiving connected status for ${chunk.length} people (${ids.length} more to go)`);
        [, , people] = await WikiTreeAPI.getPeople(WBE_UBT_APP_ID, chunk, "Name,Connected");
      } while (true);
    });
  }
  rowMap.clear();

  setTimeout(function () {
    const content = $("div.body-text").closest("div").parent();

    $("section#Manager").closest("aside").prependTo(content);
    content.addClass("theContent");
    // Add style to head to make the table full width
    $("head").append(`
      <style>
      div.theContent {
        width: auto !important;
      }
      </style>`);

    content.css("width", "auto");
    $(".x-sidebar").remove();
    $(".x-content").css("width", "auto");
  }, 1000);
}

// How long ago the page's "Last modified" date must be for the profile to be surely more than a day old. A
// profile isn't edited before it is created, but the page gives only the date, with no time or time zone.
const MODIFIED_LONG_AGO_MS = 3 * 24 * 60 * 60 * 1000;

/**
 * True when the profile page's "Last modified" date is a few days old or more, so that the profile must have
 * been created more than 24 hours ago. Reads the page, so it costs no request. False if the page has no date.
 */
export function isModifiedDaysAgo() {
  const date = $('meta[itemprop="dateModified"]').attr("content") || $("#Edits time[datetime]").attr("datetime") || "";
  const parts = date.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!parts) return false;
  return Date.now() - Date.UTC(Number(parts[1]), Number(parts[2]) - 1, Number(parts[3])) >= MODIFIED_LONG_AGO_MS;
}

function isLessThan24HoursAgo(dateString) {
  // Split the date string into components
  let year = dateString.substring(0, 4);
  let month = dateString.substring(4, 6);
  let day = dateString.substring(6, 8);
  let hours = dateString.substring(8, 10);
  let minutes = dateString.substring(10, 12);
  let seconds = dateString.substring(12, 14);

  // Create a new date object
  let date = new Date(Date.UTC(year, month - 1, day, hours, minutes, seconds));

  // Get the current date
  let now = new Date();

  // Calculate the difference in milliseconds
  let diff = now - date;

  // Convert milliseconds to hours
  let diffInHours = diff / 1000 / 60 / 60;

  // Check if the difference is less than 24
  if (diffInHours < 24) {
    return true;
  } else {
    return false;
  }
}

shouldInitializeFeature("unconnectedBranchTable").then((result) => {
  if (result) {
    if (
      $(".x-connections").length == 0 &&
      $("a[href*='title=Special:Connection&action=connect&person1Name']").length < 7
    ) {
      initUnconnectedBranch();
    }
  }
});

function addShakingTree(e) {
  const shakingTree = $(
    "<img id='shakingTree' src='" +
      // eslint-disable-next-line no-undef
      chrome.runtime.getURL("images/tree.gif") +
      "'>"
  );
  shakingTree.appendTo("body");
  /* position the shaking tree below the button*/
  const shakingTreeWidth = shakingTree.width();
  const shakingTreeTop = e.pageY + 10;
  const shakingTreeLeft = e.pageX - shakingTreeWidth / 2;
  shakingTree.css({
    position: "absolute",
    top: shakingTreeTop,
    left: shakingTreeLeft,
  });
}
function removeShakingTree() {
  $("#shakingTree").remove();
}

function fillLocations(rows, order) {
  rows.forEach(function (row) {
    $(row)
      .find("td.birthLocation")
      .text($(row).attr("data-birth-location" + order));
    $(row)
      .find("td.deathLocation")
      .text($(row).attr("data-death-location" + order));
  });
}

function multiSort(rows, sortOrders, isDesc, table) {
  let newRows = [];
  let sameOrder = [];
  let lastOrderText = null;

  // Loop through the rows.
  rows.forEach(function (row) {
    // Get the text from the cell with the class of the primary sort order
    const orderText = $(row)
      .find("td." + sortOrders[0])
      .text();

    if (orderText !== lastOrderText) {
      if (sameOrder.length > 0) {
        // Sort the rows that are equal in the primary sort by the remaining sort orders
        sameOrder.sort(function (rowA, rowB) {
          for (let i = 1; i < sortOrders.length; i++) {
            const aText = $(rowA)
              .find("td." + sortOrders[i])
              .text();
            const bText = $(rowB)
              .find("td." + sortOrders[i])
              .text();
            const comparison = isDesc ? bText.localeCompare(aText) : aText.localeCompare(bText);
            if (comparison !== 0) {
              return comparison;
            }
          }
          return 0;
        });

        newRows.push(...sameOrder);
        sameOrder = [];
      }

      lastOrderText = orderText;
    }

    sameOrder.push(row);
  });

  if (sameOrder.length > 0) {
    sameOrder.sort(function (rowA, rowB) {
      for (let i = 1; i < sortOrders.length; i++) {
        const aText = $(rowA)
          .find("td." + sortOrders[i])
          .text();
        const bText = $(rowB)
          .find("td." + sortOrders[i])
          .text();
        const comparison = isDesc ? bText.localeCompare(aText) : aText.localeCompare(bText);
        if (comparison !== 0) {
          return comparison;
        }
      }
      return 0;
    });
    newRows.push(...sameOrder);
  }

  // Delete all rows
  for (let j = table.rows.length - 1; j > 0; j--) {
    if (!table.rows[j].classList.contains("filter-row")) {
      table.deleteRow(j);
    }
  }

  // Add the sorted rows to the table
  const tbody = $(table).find("tbody")[0];
  newRows.forEach((row) => tbody.appendChild(row));
}

function makeTableSortable(table) {
  const thElements = Array.from(table.getElementsByTagName("th"));
  const birthLocationIndex = thElements.findIndex((th) => th.innerText === "Birth Location");
  const deathLocationIndex = thElements.findIndex((th) => th.innerText === "Death Location");

  thElements.forEach((th, i) => {
    if (th.id) {
      th.setAttribute("data-sort", "desc");
    }
    th.addEventListener("click", () => {
      let dataSort = th.getAttribute("data-sort");
      let dataOrder = th.getAttribute("data-order");
      if (i === birthLocationIndex || i === deathLocationIndex) {
        if (dataSort === "desc" && dataOrder === "b2s") {
          dataSort = "asc";
          dataOrder = "s2b";
        } else if (dataSort === "asc" && dataOrder === "s2b") {
          dataSort = "desc";
        } else if (dataSort === "desc" && dataOrder === "s2b") {
          dataSort = "asc";
          dataOrder = "b2s";
        } else if (dataSort === "asc" && dataOrder === "b2s") {
          dataSort = "desc";
        }

        th.setAttribute("data-sort", dataSort);
        th.setAttribute("data-order", dataOrder);
      } else {
        if (dataSort === "desc") {
          dataSort = "asc";
        } else if (dataSort === "asc") {
          dataSort = "desc";
        }
        th.setAttribute("data-sort", dataSort);
      }

      let rows = Array.from(table.rows).slice(1);
      // Filter out '.filter-row'
      rows = rows.filter((row) => !row.classList.contains("filter-row"));

      let reversed = "";
      if (dataOrder === "b2s") {
        reversed = "-reversed";
      }

      let isDesc = dataSort === "desc";
      fillLocations(rows, reversed);

      rows.sort((rowA, rowB) => {
        let aText = $(rowA.cells[i]).attr("data-sort-date") || rowA.cells[i].innerText || rowA.cells[i].textContent;
        let bText = $(rowB.cells[i]).attr("data-sort-date") || rowB.cells[i].innerText || rowB.cells[i].textContent;
        return isDesc ? bText.localeCompare(aText) : aText.localeCompare(bText);
      });

      for (let j = table.rows.length - 1; j > 0; j--) {
        // Do not delete the filter row
        if (!table.rows[j].classList.contains("filter-row")) {
          table.deleteRow(j);
        }
      }

      const tbody = $(table).find("tbody")[0];
      rows.forEach((row) => tbody.appendChild(row));
      repositionFilterRow(table);

      // Object of sort order classes
      const sortOrderClasses = {
        birthLocation: ["birthDate", "deathLocation"],
        deathLocation: ["birthDate", "birthLocation"],
        birthDate: ["birthLocation", "deathDate"],
        deathDate: ["deathLocation", "birthDate"],
        firstNames: ["lastNameAtBirth", "lastNameCurrent", "birthLocation"],
        lastNameAtBirth: ["firstNames", "lastNameCurrent", "birthLocation"],
        lastNameAtCurrent: ["firstNames", "lastNameAtBirth", "birthLocation"],
      };

      // If the clicked header was one of the sort order classes, do a secondary sort
      const sortOrderClass = th.id.replace(/TH/, "");
      if (sortOrderClasses[sortOrderClass]) {
        multiSort(rows, [sortOrderClass].concat(sortOrderClasses[sortOrderClass]), isDesc, table);
      }

      // Loop through the rows. If the cell is empty, the sort will put it at the top. Move it to the bottom.
      for (let j = table.rows.length - 1; j > 0; j--) {
        if (table.rows[j].cells[i].innerText === "" && table.rows[j].classList.contains("filter-row") === false) {
          tbody.appendChild(table.rows[j]);
        }
      }
    });
  });
}

async function unconnectedBranch(event) {
  let profileID = profilePerson.Id;
  let littleTree = $(event.target);
  let row;
  if (event && !isProfilePage) {
    littleTree = $(event.target);
    row = littleTree.closest("tr");
    profileID = decodeURIComponent(row.find("a").first().attr("href").split("/").pop());
  }

  console.log("Profile ID:", profileID);

  // Initialize the cache object if it doesn't exist
  if (!window.unconnectedBranch) {
    window.unconnectedBranch = {};
    // Optional: For cache size limit
    window.unconnectedBranchCacheOrder = [];
  }

  const CACHE_TTL = 60 * 60 * 1000; // Optional TTL
  const MAX_CACHE_SIZE = 100; // Optional cache size limit
  const now = Date.now();

  const cachedData = window.unconnectedBranch[profileID];
  console.log("Cached data:", cachedData);
  let people = {};
  if (!cachedData || now - cachedData.timestamp > CACHE_TTL) {
    const fields =
      "FirstName,MiddleName,LastNameAtBirth,LastNameCurrent,LastNameOther,RealName,BirthDate,BirthLocation,DeathDate,DeathLocation," +
      "BirthDateDecade,DeathDateDecade,Touched,Created,Gender,Father,Mother,Id,Name,Privacy,DataStatus,ShortName,Derived.BirthNamePrivate,Derived.BirthName," +
      "LongNamePrivate,Connected";
    [, , people] = await WikiTreeAPI.getPeople(WBE_UBT_APP_ID, profileID, fields, { nuclear: 10 });
    // console.log("People:", people);
    // Store the data in the cache with timestamp
    window.unconnectedBranch[profileID] = {
      data: people,
      timestamp: now,
    };

    // Optional: Manage cache size
    window.unconnectedBranchCacheOrder.push(profileID);
    if (window.unconnectedBranchCacheOrder.length > MAX_CACHE_SIZE) {
      const oldestProfileID = window.unconnectedBranchCacheOrder.shift();
      delete window.unconnectedBranch[oldestProfileID];
    }
  } else {
    people = cachedData.data;
    // Update cache order for LRU policy
    const index = window.unconnectedBranchCacheOrder.indexOf(profileID);
    if (index > -1) {
      window.unconnectedBranchCacheOrder.splice(index, 1);
      window.unconnectedBranchCacheOrder.push(profileID);
    }
  }
  const peopleArray = Object.values(people);
  // console.log("People array:", peopleArray);
  const isConnected = peopleArray[0].Connected;
  const branchText = isConnected ? "Connected! Connections" : "Unconnected Branch";
  const realName = profilePerson.FullName;
  const theTable = $(
    `<div id='unconnectedBranchTable' class='wbe-popup'>
    <table>
    <caption>
    <w>↔</w>
    <x class='small button'>x</x>${realName ? realName + ": " : ""}${branchText}</caption>
    <thead>
    <tr>
    <th></th>
    <th id='firstNamesTH'>First Name(s)</th>
    <th id='lastNameAtBirthTH' title='Last Name at Birth'>LNAB</th>
    <th title='Current Last Name' id='lastNameCurrentTH'>CLN</th>
    <th id='birthDateTH' class='date'>Birth Date</th>
    <th id='birthLocationTH' data-order='b2s' data-sort='desc'>Birth Location</th>
    <th class='date' id='deathDateTH'>Death Date</th>
    <th id='deathLocationTH' data-order='b2s' data-sort='desc'>Death Location</th>
    <!--<th id='createdTH' data-sort='desc'>Created</th>-->
    <th id='modifiedTH' data-sort='desc'>Modified</th>
    </tr>
    </thead>
    <tbody></tbody>
    </table>
    </div>`
  );
  const theBody = theTable.find("tbody");

  // Add ResizeObserver to caption
  const caption = theTable.find("caption")[0];
  if (caption) {
    const resizeObserver = new ResizeObserver((entries) => {
      for (let entry of entries) {
        const height = entry.borderBoxSize?.[0]?.blockSize || entry.contentRect.height;
        theTable[0].style.setProperty("--caption-height", `${height}px`);
      }
    });
    resizeObserver.observe(caption);
  }
  peopleArray.forEach((person) => {
    ["BirthDate", "DeathDate"].forEach((date) => {
      if (person[date]) {
        person["order" + date] = person[date];
      } else if (person[date + "Decade"]) {
        person["order" + date] = person[date + "Decade"].substring(0, 3) + "5" || " ";
        person[date] = person[date + "Decade"];
      }
      if (!isOK(person[date])) {
        person[date] = "";
      }
    });
    person.Parents = {};
    person.parentsText = "";
    ["Mother", "Father"].forEach((parent) => {
      if (person[parent]) {
        if (people[person[parent]]) {
          let aParent = people[person[parent]];
          person.Parents[person[parent]] = aParent;
        }
      }
    });
    assignPersonNames(person);
    const parentKeys = Object.keys(person.Parents);
    parentKeys.forEach((key) => {
      const parent = person.Parents[key];
      person.parentsText += `<a href="https://${mainDomain}/wiki/${parent.Name}" target="_blank">${parent.PersonName?.FullName}</a><br>`;
    });
    // Add each person to the table
    const homeIconHTML = $(`<span class='showFamilySheet' title="Family Group" data-id="${person.Name}">🏠</span>`);
    let gender = person.Gender || "";
    if (person.DataStatus?.Gender == "blank") {
      gender = "blank";
    }
    const birthLocation = person.BirthLocation || "";
    const birthLocationReversed = birthLocation.split(", ").reverse().join(", ");
    const deathLocation = person.DeathLocation || "";
    const deathLocationReversed = deathLocation.split(", ").reverse().join(", ");

    if (!person.LastNameAtBirth) {
      if (person.Parents) {
        if (person.Parents[person.Father]) {
          person.LastNameAtBirth = person.Parents[person.Father].LastNameAtBirth || "Private";
        } else if (person.Parents[person.Mother]) {
          person.LastNameAtBirth = person.Parents[person.Mother].LastNameAtBirth || "Private";
        } else {
          person.LastNameAtBirth = "Private";
        }
      } else {
        person.LastNameAtBirth = "Private";
      }
    }

    function addHyphensToDate(date) {
      if (date) {
        // Take the first 8 digits and add hyphens
        return date.substring(0, 4) + "-" + date.substring(4, 6) + "-" + date.substring(6, 8);
      } else {
        return "";
      }
    }

    const theRow = $(
      `<tr data-gender="${gender}" data-birth-location="${birthLocation}" data-birth-location-reversed="${birthLocationReversed}" data-death-location="${deathLocation}" data-death-location-reversed='${deathLocationReversed}'>
      <td class='homeRow'></td>
      <td class='firstNames'><a href="https://${mainDomain}/wiki/${person.Name}" target="_blank">${
        person.PersonName.FirstNames
      }</a></td>
      <td class='lastNameAtBirth'>${person.LastNameAtBirth}</td>
      <td class='lastNameCurrent'>${person.LastNameCurrent || ""}</td>
      <td class='birthDate' data-sort-date='${person.BirthDate}'>${person.BirthDate.replace(/-00/g, "")}</td>
      <td class='birthLocation'>${birthLocation}</td>
      <td class='deathDate' data-sort-date='${person.DeathDate}'>${person.DeathDate.replace(/-00/g, "")}</td>
      <td class='deathLocation'>${deathLocation}</td>
      <!--<td class='created' data-sort-date='${person.Created}'>${addHyphensToDate(person.Created)}</td>-->
      <td class='modified' data-sort-date='${person.Touched}'>${addHyphensToDate(person.Touched)}</td>
      </tr>`
    );
    theBody.append(theRow);
    theRow.find(".homeRow").append(homeIconHTML);
    homeIconHTML.on("click", function (e) {
      const personID = $(this).data("id");
      if (typeof showFamilySheet === "function") {
        showFamilySheet(e.target, personID, true);
      }
    });
  });

  theTable.appendTo("body");
  theTable.data("id", profileID);
  theTable.draggable();
  theTable.fadeIn();
  theTable.on("dblclick", function () {
    $(this).fadeOut();
  });
  let buttonPosition;
  let buttonHeight;
  buttonPosition = $("#unconnectedBranchButton").offset();
  buttonHeight = $("#unconnectedBranchButton").height();
  if (littleTree) {
    buttonPosition = littleTree.offset();
    buttonHeight = littleTree.height();
  }

  const tablePosition = {
    top: buttonPosition.top + buttonHeight + 10,
  };
  $("#unconnectedBranchTable").css(tablePosition);
  $("#unconnectedBranchTable").slideDown("slow");
  $("#unconnectedBranchTable x").on("click", function () {
    $("#unconnectedBranchTable").slideUp();
  });
  $("#unconnectedBranchTable w").on("click", function () {
    $("#unconnectedBranchTable").toggleClass("wrap");
  });
  $("#unconnectedBranchTable").draggable();
  $("#unconnectedBranchTable").on("dblclick", function () {
    $(this).slideUp("swing");
  });
  makeTableSortable(document.getElementById("unconnectedBranchTable").getElementsByTagName("table")[0]);
  removeShakingTree();
  //setTimeout(function () {
  addFiltersToWikitables($("#unconnectedBranchTable table")[0]);
  //}, 1000);
}
