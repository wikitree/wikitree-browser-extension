/*
Created By: Ian Beacall (Beacall-6)
Feature: Family Status Sync
*/

import $ from "jquery";
import { WikiTreeAPI } from "../../core/API/WikiTreeAPI";
import { shouldInitializeFeature } from "../../core/options/options_storage";
import { mainDomain } from "../../core/pageType";
//import "jquery-ui/themes/base/all.css"; // Optional: Import default theme
import "jquery-ui/ui/widgets/dialog"; // Import dialog widget

let currentPerson;
const shakingTreeSRC = chrome.runtime.getURL("images/tree.gif");

/* -----------------------------------------------------------------------
   INITIALIZATION
---------------------------------------------------------------------- */
shouldInitializeFeature("familyStatusSync").then((result) => {
  if (result) {
    import("./family_status_sync.css");
    init();
  }
});

function init() {
  console.log("Initializing Family Status Sync feature...");

  // Handle "No more siblings"
  $(document).on("change", "input[name='mNoSiblings']", async function () {
    const isChecked = $(this).is(":checked");
    const userId = getUserIdFromPage();

    // 1) Fetch combined list of siblings + parents
    const siblingsAndParents = await fetchSiblingsAndParents(userId);

    // 2) Identify father/mother IDs
    const fatherId = currentPerson?.Father;
    const motherId = currentPerson?.Mother;

    // 3) Split into parents vs. real siblings
    const parents = siblingsAndParents.filter((p) => p.Id === fatherId || p.Id === motherId);
    const realSiblings = siblingsAndParents.filter((p) => p.Id !== fatherId && p.Id !== motherId);

    // 4) Show shaking tree before updates
    showShakingTree();
    let carryOn = true;

    // 5) Update the parent(s) with "mNoChildren"
    //    Because if there's no more siblings for Person X,
    //    that means Person X's parents have no more children.
    if (parents.length > 0) {
      carryOn = await updateProfilesSequentially(
        parents,
        isChecked,
        "mNoChildren", // the parent's box
        "children", // summary text => "No more children"
        "Parent", // We'll refine "Parent" to Father/Mother inside the iframe function
        "Finished updating the parents (no more children)."
      );
    }

    // 6) Update the actual siblings with "mNoSiblings"
    if (carryOn && realSiblings.length > 0) {
      await updateProfilesSequentially(
        realSiblings,
        isChecked,
        "mNoSiblings",
        "siblings",
        "Sibling",
        "Finished updating the siblings (no more siblings)."
      );
    }

    // 7) Hide tree after everything
    hideShakingTree();
  });

  // Handle "No more children"
  $(document).on("change", "input[name='mNoChildren']", async function () {
    const isChecked = $(this).is(":checked");
    const userId = getUserIdFromPage();
    if (isChecked) {
      await handleNoChildrenCheck(userId);
    }
  });
}

function getUserIdFromPage() {
  const urlParams = new URLSearchParams(window.location.search);
  return urlParams.get("u");
}

/* -----------------------------------------------------------------------
   FETCH SIBLINGS + PARENTS
---------------------------------------------------------------------- */
async function fetchSiblingsAndParents(userId) {
  const fields = ["Id", "Father", "Mother", "Name", "FirstName", "RealName", "NoChildren", "BirthDate"];
  const options = { nuclear: 1 };

  const result = await WikiTreeAPI.getPeople(
    "familyStatusSync",
    [userId], // must be an array
    fields,
    options
  );
  const statusText = result[0];
  const peopleList = result[2];

  if (statusText) {
    console.error("Error fetching people:", statusText);
    return [];
  }

  currentPerson = peopleList[userId];
  if (!currentPerson) return [];

  const parentIds = [currentPerson.Father, currentPerson.Mother].filter(Boolean);

  // Combine siblings + parents
  const siblingsAndParents = Object.values(peopleList).filter((person) => {
    // Sibling
    if (
      person.Father === currentPerson.Father &&
      person.Mother === currentPerson.Mother &&
      person.Id !== currentPerson.Id
    ) {
      return true;
    }
    // Parent
    if (parentIds.includes(person.Id)) {
      return true;
    }
    return false;
  });

  // Sort by BirthDate if desired
  siblingsAndParents.sort((a, b) => {
    if (!a.BirthDate) return 1;
    if (!b.BirthDate) return -1;
    return new Date(a.BirthDate) - new Date(b.BirthDate);
  });

  return siblingsAndParents;
}

