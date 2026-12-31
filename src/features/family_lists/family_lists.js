import $ from "jquery";
import { shouldInitializeFeature, getFeatureOptions } from "../../core/options/options_storage";
import { WikiTreeAPI } from "../../core/API/WikiTreeAPI";
import { showCopyMessage } from "../access_keys/access_keys";
import "../../core/common.css";
import { profilePerson } from "../../core/common";
import { addLoginButton } from "../../core/loginButton";
import { loadAutoBioModule } from "../auto_bio/auto_bio_loader";
import { isOK, familyArray } from "../../core/common";
import { copyToClipboard, readFromClipboard } from "../../core/clipboard";

const WBE_FAMILY_LISTS_APP_ID = "WBE_family_lists";

async function getFamily() {
  const {
    WBE_AUTO_BIO_APP_ID,
    getBiographySpouseParents,
    getFormData,
    buildFamilyForPrivateProfiles,
    assignPersonNames,
    setOrderBirthDate,
    convertDate,
    getNameVariants,
    getPronouns,
  } = await loadAutoBioModule();

  let profileID;
  if (!window.profileID) {
    profileID = profilePerson.Name;
    window.profileID = profileID;
  }
  if (!window.profilePerson) {
    [window.profilePerson] = await WikiTreeAPI.getProfile(
      WBE_AUTO_BIO_APP_ID,
      profileID,
      "Id,Name,FirstName,MiddleName,MiddleInitial,LastNameAtBirth,LastNameCurrent,Nicknames,LastNameOther,RealName,Prefix,Suffix," +
        "BirthDate,DeathDate,BirthLocation,BirthDateDecade,DeathDateDecade,Gender,IsLiving,Privacy,Father,Mother,HasChildren," +
        "NoChildren,DataStatus,Connected,ShortName,Derived.BirthName,Derived.BirthNamePrivate,LongName,LongNamePrivate,Parents,Children,Spouses,Siblings"
    );
    let originalFirstName;
    if (window.profilePerson) {
      if (window.profilePerson.FirstName) {
        originalFirstName = window.profilePerson.FirstName;
      }
    } else {
      window.profilePerson = {};
      const newProfileQuestion =
        "Is this a new profile? You may get better results by trying again later. Sometimes, the apps server is a little behind the main server.";
      window.autoBioNotes.push(newProfileQuestion);
      if (!window.errorExtra) {
        window.errorExtra = [];
        window.errorExtra.push(newProfileQuestion);
      }
    }
    const formData = getFormData();
    let personKeys = Object.keys(formData);
    personKeys.forEach(function (aKey) {
      if (!(aKey == "BirthDate" && formData[aKey] == null)) {
        window.profilePerson[aKey] = formData[aKey];
      }
    });
    if (!window.profilePerson.Name) {
      window.autoBioNotes.push(
        "Is this profile private? You may get better results by logging in to the apps server (click the button above)."
      );
      window.profilePerson.Name = profileID;
      window.profilePerson.MiddleInitial = "";
      addLoginButton({
        appId: WBE_FAMILY_LISTS_APP_ID,
        btnId: "appsLoginButton",
        btnTitle: "Log in to the apps server for better family list results",
        btnContainer: $("#toolbar"),
      });
    } else {
      window.profilePerson.BirthYear = window.profilePerson.BirthDate?.split("-")[0];
      if (window.profilePerson.DeathDate) {
        window.profilePerson.DeathYear = window.profilePerson?.DeathDate?.split("-")[0];
      }
    }
    await buildFamilyForPrivateProfiles();
    const nuclearFamily = familyArray(window.profilePerson);
    nuclearFamily.forEach(function (member) {
      if (member) {
        assignPersonNames(member);
        setOrderBirthDate(member);
      }
    });
    if (!(Array.isArray(window.profilePerson.Spouses) && window.profilePerson.Spouses.length === 0)) {
      const spouseKeys = Object.keys(window.profilePerson.Spouses);
      const people = await getBiographySpouseParents(spouseKeys, {
        nuclear: 1,
        minGeneration: 1,
      });
      Object.keys(people || {}).forEach(function (key) {
        assignPersonNames(people[key]);
      });
    }
    if (isOK(window.profilePerson.MiddleName)) {
      window.profilePerson.BirthName = window.profilePerson.FirstName + " " + window.profilePerson.MiddleName;
    } else {
      window.profilePerson.BirthName = window.profilePerson.FirstName;
    }

    if (window.profilePerson.RealName == originalFirstName) {
      window.profilePerson.RealName = window.profilePerson.FirstName;
    }
    if (isOK(window.profilePerson.Suffix)) {
      window.profilePerson.BirthNamePrivate =
        window.profilePerson.RealName + " " + window.profilePerson.LastNameAtBirth + " " + window.profilePerson.Suffix;
    } else {
      window.profilePerson.BirthNamePrivate =
        window.profilePerson.RealName + " " + window.profilePerson.LastNameAtBirth;
    }
    assignPersonNames(window.profilePerson);
    if (isOK(window.profilePerson.BirthDate) && window.profilePerson.BirthDate.match("-") == null) {
      window.profilePerson.BirthDate = convertDate(window.profilePerson.BirthDate, "ISO");
    }
    if (isOK(window.profilePerson?.DeathDate) && window.profilePerson?.DeathDate.match("-") == null) {
      window.profilePerson.DeathDate = convertDate(window.profilePerson?.DeathDate, "ISO");
    }
    window.profilePerson.Pronouns = getPronouns(window.profilePerson);
    window.profilePerson.NameVariants = getNameVariants(window.profilePerson);
  }
  return;
}

