import $ from "jquery";
import { WikiTreeAPI } from "../../core/API/WikiTreeAPI";
import { getFeatureOptions } from "../../core/options/options_storage";
import { profilePerson } from "../../core/common";
import { showCopyMessage } from "../access_keys/access_keys";
import { loadAutoBioModule } from "../auto_bio/auto_bio_loader";
import { findFirstAddedLineOffset, findItemsMissingFromText, getPreBioTextLines } from "../auto_bio/preBioUtils";
import {
  DeactivateEnhancedEditorIfPresent,
  ReactivateEnhancedEditorIfNeeded,
  enhancedEditorOn,
  readEnhancedEditor,
  revealInBiography,
  writeEnhancedEditor,
} from "../../core/enhancedEditor";

const WBE_AUTO_CAT_APP_ID = "WBE_auto_categories";

// What this keeps in window, which a run for the Visual Editor leaves as it was
const pageState = ["profilePerson", "textBeforeTheBio", "addCategories", "sectionsObject", "sourcesSection", "references"];

/** Auto Categories for a biography that isn't in the edit box (it's in the Visual Editor): gives back the new text. */
export async function addCategoriesTo(bio) {
  const { withBioText } = await loadAutoBioModule();
  return withBioText(bio, async () => {
    const before = pageState.map((name) => window[name]);
    try {
      return await withCategories(bio);
    } finally {
      pageState.forEach((name, index) => (window[name] = before[index]));
    }
  });
}

/** The biography with the categories it should have. The Auto Bio helpers read the edit box, or the text they've been given. */
async function withCategories(currentBio) {
  const {
    getLocationCategory,
    getLocationCategoriesForSourcePlaces,
    getFormData,
    sourcesArray,
    splitBioIntoSections,
    assignPersonNames,
    getCitations,
    assignCemeteryFromSources,
    addLocationCategoryToStuffBeforeTheBio,
    getStuffBeforeTheBioText,
    getStickersAndBoxesList,
    addUnsourced,
    getNameVariants,
    getPronouns,
    addOccupationCategories,
    buildFamilyForPrivateProfiles,
  } = await loadAutoBioModule();

  window.autoBioOptions = await getFeatureOptions("autoBio");
  window.autoCategoriesOptions = await getFeatureOptions("autoCategories");

  /* Keep any text that's above the Biography heading (notes, disambiguation, etc.)
  exactly as we found it. Auto Categories is only here to add categories, so unlike
  Auto Bio it doesn't move notes to Research Notes. getStuffBeforeTheBioText() adds
  this back below the categories and templates. */
  window.textBeforeTheBio = getPreBioTextLines(currentBio)
    .filter((line) => line.trim() !== "")
    .join("\n");

  // Initialize an empty array in the global window object
  window.addCategories = [];

  // Get form data and store it in a variable
  const formData = getFormData();

  // Get the text of the profile ID from the page
  const profileId = profilePerson.Name;

  // Get the profile of the person based on the profile ID, and await because it's an async operation
  [window.profilePerson] = await WikiTreeAPI.getProfile(
    WBE_AUTO_CAT_APP_ID,
    profileId,
    "Id,Name,Parents,Siblings,Spouses,Children,LastNameAtBirth,MiddleInitial,MiddleName,Derived.BirthName,Derived.BirthNamePrivate,Gender"
  );

  // Merge the form data into the profilePerson object
  Object.assign(window.profilePerson, formData);

  await buildFamilyForPrivateProfiles();

  // Assign names to the profile person
  assignPersonNames(window.profilePerson);
  window.profilePerson.Pronouns = getPronouns(window.profilePerson);
  window.profilePerson.NameVariants = getNameVariants(window.profilePerson);

  // Split the biography into sections
  window.sectionsObject = splitBioIntoSections();

  // If a Sources section exists, assign it to the global sourcesSection variable
  if (window.sectionsObject.Sources) {
    window.sourcesSection = window.sectionsObject.Sources;
  }

  // Generate an array of sources from the bio
  sourcesArray(currentBio);

  // Get citations from the bio and await because it's an async operation
  await getCitations();

  // Find a cemetery from the sources
  assignCemeteryFromSources();

  // If the birth date or death date is in YYYY-MM format, append -00 to it
  ["BirthDate", "DeathDate"].forEach((date) => {
    if (window.profilePerson[date].match(/^\d{4}-\d{2}-$/)) {
      window.profilePerson[date] = window.profilePerson[date].replace(/-$/, "-00");
    }
  });

  // List of events to check for
  const events = ["Birth", "Marriage", "Death", "Cemetery"];

  // For each event, get the location category and add it to the addCategories array if it doesn't exist already
  for (const event of events) {
    const category = await getLocationCategory(event);
    if (!window.addCategories.includes(category) && category) {
      window.addCategories.push(category);
    }
  }
  window.addCategories.forEach((category) => {
    addLocationCategoryToStuffBeforeTheBio(category);
  });
  const referenceLocations = (await getLocationCategoriesForSourcePlaces()) || [];
  referenceLocations.forEach((category) => {
    addLocationCategoryToStuffBeforeTheBio(category.category);
  });

  if (window.autoCategoriesOptions.unsourced) {
    addUnsourced("autoCategories");
  }
  if (window.autoCategoriesOptions.occupationCategory) {
    addOccupationCategories("autoCategories");
  }

  // Get the text of the stuff before the bio
  let stuffBeforeTheBioText = await getStuffBeforeTheBioText();

  /* Everything above the Biography heading is about to be replaced by stuffBeforeTheBioText,
  which only has categories and boxes. So a sticker from up there has to go under the heading,
  unless it's already there. (Only look under the heading: a sticker that's above it now will
  be gone.) */
  const afterBioHeadingThings = await getStickersAndBoxesList("autoCategories");
  const bioHeadingMatch = currentBio.match(/== ?Biography ?==/i);
  const textAfterBioHeading = bioHeadingMatch
    ? currentBio.slice(bioHeadingMatch.index + bioHeadingMatch[0].length)
    : currentBio;
  const missingAfterBioHeadingThings = findItemsMissingFromText(afterBioHeadingThings, textAfterBioHeading);
  let afterBioHeading = "";
  if (missingAfterBioHeadingThings.length > 0) {
    afterBioHeading = "\n" + missingAfterBioHeadingThings.join("\n");
  }

  if (stuffBeforeTheBioText || afterBioHeading) {
    if (stuffBeforeTheBioText && stuffBeforeTheBioText.match(/\n$/) == null) {
      stuffBeforeTheBioText += "\n";
    }

    currentBio = currentBio.replace(
      /^(.*?)== ?Biography ?==/is,
      `${stuffBeforeTheBioText}== Biography ==${afterBioHeading.replace(/\n+$/, "")}`
    );
  }
  return currentBio;
}