/* -----------------------------------------------------------------------
   SHOW/HIDE SHAKING TREE
---------------------------------------------------------------------- */
function showShakingTree() {
  const $shakingTree = $(`<img id='shakingTree' src='${shakingTreeSRC}'  />`);
  $("body").append($shakingTree);
}

function hideShakingTree() {
  $("#shakingTree").remove();
}

/* -----------------------------------------------------------------------
   UPDATE PROFILES SEQUENTIALLY
   WikiTree ends the login session when one account saves profiles too
   quickly (about ten saves in fifteen seconds was enough in testing), so
   saves are spaced out, each one is checked, and the run stops at the
   first save that doesn't go through.
   Returns false if the run was stopped, so callers can skip later batches.
---------------------------------------------------------------------- */
const SAVE_GAP_MS = 8000; // from the start of one save to the start of the next
let lastSaveStartedAt = 0;

async function updateProfilesSequentially(profiles, isChecked, checkboxName, noMore, relationship, completionMessage) {
  console.log(`Starting sequential update for ${profiles.length} ${noMore}...`);
  // Append the Checked 'No more ${noMore}' or Unchecked 'No more ${noMore}' to the summary field.
  // Don't overwrite any existing summary text, just append to it.
  const summaryField = $("#wpSummary");
  const existingSummary = summaryField.val() || "";
  const newSummaryText = isChecked ? `Checked 'No more ${noMore}'` : `Unchecked 'No more ${noMore}'`;
  const updatedSummary = existingSummary ? `${existingSummary} ${newSummaryText}` : newSummaryText;
  summaryField.val(updatedSummary);

  for (let i = 0; i < profiles.length; i++) {
    const profile = profiles[i];
    const label = `${relationLabel(profile, relationship, checkboxName)} ${displayName(profile)}`;
    try {
      const outcome = await saveFamilyStatus(profile, isChecked, checkboxName, noMore, () =>
        setProgress(`Updating ${label}…`)
      );
      setProgress("");
      addNotificationLine(outcome === "unchanged" ? `${label} was already set.` : `${label} updated.`);
    } catch (error) {
      console.error(`Failed to update ${profile.Id}:`, error);
      setProgress("");
      const notDone = profiles.slice(i).map((p) => displayName(p));
      showStoppedMessage(error, notDone);
      return false;
    }
  }

  console.log(`Sequential update for ${noMore} finished.`);
  addNotificationLine(completionMessage || "Process complete.");
  setTimeout(() => {
    if (!$("#statusSyncNotification").hasClass("stopped")) {
      $("#statusSyncNotification").remove();
    }
  }, 3000);
  return true;
}

function displayName(profile) {
  return profile.FirstName || profile.RealName || profile.Name;
}

function relationLabel(profile, relationship, checkboxName) {
  if (relationship === "Parent") {
    if (profile.Id === currentPerson?.Father) return "Father";
    if (profile.Id === currentPerson?.Mother) return "Mother";
    return "Parent";
  }
  if (relationship) return relationship;
  return checkboxName === "mNoSiblings" ? "Sibling" : checkboxName === "mNoChildren" ? "Parent/Child" : "Profile";
}

function notificationBox() {
  if ($("#statusSyncNotification").length === 0) {
    $("body").append($("<div></div>").attr("id", "statusSyncNotification"));
  }
  return $("#statusSyncNotification");
}

function addNotificationLine(text) {
  notificationBox().append($("<p></p>").text(text));
}

function setProgress(text) {
  const $box = notificationBox();
  let $progress = $box.find(".statusSyncProgress");
  if (!text) {
    $progress.remove();
    return;
  }
  if ($progress.length === 0) {
    $progress = $("<p class='statusSyncProgress'></p>").appendTo($box);
  }
  $progress.text(text);
}