async function pasteResult() {
  const textarea = document.querySelector("#wpTextbox1");
  textarea.focus();

  try {
    const text = await readFromClipboard(); // use background helper
    const startPos = textarea.selectionStart;
    textarea.value = textarea.value.slice(0, startPos) + text + textarea.value.slice(startPos);
    console.log("Text pasted at cursor position");
  } catch (err) {
    console.error("Oops, unable to paste:", err);
  }
}

// What this keeps in window, which a run for the Visual Editor leaves as it was
const pageState = ["profileID", "profilePerson", "references", "sectionsObject", "sourcesSection", "autoBioNotes"];

/**
 * The text one Family Lists item would add, without copying or pasting it (Genie shows it first,
 * 2026-10-14): {text, message, otherMessage}, or {error} when there's no profile to build from.
 * bio is the biography when it isn't in the edit box: in the Visual Editor.
 */
export async function buildFamilyListText(functionName, bio = null) {
  if (bio === null) return buildListText(functionName);
  const { withBioText, loadAutoBioOptions } = await loadAutoBioModule();
  return withBioText(bio, async () => {
    const before = pageState.map((name) => window[name]);
    pageState.forEach((name) => (window[name] = undefined));
    window.autoBioNotes = [];
    try {
      await loadAutoBioOptions();
      return await buildListText(functionName, bio);
    } finally {
      pageState.forEach((name, index) => (window[name] = before[index]));
    }
  });
}

async function buildListText(functionName, bio = null) {
  const {
    splitBioIntoSections,
    sourcesArray,
    addWorking,
    removeWorking,
    buildBirth,
    buildDeath,
    buildSpouses,
    siblingList,
  } = await loadAutoBioModule();

  await getFamily();
  let result;
  let message;
  let spouses;
  let otherMessage = false;

  if (!window.profilePerson) {
    return { error: "No profile found on the apps server. Please try again a little later." };
  }

  if (functionName == "death" && !window.references) {
    if (bio === null) addWorking();
    window.sectionsObject = splitBioIntoSections();
    if (window.sectionsObject.Sources) {
      window.sourcesSection = window.sectionsObject.Sources;
    }
    sourcesArray(bio ?? $("#wpTextbox1").val());
  }
  switch (functionName) {
    case "birthAndParents":
      result = buildBirth(window.profilePerson) + "\n";
      message = "Birth and Parent Details";
      break;
    case "death":
      result = buildDeath(window.profilePerson) + "\n";
      message = "Death Details";
      removeWorking();
      break;
    case "spouseChildList":
      // For each child in the window.profilePerson.Children object set Displayed to false
      // so that the child list will be displayed when the user clicks on the spouse
      // in the Family List.
      for (const key in window.profilePerson.Children) {
        window.profilePerson.Children[key].Displayed = false;
      }
      spouses = buildSpouses(window.profilePerson);
      result = "";
      if (spouses) {
        spouses.forEach(function (spouse, index) {
          result += spouse.Narrative + "\n" + (index + 1 < spouses.length ? "\n" : "");
        });
        message = "Spouse and Child Details";
      } else {
        message = "No spouse or children found.";
        otherMessage = true;
      }
      for (const key in window.profilePerson.Children) {
        window.profilePerson.Children[key].Displayed = false;
      }
      break;
    case "siblingList":
      result = siblingList(window.profilePerson) + "\n";
      message = "Sibling List";
      break;
    default:
      break;
  }
  return { text: result, message, otherMessage };
}

async function getList(functionName) {
  const { text: result, message, otherMessage, error } = await buildFamilyListText(functionName);
  if (error) {
    showCopyMessage(error, true);
    return;
  }
  copyToClipboard(result).catch((err) => console.error("Copy failed:", err));
  if (
    document.querySelector("#toggleMarkupColor").value == "turn on enhanced editor" ||
    document.querySelector("#toggleMarkupColor").value == "Turn On Enhanced Editor" /*toggles once used*/
  ) {
    pasteResult();
  } else {
    showCopyMessage(message, otherMessage);
  }
}
export async function getFamilyList(args) {
  if (args.functionName) {
    try {
      return await getList(args.functionName);
    } catch (error) {
      if (WikiTreeAPI.isLikelyAppsServerAccessError(error)) {
        showCopyMessage(WikiTreeAPI.getAppsServerAccessErrorMessage("Family Lists"), true);
        return;
      }
      throw error;
    }
  }
}

shouldInitializeFeature("familyLists").then((result) => {
  if (result) {
    import("./family_lists.css");
  }
});