// Export the function addAutoCategories as an asynchronous function
export async function addAutoCategories() {
  const { addWorking, removeWorking } = await loadAutoBioModule();

  addWorking();
  let editor = null;
  let toggledEditor = false;
  let addedAt = null;
  try {
    /* With the enhanced editor (CodeMirror) on, the box is out of date: read the editor and copy its text
    into the box, so the Auto Bio helpers below, which read the box, see it too. The result goes back into
    the editor as one undoable change, so it isn't switched off and on (which loses undo, cursor and
    scroll, 2026-12-11). If the editor can't be read, fall back to switching it off for the run. */
    if (enhancedEditorOn()) {
      editor = await readEnhancedEditor();
      if (editor) {
        $("#wpTextbox1").val(editor.text);
      } else {
        toggledEditor = DeactivateEnhancedEditorIfPresent();
      }
    }
    let currentBio = $("#wpTextbox1").val();
    const originalBio = currentBio;

    currentBio = await withCategories(currentBio);
    if (editor) {
      if (currentBio !== originalBio) {
        // Only the part up to the end of the Biography heading changes: a cursor below it moves with its text.
        const headingEnd = (text) => {
          const match = text.match(/^(.*?)== ?Biography ?==/is);
          return match ? match[0].length : 0;
        };
        const oldEnd = headingEnd(originalBio);
        const newEnd = headingEnd(currentBio);
        const shift = (offset) => (offset >= oldEnd ? offset + newEnd - oldEnd : Math.min(offset, newEnd));
        if (!(await writeEnhancedEditor(currentBio, shift(editor.from), shift(editor.to)))) {
          // (the editor went away during the run: the box is what's left)
          $("#wpTextbox1").val(currentBio);
        }
      }
    } else {
      $("#wpTextbox1").val(currentBio);
    }
    addedAt = findFirstAddedLineOffset(originalBio, currentBio);
  } catch (error) {
    if (WikiTreeAPI.isLikelyAppsServerAccessError(error)) {
      showCopyMessage(WikiTreeAPI.getAppsServerAccessErrorMessage("Auto Categories"), true);
      return;
    }
    throw error;
  } finally {
    ReactivateEnhancedEditorIfNeeded(toggledEditor);
    removeWorking();
  }
  // Scroll to what was added (if anything was), as Genie and WT+ do.
  if (addedAt !== null) await revealInBiography(addedAt);
}