function showStoppedMessage(error, notDone) {
  hideShakingTree();
  const $box = notificationBox().addClass("stopped");
  const $message = $("<div class='statusSyncStopped'></div>");
  if (error.loggedOut) {
    $message.append(
      $("<p><strong></strong></p>")
        .find("strong")
        .text("WikiTree has logged you out, so the rest were not updated.")
        .end(),
      $("<p></p>").text(
        "Your changes on this page are not saved yet. Log in again in another tab, then save this page."
      )
    );
  } else {
    $message.append($("<p><strong>Stopped.</strong></p>"), $("<p></p>").text(error.message));
  }
  if (notDone.length) {
    $message.append($("<p></p>").text(`Not updated: ${notDone.join(", ")}.`));
  }
  const $close = $("<button type='button' class='statusSyncClose'>Close</button>").on("click", () => $box.remove());
  $box.append($message, $close);
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/* -----------------------------------------------------------------------
   SAVE ONE PROFILE'S "NO MORE ..." BOX
   Reads the profile's edit form, changes the one box and posts the form back.
   Returns "saved" or "unchanged"; throws if the save didn't go through
   (error.loggedOut is set when WikiTree has ended the session).
---------------------------------------------------------------------- */
async function saveFamilyStatus(profile, isChecked, checkboxName, noMore, onSaveStart) {
  const editUrl = `https://${mainDomain}/index.php?title=Special:EditPerson&u=${profile.Id}`;
  const name = displayName(profile);

  const editResponse = await fetch(editUrl, { credentials: "include" });
  const editDoc = new DOMParser().parseFromString(await editResponse.text(), "text/html");
  if (isLoginPage(editDoc)) {
    throw loggedOutError();
  }
  const form = editDoc.querySelector("#editform");
  const checkbox = form?.querySelector(`input[name='${checkboxName}']`);
  if (!form || !checkbox || !form.querySelector("[name='wpEditToken']")) {
    throw new Error(`Couldn't open ${name}'s edit page (it may have a draft or be locked).`);
  }
  if (checkbox.checked === isChecked) {
    return "unchanged";
  }

  // Space the saves out (see SAVE_GAP_MS).
  const gap = lastSaveStartedAt + SAVE_GAP_MS - Date.now();
  if (gap > 0) {
    await wait(gap);
  }
  lastSaveStartedAt = Date.now();
  onSaveStart?.();

  // The form's defaults are the saved profile, so posting it back changes only this box.
  const formData = new FormData(form);
  if (isChecked) {
    formData.set(checkboxName, "1");
  } else {
    formData.delete(checkboxName);
  }
  formData.set("wpSummary", isChecked ? `Checked 'No more ${noMore}'` : `Unchecked 'No more ${noMore}'`);
  formData.set("wpSave", "Save Changes");

  // Use getAttribute('action') because an <input name="action"> shadows form.action.
  const saveUrl = new URL(form.getAttribute("action") || "/index.php", editUrl).href;
  const saveResponse = await fetch(saveUrl, {
    method: "POST",
    body: new URLSearchParams(formData),
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    credentials: "include",
  });
  const resultDoc = new DOMParser().parseFromString(await saveResponse.text(), "text/html");

  // A save that worked lands on the person's profile, which links to their own edit page.
  // A refused one lands on the login page or the member's own profile instead.
  if (isLoginPage(resultDoc)) {
    throw loggedOutError();
  }
  const landedOnProfile = [...resultDoc.querySelectorAll("a[href*='EditPerson']")].some(
    (a) => new URL(a.getAttribute("href"), editUrl).searchParams.get("u") === String(profile.Id)
  );
  if (!saveResponse.ok || resultDoc.querySelector("#editform") || !landedOnProfile) {
    // When WikiTree ends the session it sends the member to their own profile first,
    // so check the session before reporting an ordinary failure.
    if (await isLoggedOut()) {
      throw loggedOutError();
    }
    throw new Error(`WikiTree didn't save ${name}'s profile.`);
  }
  return "saved";
}

function isLoginPage(doc) {
  return !!doc.querySelector("input[name='wpPassword']");
}

async function isLoggedOut() {
  try {
    const response = await fetch(`https://${mainDomain}/index.php?title=Special:EditPerson`, {
      credentials: "include",
    });
    return isLoginPage(new DOMParser().parseFromString(await response.text(), "text/html"));
  } catch {
    return false;
  }
}

function loggedOutError() {
  const error = new Error("WikiTree has logged you out.");
  error.loggedOut = true;
  return error;
}

/* -----------------------------------------------------------------------
   HANDLE "NO MORE CHILDREN"
   - 1) Identify spouse(s), confirm if we want to set "NoChildren" on them.
     2) Then set children "NoSiblings".
---------------------------------------------------------------------- */
async function handleNoChildrenCheck(userId) {
  try {
    const fields = ["Id", "Father", "Mother", "NoChildren", "Name", "FirstName", "RealName", "BirthDate"];
    const options = { nuclear: 1 };

    const result = await WikiTreeAPI.getPeople("familyStatusSync", [userId], fields, options);
    const statusText = result[0];
    const peopleList = result[2];

    if (statusText) {
      console.error("Error fetching user/family:", statusText);
      return;
    }

    const me = peopleList[userId];
    if (!me) return;

    // Identify children
    let children = Object.values(peopleList).filter((p) => p.Father === me.Id || p.Mother === me.Id);
    if (children.length === 0) {
      return;
    }
    // Sort children by birthdate
    children.sort((a, b) => {
      if (!a.BirthDate) return 1;
      if (!b.BirthDate) return -1;
      return new Date(a.BirthDate) - new Date(b.BirthDate);
    });

    // Identify spouse(s)
    const spouseIds = new Set();
    for (const child of children) {
      if (child.Father === me.Id && child.Mother) {
        spouseIds.add(child.Mother);
      } else if (child.Mother === me.Id && child.Father) {
        spouseIds.add(child.Father);
      }
    }

    // We'll gather spouses that need "No more children"
    const spousesToUpdate = [];

    for (const spouseId of spouseIds) {
      let spouseProfile = peopleList[spouseId];
      if (!spouseProfile) {
        await ensureProfileFetched(spouseId, fields);
        spouseProfile = peopleList[spouseId];
      }
      if (!spouseProfile) continue;

      if (!spouseProfile.NoChildren) {
        const spouseName = spouseProfile.FirstName || spouseProfile.RealName || spouseProfile.Name;
        const wantsToSet = await confirmAction(
          `Would you like to set "No more children" on spouse ${spouseName}?<br>
            Then, we will set "No more siblings" on all the children.`
        );
        if (wantsToSet) {
          spousesToUpdate.push(spouseProfile);
        }
      }
    }

    // Show the tree once for the entire multi-step update
    showShakingTree();

    // 1) Update spouses
    if (spousesToUpdate.length > 0) {
      console.log(`Updating ${spousesToUpdate.length} spouses...`);
      const carryOn = await updateProfilesSequentially(
        spousesToUpdate,
        true,
        "mNoChildren",
        "children",
        "Spouse",
        "Finished updating the spouses (no more children)."
      );
      console.log("Spouse updates complete.");
      if (!carryOn) return;
    }

    // 2) Update children with "No more siblings"
    console.log(`Updating ${children.length} children...`);
    await updateProfilesSequentially(
      children,
      true,
      "mNoSiblings",
      "siblings",
      "Child",
      "Finished updating the children (no more siblings)."
    );
    console.log("Children updates complete.");

    hideShakingTree();
  } catch (error) {
    console.error("Error in handleNoChildrenCheck:", error);
  }
}

/* -----------------------------------------------------------------------
   HELPER: FETCH PROFILE IF NEEDED
---------------------------------------------------------------------- */
async function ensureProfileFetched(personId, fields) {
  try {
    const result = await WikiTreeAPI.getPeople("familyStatusSync", [personId], fields, { nuclear: 1 });
    const statusText = result[0];
    if (statusText) {
      console.error(`Error fetching profile ${personId}:`, statusText);
    }
  } catch (err) {
    console.error(`Failed to fetch profile for ${personId}:`, err);
  }
}

/* -----------------------------------------------------------------------
   CUSTOM CONFIRM DIALOG (SweetAlert2)
---------------------------------------------------------------------- */
/* -----------------------------------------------------------------------
   CUSTOM CONFIRM DIALOG (jQuery UI)
---------------------------------------------------------------------- */
async function confirmAction(message) {
  return new Promise((resolve) => {
    const $dialog = $("<div>")
      .html(message)
      .dialog({
        title: "Confirm",
        modal: true,
        buttons: {
          OK: function () {
            resolve(true);
            $(this).dialog("close");
          },
          Cancel: function () {
            resolve(false);
            $(this).dialog("close");
          },
        },
        close: function () {
          $(this).dialog("destroy").remove();
        },
      });
  });
}
