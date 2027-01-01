/*
Created By: Ian Beacall (Beacall-6)
*/

import $ from "jquery";
import { shouldInitializeFeature, getFeatureOptions } from "../../core/options/options_storage";
import { mainDomain, isProfileEdit, isProfilePage } from "../../core/pageType";
import { getProfilePersonInfo } from "../../core/common";
import { getObjectStores, distRelDbKeyFor, getUserWtId } from "../../core/common";
import { WikiTreeAPI } from "../../core/API/WikiTreeAPI";
import { getConnectionJSON, getRelationJSON } from "../../core/API/wwwWikiTree";
import { deriveRelationshipFromLegacyDoc } from "./legacyRelationshipParser";
import { PersonName } from "../auto_bio/person_name";
import { isUserSpouseOnPage, isSpouseWord, spouseWord, relationshipBoxText } from "./spouseRelationship";
import { hasPrivateChildren, hasPrivateFamily, inferFromFamily, readFamily } from "./familyInference";

export const CONNECTION_DB_NAME = "ConnectionFinderWTE";
export const CONNECTION_DB_VERSION = 2;
export const CONNECTION_STORE_NAME = "distance2";
export const RELATIONSHIP_DB_NAME = "RelationshipFinderWTE";
export const RELATIONSHIP_DB_VERSION = 2;
export const RELATIONSHIP_STORE_NAME = "relationship2";
let profilePerson;
let profileID;
let options = {};

// For testing: view a profile as if logged in as another member by adding URL parameters, e.g.
//   https://www.wikitree.com/wiki/Combs-1234?wbe_test_as=Combs-9000&wbe_test_as_name=Major
//   wbe_test_as       WT ID of the member to impersonate (or set the testAs constant below)
//   wbe_test_as_name  their colloquial (preferred first) name; fetched from the API if omitted
// While impersonating, cached distance/relationship records are neither read nor written.
const testAs = null;

function getTestAsParams() {
  const params = new URLSearchParams(window.location.search);
  return {
    id: params.get("wbe_test_as") || testAs,
    name: params.get("wbe_test_as_name") || "",
  };
}

function isTestAsActive() {
  return Boolean(getTestAsParams().id);
}

function getEffectiveUserId() {
  return getTestAsParams().id || getUserWtId();
}

let testAsColloquialName = null;
async function getEffectiveUserColloquialName() {
  const { id, name } = getTestAsParams();
  if (!id) {
    return document.getElementById("userData")?.dataset?.mcolloquialname || "";
  }
  if (name) return name;
  if (testAsColloquialName == null) {
    try {
      const [person] = await WikiTreeAPI.getProfile(WBE_DIST_REL_APP_ID, id, "RealName,FirstName");
      testAsColloquialName = person?.RealName || person?.FirstName || "";
      console.log("[WBE dist-rel] test-as colloquial name from API:", testAsColloquialName);
    } catch (error) {
      console.log("[WBE dist-rel] could not fetch test-as colloquial name", error);
      testAsColloquialName = "";
    }
  }
  return testAsColloquialName;
}

// When true, manual click refreshes use the legacy getConnectionJSON/getRelationJSON endpoints
// instead of the WikiTreeAPI.getConnections path, and the result is stored with source:"legacy"
// so it is never silently overwritten by a stale API result.
// Set to false once the WikiTree getConnections path-computation bug is fixed.
const PREFER_LEGACY_ON_MANUAL_REFRESH = true;

export function initDistanceDB(onDistanceSuccess) {
  initDb(CONNECTION_DB_NAME, CONNECTION_DB_VERSION, CONNECTION_STORE_NAME, "distance", onDistanceSuccess);
}

export function initRelationshipDB(onRelationshipSuccess) {
  initDb(RELATIONSHIP_DB_NAME, RELATIONSHIP_DB_VERSION, RELATIONSHIP_STORE_NAME, "relationship", onRelationshipSuccess);
}

export function initDistanceAndRelationshipDBs(onDistanceSuccess, onRelationshipSuccess) {
  initDistanceDB(onDistanceSuccess);
  initRelationshipDB(onRelationshipSuccess);
}

const WBE_DIST_REL_APP_ID = "WBE_distance_and_relationship";
// These lookups run by themselves on every profile visit and are among the heaviest calls on the API
// server. When it's overloaded, retrying would triple them; a failed lookup is tried again on a later
// visit instead (see FAILED_RETRY_MS).
WikiTreeAPI.disableRetriesFor(WBE_DIST_REL_APP_ID);
const EN_DASH = "\u2013";

function initDb(dbName, dbVersion, storeName, oldStoreName, onSuccess) {
  const dbOpenReq = window.indexedDB.open(dbName, dbVersion);
  dbOpenReq.onupgradeneeded = async (event) => {
    const db = event.target.result;
    const objStores = getObjectStores(db);
    switch (event.oldVersion) {
      case 0: // there is no old store
        db.createObjectStore(storeName, { keyPath: "theKey" });
        break;

      case 1:
        if (!objStores.includes(storeName)) {
          const newStore = db.createObjectStore(storeName, { keyPath: "theKey" });
          if (oldStoreName && objStores.includes(oldStoreName)) {
            console.log(`Converting '${oldStoreName}'`);

            const transaction = event.target.transaction;
            const oldObjectStore = transaction.objectStore(oldStoreName);

            // Open a cursor to iterate through the records in the old object store
            const cursorRequest = oldObjectStore.openCursor();

            cursorRequest.onsuccess = (event) => {
              const cursor = event.target.result;
              if (cursor) {
                const record = cursor.value;
                record.theKey = distRelDbKeyFor(record.id, record.userId);
                const addReq = newStore.add(record);

                addReq.onsuccess = () => {
                  cursor.continue(); // Move to the next record
                };

                addReq.onerror = (error) => {
                  console.log(`Failed to convert ${record.theKey}`, error);
                };
              } else {
                // We're done
                db.deleteObjectStore(oldStoreName);
              }
            };

            cursorRequest.onerror = (error) => {
              console.log(`Could not open cursor on '.${dbName}.${oldStoreName}'`, error);
            };
          }
        }
    }
  };

  dbOpenReq.onsuccess = (event) => {
    const db = event.target.result;

    // Handle the version change event - this is triggered when another thread opened the
    // database with a new (higher) version number and executed their onupgradeneeded event
    db.onversionchange = () => {
      console.warn(`Database version change detected. Closing database ${dbName}.`);
      db.close(); // Close the database to allow the upgrade
      alert(`The IndexedDB database ${dbName} had a version change. Please refresh this page.`);
    };

    onSuccess(event);
  };

  dbOpenReq.onerror = (event) => {
    console.error(`Error opening IndexedDB ${dbName}.${storeName}:`, event.target.error);
  };

  dbOpenReq.onblocked = () => {
    console.warn(`IndexedDB database ${dbName}.${storeName} upgrade blocked by another open connection.`);
    alert(`Please close other WikiTree tabs, or restart your browser to allow the database ${dbName} to be upgraded.`);
  };
}

shouldInitializeFeature("distanceAndRelationship").then(async (result) => {
  if (isProfileEdit) return;
  profilePerson = getProfilePersonInfo();
  profileID = profilePerson?.Name;

  const userID = getEffectiveUserId();

  // On their own profile, the featured connections show that the member is connected.
  if (result && isProfilePage && profileID == userID && !isTestAsActive() && isPageProfileConnected()) {
    noteUserConnected(userID);
  }

  if (result && isProfilePage && profileID != userID && profileID != "") {
    import("./distanceAndRelationship.css");
    options = await getFeatureOptions("distanceAndRelationship");
    if (isTestAsActive()) {
      // Compute fresh as the impersonated user; skip the cache entirely.
      console.log("[WBE dist-rel] test-as mode active:", getTestAsParams());
      initDistanceAndRelationship(userID, profileID);
    } else {
      initDistanceAndRelationshipDBs(
        (event) => onDistancesSuccess(event, profileID, userID),
        (event) => onRelationsSuccess(event, profileID, userID)
      );
    }
    if (options.alignImageAndCopyButtonsToTop) {
      $("#person .page--title").removeClass("align-items-lg-center");
    }
  }
});

// Set when a fresh relationship computation has been kicked off, so the two
// parallel cache callbacks (distance and relationship) don't start duplicate fetches.
let relationshipFlowStarted = false;

// The profile's "Last modified" date (YYYY-MM-DD), read from the page so that it costs no request.
function getProfileModifiedDate() {
  const date =
    document.querySelector('meta[itemprop="dateModified"]')?.getAttribute("content") ||
    document.querySelector("#Edits time[datetime]")?.getAttribute("datetime") ||
    "";
  return /^\d{4}-\d{2}-\d{2}/.test(date) ? date.slice(0, 10) : "";
}

// Records made before profileModified was saved have only the time of the lookup, and the oldest
// not even that; updatedAt was added at the end of February 2026.
const OLDEST_UPDATED_AT = Date.UTC(2026, 1, 28);

// True when the profile has been edited since the cached result was looked up.
function isProfileChangedSince(record) {
  const modified = getProfileModifiedDate();
  if (!modified) return false;
  const known =
    record.profileModified || new Date(Number(record.updatedAt) || OLDEST_UPDATED_AT).toISOString().slice(0, 10);
  return modified > known;
}

// How long to wait before repeating a lookup that gave nothing to show. "No result" is for an
// unconnected or private profile, or no path; it isn't for good, as the profile can become connected
// through someone else. "Failed" is for a server error, so that a struggling server isn't asked again
// on every visit.
const NO_RESULT_RETRY_MS = 24 * 60 * 60 * 1000;
const FAILED_RETRY_MS = 60 * 60 * 1000;

// True while we should leave a lookup alone. Editing the profile ends the wait.
function isWaitingToRetry(record) {
  return Number(record?.retryAfter) > Date.now() && record.triedModified === getProfileModifiedDate();
}

// Note on the record when to try again, keeping any result already saved there.
function saveRetryTime(initStoreDB, storeName, userID, profileID, failed) {
  if (isTestAsActive()) return;
  mergeIntoRecord(initStoreDB, storeName, userID, profileID, () => ({
    triedModified: getProfileModifiedDate(),
    retryAfter: Date.now() + (failed ? FAILED_RETRY_MS : NO_RESULT_RETRY_MS),
  }));
}

function onRelationsSuccess(event, profileID, userID) {
  const db = event.target.result;
  getDistRelCacheRecord(db, RELATIONSHIP_STORE_NAME, profileID, userID, (relationRecord) => {
    // A record with no relationship field only holds the distance; "" means "looked up, none found".
    const isCached = relationRecord?.relationship != undefined;
    if (isCached) {
      if ($(".yourRelationshipText").length < 2) {
        const sortedAncestors = sortCommonAncestorsByCouple(relationRecord.commonAncestors);
        addRelationshipText(
          relationRecord.relationship,
          cleanCommonAncestors(sortedAncestors),
          relationRecord.bloodRelationship
        );
      }
    }
    if ((!isCached || isProfileChangedSince(relationRecord)) && !isWaitingToRetry(relationRecord)) {
      // A distance record can exist without a relationship record (e.g. after a failed
      // or interrupted write), and the distance path never refetches a cached
      // distance - so the relationship (text, and the record the ancestor badges rely on)
      // would stay missing until the member clicks to refresh. Fetch it directly,
      // after a short delay so a full init started by the distance path wins.
      setTimeout(() => {
        if (!relationshipFlowStarted) {
          console.log("[WBE dist-rel] relationship record missing or out of date; fetching relationship directly");
          doRelationshipText(userID, profileID, relationRecord?.source === "legacy" ? "legacy" : "api");
        }
      }, 500);
    }
  });
}

// A profile the member hasn't looked up shows what can be worked out from its family (showDistanceFromFamily),
// or else a "?°" badge, and is only looked up when they click it:
// these are among the heaviest queries on the API server, and this feature is on by default.
// A cached distance is used until the profile is edited or the member clicks to refresh it. Don't
// refresh it just because it is old.
function onDistancesSuccess(event, profileID, userID) {
  const db = event.target.result;
  getDistRelCacheRecord(db, CONNECTION_STORE_NAME, profileID, userID, (distanceRecord) => {
    const isWaiting = isWaitingToRetry(distanceRecord);
    if (isWaiting) {
      // Stop the relationship callback from starting a lookup of its own.
      relationshipFlowStarted = true;
    }
    if (!(distanceRecord?.distance > 0) || distanceRecord.source === FAMILY_SOURCE) {
      // It hasn't been looked up, but a family member we know of may tell us. If not, there's nothing to look
      // up until the member asks. This also stops the relationship callback.
      relationshipFlowStarted = true;
      showDistanceFromFamily(userID, profileID, distanceRecord).then((shown) => {
        if (!shown) showPlaceholderBadgeIfConnectable(userID, profileID);
      });
    } else {
      // A distance to a connected profile means that the member is connected too.
      if (isPageProfileConnected()) noteUserConnected(userID);
      showDistanceBadge(distanceRecord.distance, userID, profileID, "\nClick to refresh.");

      if (isProfileChangedSince(distanceRecord) && !isWaiting) {
        console.log("[WBE dist-rel] profile edited since the cached lookup; refreshing in background");
        // A result the member got by clicking came from the legacy endpoint; refresh it the same way.
        initDistanceAndRelationship(userID, profileID, distanceRecord.source === "legacy", false);
      }
    }
  });
}

// The source of records that were worked out from family members rather than looked up. If only an upper limit
// is known, they have "atMost" instead of "distance", so that the tables that list distances leave it out.
const FAMILY_SOURCE = "family";

// Saved records for these WikiTree IDs, as a Map by ID.
function getSavedRecords(initStoreDB, storeName, ids, userID) {
  return new Promise((resolve) => {
    initStoreDB((event) => {
      const db = event.target.result;
      const objectStore = db.transaction(storeName, "readonly").objectStore(storeName);
      const records = new Map();
      let waiting = ids.length;
      const done = () => {
        if (--waiting > 0) return;
        db.close();
        resolve(records);
      };
      ids.forEach((id) => {
        const request = objectStore.get(distRelDbKeyFor(id, userID));
        request.onsuccess = () => {
          if (request.result) records.set(id, request.result);
          done();
        };
        request.onerror = done;
      });
    });
  });
}

// The degrees that CC7 Changes has saved, as a Map by WikiTree ID. Empty if the member doesn't use it.
function getCC7Degrees(userID) {
  return new Promise((resolve) => {
    const degrees = new Map();
    const request = window.indexedDB.open("CC7Database");
    // It doesn't exist. Leave it to CC7 Changes to create.
    request.onupgradeneeded = (event) => event.target.transaction.abort();
    request.onerror = (event) => {
      event.preventDefault?.();
      resolve(degrees);
    };
    request.onsuccess = (event) => {
      const db = event.target.result;
      const finish = () => {
        db.close();
        resolve(degrees);
      };
      try {
        const getAll = db.transaction("cc7Profiles", "readonly").objectStore("cc7Profiles").index("userId").getAll(userID);
        getAll.onsuccess = () => {
          getAll.result.forEach(({ Name, Degrees }) => {
            if (Name && Degrees > 0) degrees.set(Name.replace(/ /g, "_"), Number(Degrees));
          });
          finish();
        };
        getAll.onerror = finish;
      } catch (error) {
        finish(); // an old version, without this store
      }
    };
  });
}

// Set once a worked-out distance has been shown, to { savedRecord }.
let workedOut = null;

// Show the distance, and the relationship if it's certain, using what we have saved about the family
// members on the page. Makes no requests. Resolves to false if nothing is known about them.
async function showDistanceFromFamily(userID, profileID, savedRecord, clickTip = "Click to check it.") {
  const family = readFamily(document, profileID);
  const ids = family.map(({ id }) => id);
  let inferred = null;
  let cc7Degree;
  if (userID) {
    const none = new Map();
    const [distances, relationships, cc7Degrees] = await Promise.all([
      ids.length ? getSavedRecords(initDistanceDB, CONNECTION_STORE_NAME, ids, userID) : none,
      ids.length ? getSavedRecords(initRelationshipDB, RELATIONSHIP_STORE_NAME, ids, userID) : none,
      getCC7Degrees(userID),
    ]);
    const known = new Map();
    ids.forEach((id) => {
      const relationship = relationships.get(id);
      const found = [distances.get(id)?.distance, relationship?.distance, cc7Degrees.get(id)].filter((d) => d > 0);
      const distance = found.length ? Math.min(...found) : undefined;
      known.set(id, { ...relationship, distance, atMost: distances.get(id)?.atMost });
    });
    inferred = inferFromFamily(family, known, userID, profileID, {
      privateChildren: hasPrivateChildren(document),
      privateFamily: hasPrivateFamily(document),
    });
    cc7Degree = cc7Degrees.get(String(profileID).replace(/ /g, "_"));
  }

  const certain = [inferred?.isCertain && inferred.distance, cc7Degree, savedRecord?.distance].filter((d) => d > 0);
  const limits = [inferred?.distance, savedRecord?.atMost].filter((d) => d > 0);
  if (!certain.length && !limits.length) return false;
  const distance = Math.min(...certain, ...limits);
  const isCertain = certain.includes(distance);
  const { via, viaDistance, steps } = inferred || {};
  let how = "";
  if (inferred?.distance === distance) {
    how = viaDistance === 0 ? "" : `Worked out from ${via.name} (${viaDistance}°).`;
  } else if (cc7Degree === distance) {
    how = "From your saved CC7.";
  }
  showDistanceBadge(distance, userID, profileID, `\n${how} ${clickTip}`.replace("\n ", "\n"));
  workedOut = { savedRecord };
  if (isPageProfileConnected()) noteUserConnected(userID);

  const spouseLabel = userSpouseLabel();
  const bloodText = steps
    ? relationshipFromPathAnalysis({ upSteps: steps.up, downSteps: steps.down }, profilePerson.Gender)
    : "";
  const commonAncestors = sortCommonAncestorsByCouple(inferred?.commonAncestors || []);
  if (spouseLabel || bloodText) addRelationshipText(bloodText, commonAncestors);

  // Save it, so that the next new profile along the line can be worked out from this one.
  const details = {
    source: FAMILY_SOURCE,
    distance: isCertain ? distance : undefined,
    atMost: isCertain ? undefined : distance,
    profileModified: getProfileModifiedDate(),
    updatedAt: Date.now(),
  };
  mergeIntoRecord(initDistanceDB, CONNECTION_STORE_NAME, userID, profileID, () => details);
  if (spouseLabel || bloodText) {
    mergeIntoRecord(initRelationshipDB, RELATIONSHIP_STORE_NAME, userID, profileID, () => ({
      ...details,
      relationship: spouseLabel || bloodText,
      bloodRelationship: spouseLabel ? bloodText : "",
      commonAncestors,
    }));
  }
  return true;
}

function normalizeWtIdForLookup(wtId) {
  return String(wtId || "")
    .trim()
    .toLowerCase();
}

function getDistRelCacheRecord(db, storeName, profileID, userID, onRecord) {
  const transaction = db.transaction(storeName, "readonly");
  const objectStore = transaction.objectStore(storeName);
  const exactKey = distRelDbKeyFor(profileID, userID);
  const getReq = objectStore.get(exactKey);

  getReq.onsuccess = () => {
    if (getReq.result != undefined) {
      onRecord(getReq.result);
      return;
    }

    // If exact key misses, fall back to matching by profile ID. This keeps cached values visible
    // when a user ID is temporarily unavailable (for example, apps-server auth/session mismatch).
    const profileIdNorm = String(profileID || "").trim();
    const userIdNorm = normalizeWtIdForLookup(userID);
    let latestAnyUserMatch;
    let latestSameUserMatch;
    const cursorReq = objectStore.openCursor();

    cursorReq.onsuccess = (event) => {
      const cursor = event.target.result;
      if (!cursor) {
        // Another member's record is only a stand-in while we don't know who the user is.
        onRecord(latestSameUserMatch || (userIdNorm ? undefined : latestAnyUserMatch));
        return;
      }

      const value = cursor.value;
      if (String(value?.id || "").trim() === profileIdNorm) {
        const currentUpdatedAt = Number(value?.updatedAt || 0);

        if (!latestAnyUserMatch || currentUpdatedAt > Number(latestAnyUserMatch?.updatedAt || 0)) {
          latestAnyUserMatch = value;
        }

        if (userIdNorm) {
          const valueUserIdNorm = normalizeWtIdForLookup(value?.userId);
          if (valueUserIdNorm && valueUserIdNorm === userIdNorm) {
            if (!latestSameUserMatch || currentUpdatedAt > Number(latestSameUserMatch?.updatedAt || 0)) {
              latestSameUserMatch = value;
            }
          }
        }
      }

      cursor.continue();
    };

    cursorReq.onerror = (error) => {
      console.log(`Error while scanning ${storeName} DB for fallback cache record`, error);
      onRecord(undefined);
    };
  };

  getReq.onerror = (error) => {
    console.log(`Error while retrieving ${storeName} from DB`, error);
    onRecord(undefined);
  };
}

// "wife"/"husband"/"spouse" when the page lists the (effective) user as the profile person's spouse.
function userSpouseLabel() {
  return isUserSpouseOnPage(document, getEffectiveUserId()) ? spouseWord(profilePerson?.Gender) : "";
}

function addRelationshipText(relationship, commonAncestors, bloodRelationship = "") {
  $(".yourRelationshipText")?.remove();
  const { main: oText, also: alsoText } = relationshipBoxText(relationship, bloodRelationship, userSpouseLabel());
  if (!oText) return;
  // A spouse with no blood relationship has no common ancestors to list. A spouse who is
  // also a blood relative gets "Your wife", then "Also your 12th cousin..." and the ancestors.
  if (!Array.isArray(commonAncestors) || (isSpouseWord(oText) && !alsoText)) {
    commonAncestors = [];
  }
  const commonAncestorTextResult = commonAncestorText(commonAncestors);
  let commonAncestorTextOut = commonAncestorTextResult.text;
  // If the first common ancestor is a direct parent on both sides, render a short single-line label
  let cousinText;
  const firstIsDirectParent =
    Array.isArray(commonAncestors) &&
    commonAncestors.length > 0 &&
    Number(commonAncestors[0].path1Length) === 1 &&
    Number(commonAncestors[0].path2Length) === 1;

  const alsoHtml = alsoText ? `<div class='alsoRelationship'>Also your ${alsoText}</div>` : "";
  if (firstIsDirectParent && !alsoText) {
    cousinText = $(
      `<div class='yourRelationshipText' title='Click to refresh' class='relationshipFinder'>Your ${oText}</div>`
    );
  } else {
    cousinText = $(
      `<div class='yourRelationshipText' title='Click to refresh' class='relationshipFinder'>Your ${oText}${alsoHtml}
      <ul class='yourCommonAncestor'>${commonAncestorTextOut}</ul>
      </div>`
    );
  }
  if (options.relationshipBoxPosition == "below") {
    if ($("#person [id='Death']").length > 0) {
      $("#person [id='Death']").first().after(cousinText);
    } else if ($("#person [id='Birth']").length > 0) {
      $("#person [id='Birth']").first().after(cousinText);
    } else if ($("#person h1[itemprop='name']").length > 0) {
      $("#person h1[itemprop='name']").first().after(cousinText);
    }
  } else {
    $("#person h1[itemprop='name']").after(cousinText);
  }

  // When the user turns the box off, keep it on the page but hidden: Change Family Lists
  // reads its text to decide whether to label the profile's parents as ancestors.
  if (options.showRelationship === false) {
    cousinText.addClass("relationshipHidden");
    return;
  }

  if (cousinText.next("span.large").length > 0) {
    cousinText.after($("<br>"));
  }
  $(".yourRelationshipText").on("click", function (e) {
    e.stopPropagation();
    let id1 = getEffectiveUserId();
    let id2 = profilePerson.Name;
    initDistanceAndRelationship(id1, id2, true);
  });
  if (commonAncestorTextResult.count > 2) {
    $(".yourRelationshipText").append($("<button class='btn btn-pill-sm showMoreAncestors'>More</button>"));
    $(".showMoreAncestors").on("click", function (e) {
      e.preventDefault();
      e.stopPropagation();
      $(this).text(function (_, text) {
        return text === "More" ? "Less" : "More";
      });
      $(".yourCommonAncestor li:nth-child(n+3)").toggle();
    });
  }
}

function commonAncestorText(commonAncestors) {
  let result = {};
  let ancestorTextOut = "";
  const profileGender = profilePerson.Gender;
  let possessiveAdj = "their";
  if (profileGender == "Male") {
    possessiveAdj = "his";
  }
  if (profileGender == "Female") {
    possessiveAdj = "her";
  }
  let ancestorsAdded = [];
  commonAncestors.forEach(function (commonAncestor) {
    const myAncestorType = ancestorType(commonAncestor.path1Length - 1, commonAncestor.ancestor.mGender)?.toLowerCase();
    const thisAncestorType = ancestorType(
      commonAncestor.path2Length - 1,
      commonAncestor.ancestor.mGender
    )?.toLowerCase();
    if (myAncestorType && thisAncestorType && !ancestorsAdded.includes(commonAncestor.ancestor.mName)) {
      // If this is a direct ancestor for both sides (parent), render a short label like "Your father" only.
      if (Number(commonAncestor.path1Length) === 1 && Number(commonAncestor.path2Length) === 1) {
        ancestorTextOut += `<li>Your ${myAncestorType}</li>`;
      } else {
        // Prefer explicit profile name when available: "is Ian's father" instead of "is his father"
        const profileFirstName = profilePerson?.FirstName || "";
        const profilePossessive = profileFirstName ? `${profileFirstName.replace(/'/g, "\\'")}'s` : possessiveAdj;
        ancestorTextOut += `<li>Your ${myAncestorType},
      <a href="https://${mainDomain}/wiki/${commonAncestor.ancestor.mName}">${commonAncestor.ancestor.mDerived.LongNameWithDates}</a>,
      is ${profilePossessive} ${thisAncestorType}.</li>`;
      }
      ancestorsAdded.push(commonAncestor.ancestor.mName);
    }
  });
  result.text = ancestorTextOut;
  result.count = ancestorsAdded.length;
  return result;
}

// Common ancestors usually come in couples. Keep each couple together (ancestors the
// same number of steps from both people) rather than listing all the men and then all
// the women, and put the father before the mother within each couple.
function sortCommonAncestorsByCouple(commonAncestors) {
  if (!Array.isArray(commonAncestors)) return [];
  const genderScore = (entry) => {
    const gender = (entry?.ancestor?.mGender || "").toLowerCase();
    return gender === "male" ? 0 : gender === "female" ? 1 : 2;
  };
  const pathLengths = (entry) => [Number(entry?.path1Length) || 0, Number(entry?.path2Length) || 0];
  const coupleKey = (entry) => pathLengths(entry).join("|");

  const couples = new Map();
  commonAncestors.forEach((entry) => {
    const key = coupleKey(entry);
    if (!couples.has(key)) {
      couples.set(key, { total: pathLengths(entry).reduce((sum, n) => sum + n, 0), entries: [] });
    }
    couples.get(key).entries.push(entry);
  });

  // Closest couple first; sort is stable, so equally distant couples keep their original order.
  return [...couples.values()]
    .sort((a, b) => a.total - b.total)
    .flatMap((couple) => [...couple.entries].sort((a, b) => genderScore(a) - genderScore(b)));
}

function cleanCommonAncestors(commonAncestors) {
  if (!Array.isArray(commonAncestors)) return [];
  return commonAncestors.map((ancestor) => {
    const { ancestor: anc = {}, ...rest } = ancestor || {};
    let longName = anc?.mDerived?.LongNameWithDates || longNameWithDatesFromPathPerson(anc);
    // Records cached before the "(LNAB)" format still read "Joan Davies (…)"; upgrade them.
    const oldName = [anc.mFirstName, anc.mLastNameCurrent || anc.mLastNameAtBirth].filter(Boolean).join(" ");
    const newName = displayName(anc.mFirstName, anc.mLastNameAtBirth, anc.mLastNameCurrent);
    if (oldName && newName !== oldName && longName.startsWith(`${oldName} (`)) {
      longName = newName + longName.slice(oldName.length);
    }
    const mDerived = { LongNameWithDates: longName };
    return {
      ...rest,
      ancestor: {
        ...anc,
        mDerived,
      },
    };
  });
}

function fixOrdinalSuffix(s) {
  return s;
}

function normalizeDateRangeDashes(s) {
  if (!s || typeof s !== "string") return s;
  // Replace hyphen/minus/em/en dashes with a single en dash and trim whitespace around it
  return s.replace(/\s*[–—-]\s*/g, EN_DASH);
}

function isFiniteNumber(n) {
  return Number.isFinite(Number(n));
}

function estimateDistanceFromRelationship(relationshipText) {
  const rel = String(relationshipText || "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
  if (!rel) return null;

  if (rel === "self") return 0;
  if (/\bsibling\b|\bbrother\b|\bsister\b/.test(rel)) return 1;

  // Cousins: 1st cousin => 4, 2nd cousin => 6, etc. + removed count.
  const cousinMatch = rel.match(/^(\d+)(?:st|nd|rd|th)? cousin(?: (once|twice|\d+ times) removed)?$/);
  if (cousinMatch) {
    const n = Number(cousinMatch[1]);
    let removed = 0;
    const rem = cousinMatch[2] || "";
    if (rem === "once") removed = 1;
    else if (rem === "twice") removed = 2;
    else {
      const m = rem.match(/(\d+) times/);
      if (m) removed = Number(m[1]);
    }
    return 2 * (n + 1) + removed;
  }
  if (/^cousin(?: (once|twice|\d+ times) removed)?$/.test(rel)) {
    const remMatch = rel.match(/(once|twice|\d+ times) removed/);
    if (!remMatch) return 4;
    if (remMatch[1] === "once") return 5;
    if (remMatch[1] === "twice") return 6;
    const m = remMatch[1].match(/(\d+) times/);
    return 4 + (m ? Number(m[1]) : 0);
  }

  const hasGrand = /\bgrand/.test(rel);
  const greatCount = (rel.match(/\bgreat\b/g) || []).length;
  const ordinalGreat = rel.match(/^(\d+)(?:st|nd|rd|th)? great\b/);
  const extraGreat = ordinalGreat ? Math.max(Number(ordinalGreat[1]) - 1, 0) : 0;
  const totalGreat = greatCount + extraGreat;

  // direct ancestor/descendant families
  if (/\bfather\b|\bmother\b|\bparent\b|\bson\b|\bdaughter\b|\bchild\b/.test(rel)) {
    // parent/child = 1; grand* = 2; each great adds 1.
    if (!hasGrand) return 1;
    return 2 + totalGreat;
  }

  // avuncular families
  if (/\buncle\b|\baunt\b|\bnephew\b|\bniece\b/.test(rel)) {
    // uncle/nephew = 2; grand* = 3; each great adds 1.
    if (!hasGrand) return 2;
    return 3 + totalGreat;
  }

  return null;
}

function isUpPathType(pathType) {
  // Accept both string pathType values (e.g. 'parent') and numeric codes (e.g. 1)
  if (pathType === null || pathType === undefined) return false;
  // Numeric codes returned by newer API variants
  if (typeof pathType === "number" || String(pathType).match(/^\d+$/)) {
    const n = Number(pathType);
    // 1 -> up/parent (heuristic mapping)
    return n === 1;
  }
  const s = String(pathType || "").toLowerCase();
  // Match exact tokens or substrings like 'bioparent' or 'adoptive parent'
  return s.includes("parent") || s.includes("father") || s.includes("mother");
}

function isDownPathType(pathType) {
  // Accept both string pathType values (e.g. 'child') and numeric codes (e.g. 2)
  if (pathType === null || pathType === undefined) return false;
  if (typeof pathType === "number" || String(pathType).match(/^\d+$/)) {
    const n = Number(pathType);
    // 2 -> down/child (heuristic mapping)
    return n === 2;
  }
  const s = String(pathType || "").toLowerCase();
  return s.includes("child") || s.includes("son") || s.includes("daughter");
}

function removedText(removed) {
  if (removed === 1) return " once removed";
  if (removed === 2) return " twice removed";
  return ` ${removed} times removed`;
}

function yearFromDate(value) {
  const text = String(value || "").trim();
  if (!text || text === "0000-00-00") return "";
  const match = text.match(/^(\d{4})/);
  if (!match) return "";
  return match[1] === "0000" ? "" : match[1];
}

function yearFromDecade(value) {
  const text = String(value || "").trim();
  if (!text) return "";
  const match = text.match(/^(\d{3})0s$/);
  return match ? `${match[1]}0` : "";
}

function certaintyPrefixFromDataStatus(pathPerson, fieldName) {
  const status = String(pathPerson?.DataStatus?.[fieldName] || "")
    .trim()
    .toLowerCase();
  if (status === "guess") return "abt. ";
  if (status === "before") return "bef. ";
  if (status === "after") return "aft. ";
  return "";
}

// WikiTree style: "Joan (Smith) Davies" when the birth surname differs from the current one.
function displayName(firstName, lastNameAtBirth, lastNameCurrent) {
  // PersonName prints "(LNAB) null" when LastNameCurrent is missing, so fall back to the LNAB.
  return new PersonName({
    FirstName: firstName || "",
    LastNameAtBirth: lastNameAtBirth || "",
    LastNameCurrent: lastNameCurrent || lastNameAtBirth || "",
  }).withParts(["FirstName", "LastNameAtBirth", "LastNameCurrent"]);
}

function longNameWithDatesFromPathPerson(pathPerson) {
  const baseName =
    displayName(pathPerson.FirstName, pathPerson.LastNameAtBirth, pathPerson.LastNameCurrent) ||
    pathPerson.Name ||
    "Unknown";
  const birthYear = yearFromDate(pathPerson.BirthDate) || yearFromDecade(pathPerson.BirthDateDecade) || "?";
  const deathYear = yearFromDate(pathPerson.DeathDate) || yearFromDecade(pathPerson.DeathDateDecade) || "?";
  const birthPrefix = birthYear !== "?" ? certaintyPrefixFromDataStatus(pathPerson, "BirthDate") : "";
  const deathPrefix = deathYear !== "?" ? certaintyPrefixFromDataStatus(pathPerson, "DeathDate") : "";
  return `${baseName} (${birthPrefix}${birthYear}${EN_DASH}${deathPrefix}${deathYear})`;
}

function descendantType(stepsDown, gender) {
  const childType = gender === "Male" ? "son" : gender === "Female" ? "daughter" : "child";
  if (stepsDown <= 1) return childType;
  if (stepsDown === 2) return `grand${childType}`;
  if (stepsDown === 3) return `great grand${childType}`;
  return `${ordinal(stepsDown - 2)} great grand${childType}`;
}

function auntUncleType(stepsUp, gender) {
  const base = gender === "Male" ? "uncle" : gender === "Female" ? "aunt" : "aunt or uncle";
  if (stepsUp <= 1) return base;
  if (stepsUp === 2) return `grand${base}`; // e.g. granduncle / grandaunt
  if (stepsUp === 3) return `great grand${base}`; // e.g. great granduncle
  return `${ordinal(stepsUp - 2)} great grand${base}`;
}

function nieceNephewType(stepsDown, gender) {
  const base = gender === "Male" ? "nephew" : gender === "Female" ? "niece" : "niece or nephew";
  if (stepsDown <= 1) return base;
  if (stepsDown === 2) return `grand${base}`; // e.g. grandnephew / grandniece
  if (stepsDown === 3) return `great grand${base}`;
  return `${ordinal(stepsDown - 2)} great grand${base}`;
}

function analyzeAncestorPath(path) {
  let upSteps = 0;
  for (let index = 1; index < path.length; index++) {
    if (isUpPathType(path[index]?.pathType)) {
      upSteps++;
    } else {
      break;
    }
  }

  const ancestorIndex = upSteps;
  let downSteps = 0;
  for (let index = ancestorIndex + 1; index < path.length; index++) {
    if (isDownPathType(path[index]?.pathType)) {
      downSteps++;
    }
  }

  return {
    upSteps,
    downSteps,
    ancestorIndex,
    ancestorNode: path[ancestorIndex],
  };
}

export function relationshipFromPathAnalysis(pathAnalysis, profileGender) {
  const { upSteps, downSteps } = pathAnalysis;

  if (upSteps === 0 && downSteps === 0) return "self";
  if (downSteps === 0) return ancestorType(Math.max(upSteps - 1, 0), profileGender)?.toLowerCase() || "relative";
  if (upSteps === 0) return descendantType(downSteps, profileGender);

  if (upSteps === 1 && downSteps === 1) {
    return profileGender === "Male" ? "brother" : profileGender === "Female" ? "sister" : "sibling";
  }
  if (upSteps >= 2 && downSteps === 1) {
    return auntUncleType(Math.max(upSteps - 1, 0), profileGender);
  }
  if (upSteps === 1 && downSteps >= 2) {
    return nieceNephewType(Math.max(downSteps - 1, 0), profileGender);
  }

  const cousinNumber = Math.min(upSteps, downSteps) - 1;
  let relationship = cousinNumber > 0 ? `${ordinal(cousinNumber)} cousin` : "cousin";
  const removed = Math.abs(upSteps - downSteps);
  if (removed > 0) {
    relationship += removedText(removed);
  }
  return relationship;
}

function asCommonAncestorEntry(person, path1Length, path2Length) {
  if (!person || !person.Name) return null;
  return {
    ancestor_id: person.Id,
    path1Length,
    path2Length,
    ancestor: {
      mId: person.Id,
      mName: person.Name,
      mFirstName: person.FirstName || "",
      mLastNameCurrent: person.LastNameCurrent || "",
      mLastNameAtBirth: person.LastNameAtBirth || "",
      mGender: person.Gender || "",
      mDerived: {
        LongNameWithDates: longNameWithDatesFromPathPerson(person),
      },
    },
  };
}

function synthesizeCommonAncestorsFromLegacyDoc(doc) {
  if (!doc) return [];
  const results = [];

  // Look for paragraphs that say "This makes X the father/mother/... of Y." or similar
  const paras = Array.from(doc.querySelectorAll("p"));
  const re = /This makes\s+(.+?)\s+the\s+([a-zA-Z ]+?)\s+of\s+([\s\S]+?)\./i;

  paras.forEach((p) => {
    const txt = p.textContent.replace(/\s+/g, " ").trim();
    const m = txt.match(re);
    if (m) {
      const ancestorLabel = m[1].trim();
      const rel = m[2].trim().toLowerCase();
      const subjectName = m[3].trim();

      // Try to find an option or link that contains the ancestor label to get an Id/Name
      let id = 0;
      let slug = ancestorLabel;
      const opt = Array.from(doc.querySelectorAll("select#trailSelection option, option")).find(
        (o) => o.textContent && o.textContent.includes(ancestorLabel)
      );
      if (opt && opt.value) id = Number(opt.value) || 0;
      const link = Array.from(p.querySelectorAll("a")).find(
        (a) => a.textContent && a.textContent.includes(ancestorLabel)
      );
      if (link && link.getAttribute("href")) {
        const href = link.getAttribute("href");
        const parts = href.split("/");
        const possible = parts.pop() || parts.pop();
        if (possible) slug = possible;
      }

      const role = rel.includes("father") || rel.includes("mother") || rel.includes("parent") ? "parent" : rel;

      const person = {
        Id: id,
        Name: slug || ancestorLabel,
        FirstName: ancestorLabel,
        LastNameCurrent: "",
        LastNameAtBirth: "",
        Gender:
          role === "parent" && /father/i.test(rel) ? "Male" : role === "parent" && /mother/i.test(rel) ? "Female" : "",
        BirthDateDecade: "?",
        DeathDateDecade: "?",
      };

      // Heuristic: set both sides to 1 (parent) so commonAncestorText renders "Your father" etc.
      const entry = asCommonAncestorEntry(person, 1, 1);
      if (entry) results.push(entry);
    }
  });

  return results;
}

function commonAncestorsFromPath(path, pathAnalysis) {
  const ancestor = pathAnalysis.ancestorNode;
  const entry = asCommonAncestorEntry(ancestor, pathAnalysis.upSteps, pathAnalysis.downSteps);
  return entry ? [entry] : [];
}

function pathTypeToken(node) {
  return String(node?.pathType || "")
    .trim()
    .toLowerCase();
}

function pathStatusToken(node) {
  const status = node?.pathStatus;
  return Number.isFinite(Number(status)) ? Number(status) : String(status || "");
}

function pathsMatchExceptAncestor(firstPath, secondPath, ancestorIndex) {
  if (!Array.isArray(firstPath) || !Array.isArray(secondPath)) return false;
  if (firstPath.length !== secondPath.length) return false;
  if (ancestorIndex < 0 || ancestorIndex >= firstPath.length) return false;

  for (let index = 0; index < firstPath.length; index++) {
    if (index === ancestorIndex) continue;

    const a = firstPath[index] || {};
    const b = secondPath[index] || {};

    if (Number(a?.Id) !== Number(b?.Id)) {
      return false;
    }

    if (pathTypeToken(a) !== pathTypeToken(b)) {
      return false;
    }

    if (pathStatusToken(a) !== pathStatusToken(b)) {
      return false;
    }
  }

  return true;
}

async function getOtherMostRecentCommonAncestor(userID, profileID, firstData, firstPathAnalysis) {
  const ignoredAncestorId = Number(firstPathAnalysis?.ancestorNode?.Id);
  if (!Number.isFinite(ignoredAncestorId) || ignoredAncestorId <= 0) {
    return null;
  }

  try {
    const secondData = await WikiTreeAPI.getConnections(
      WBE_DIST_REL_APP_ID,
      [userID, profileID],
      "Id,Name,Gender,FirstName,LastNameCurrent,LastNameAtBirth,BirthDate,DeathDate,BirthDateDecade,DeathDateDecade,DataStatus",
      { relation: 2, ignoreIds: [ignoredAncestorId] }
    );
    console.log("[WBE dist-rel] getConnections (relation=2, ignoreIds) response:", {
      ignoredAncestorId,
      secondData,
    });

    if (!Array.isArray(secondData?.path) || secondData.path.length === 0) {
      return null;
    }

    const secondPathAnalysis = analyzeAncestorPath(secondData.path);

    const samePathShape =
      secondPathAnalysis.upSteps === firstPathAnalysis.upSteps &&
      secondPathAnalysis.downSteps === firstPathAnalysis.downSteps &&
      secondPathAnalysis.ancestorIndex === firstPathAnalysis.ancestorIndex;
    if (!samePathShape) {
      return null;
    }

    if (!pathsMatchExceptAncestor(firstData.path, secondData.path, firstPathAnalysis.ancestorIndex)) {
      return null;
    }

    const secondAncestor = secondPathAnalysis.ancestorNode;
    if (!secondAncestor?.Name) {
      return null;
    }

    if (Number(secondAncestor?.Id) === ignoredAncestorId) {
      return null;
    }

    return secondAncestor;
  } catch (error) {
    console.log("Could not retrieve second MRCA using ignoreIds", error);
    return null;
  }
}

// The path names the child of the common ancestor on each side: one on the user's line, one on
// the profile's. Any other parent those two children share (usually the ancestor's spouse) is a
// common ancestor at the same distance, so no second getConnections call is needed to confirm it.
// A parent of only one of them is a half relation's other parent and is left out.
// Returns null when either child is hidden from us, so the caller can try another way.
async function getSharedParentsOfPathChildren(path, pathAnalysis) {
  const { ancestorIndex } = pathAnalysis;
  const userSideChild = path[ancestorIndex - 1];
  const profileSideChild = path[ancestorIndex + 1];
  const keyFor = (node) => node?.Name || (Number(node?.Id) > 0 ? Number(node.Id) : null);
  const userSideKey = keyFor(userSideChild);
  const profileSideKey = keyFor(profileSideChild);
  if (!userSideKey || !profileSideKey) {
    return null;
  }

  try {
    const relatives = await WikiTreeAPI.getRelatives(
      WBE_DIST_REL_APP_ID,
      [userSideKey, profileSideKey],
      "Id,Name,Gender,FirstName,LastNameCurrent,LastNameAtBirth,BirthDate,DeathDate,BirthDateDecade,DeathDateDecade,DataStatus",
      { getParents: true }
    );
    console.log("[WBE dist-rel] getRelatives (getParents) response for path children", relatives);

    const parentsOf = (node) => {
      const item = relatives?.find((relative) => Number(relative?.person?.Id) === Number(node.Id));
      return item?.person ? Object.values(item.person.Parents || {}) : null;
    };
    const userSideParents = parentsOf(userSideChild);
    const profileSideParents = parentsOf(profileSideChild);
    if (!userSideParents || !profileSideParents) {
      return null;
    }

    const firstAncestorId = Number(pathAnalysis.ancestorNode?.Id);
    return userSideParents.filter(
      (parent) =>
        parent?.Name &&
        Number(parent.Id) !== firstAncestorId &&
        profileSideParents.some((other) => Number(other?.Id) === Number(parent.Id))
    );
  } catch (error) {
    console.log("Could not retrieve parents of path children for common ancestor display", error);
    return null;
  }
}

async function augmentWithOtherParentCommonAncestor(userID, profileID, data, pathAnalysis, commonAncestors) {
  if (!(pathAnalysis.upSteps >= 1 && pathAnalysis.downSteps >= 1)) {
    return commonAncestors;
  }

  let otherAncestors = await getSharedParentsOfPathChildren(data.path, pathAnalysis);
  if (otherAncestors === null) {
    const otherMrca = await getOtherMostRecentCommonAncestor(userID, profileID, data, pathAnalysis);
    otherAncestors = otherMrca ? [otherMrca] : [];
  }

  let nextAncestors = commonAncestors;
  otherAncestors.forEach((otherAncestor) => {
    const otherEntry = asCommonAncestorEntry(otherAncestor, pathAnalysis.upSteps, pathAnalysis.downSteps);
    if (!otherEntry) return;
    const alreadyIncluded = nextAncestors.some(
      (ancestor) => String(ancestor?.ancestor?.mName || "") === String(otherEntry.ancestor.mName)
    );
    if (!alreadyIncluded) {
      nextAncestors = [...nextAncestors, otherEntry];
    }
  });

  return nextAncestors;
}

function attachDistanceHandlers(userID, profileID) {
  $(".distanceFromYou")
    .off("mouseenter.distRel mouseleave.distRel click.distRel")
    .on("mouseenter.distRel", function () {
      const offset = $(this).offset();
      const tooltip = $('<div id="distanceFromYouTooltip"></div>')
        .text($(this).data("tip") || "Click to refresh")
        .css({
        top: offset.top + $(this).outerHeight() + 5,
        left: offset.left,
        position: "absolute",
      });
      $("body").append(tooltip);
    })
    .on("mouseleave.distRel", function () {
      $("#distanceFromYouTooltip").remove();
    })
    .on("click.distRel", function (e) {
      e.preventDefault();
      $("#distanceFromYouTooltip").remove();
      $(".yourRelationshipText").fadeOut("slow").remove();
      showPlaceholderBadge("loading", userID, profileID);
      initDistanceAndRelationship(userID, profileID, true, false);
    });
}

// The profile person's first name. Private profiles' pages leave it out of #pageData, so then take
// the first word of the name in the heading ("Edna (Beacall) Peach").
function profileFirstName() {
  return profilePerson?.FirstName || String(profilePerson?.FullName || "").trim().split(/\s+/)[0] || "";
}

// Show the distance badge (e.g. "3°") in place of any other.
function showDistanceBadge(distance, userID, profileID, extraTitle = "") {
  $("#distanceFromYouTooltip").remove();
  $(".distanceFromYou").remove();
  const name = profileFirstName() || "This person";
  $("#person h1").append(
    $("<span class='distanceFromYou'></span>")
      .attr("title", `${name} is ${distance} degrees from you.${extraTitle ? ` ${extraTitle}` : ""}`)
      .text(`${distance}°`)
  );
  attachDistanceHandlers(userID, profileID);
}

// Whether the profile on the page is connected to the main tree. Connected profiles list their featured
// connections ("Ann is 12 degrees from George Washington"); unconnected ones don't. The same check as
// Connector Image. It reads the page, so it costs no request.
function isPageProfileConnected() {
  return $("section.connections").length > 0 || $("div.container p a:contains('degrees from')").length > 0;
}

// WikiTree can take a day to add the featured connections to a new profile, even one that is already in the
// member's CC7. Until then their absence doesn't mean that the profile is unconnected. The creation date
// ("Created 28 Nov 2009") has no time or time zone, so allow a little longer.
const NEW_PROFILE_MS = 3 * 24 * 60 * 60 * 1000;

function isNewProfile() {
  const [, created] = /Created\s+(\d{1,2}\s+[A-Za-z]+\s+\d{4})/.exec($("#Edits").text()) || [];
  return Date.now() - Date.parse(created) < NEW_PROFILE_MS;
}

// Whether the member is connected to the main tree, kept in localStorage for each member as
// { connected, checkedAt }. Seeing a distance to a connected profile, or the featured connections on
// their own profile, records it for free. Otherwise it costs one getProfile request: once for a
// connected member, and at most daily for an unconnected one, so that we notice when they connect.
const USER_CONNECTED_KEY = "wbeDistRelUserConnected";
const UNCONNECTED_RECHECK_MS = 24 * 60 * 60 * 1000;

function readUserConnected(userID) {
  try {
    return JSON.parse(localStorage.getItem(`${USER_CONNECTED_KEY}:${userID}`)) || undefined;
  } catch (error) {
    return undefined;
  }
}

function saveUserConnected(userID, connected) {
  if (isTestAsActive()) return;
  try {
    localStorage.setItem(`${USER_CONNECTED_KEY}:${userID}`, JSON.stringify({ connected, checkedAt: Date.now() }));
  } catch (error) {
    console.log("[WBE dist-rel] could not save whether the member is connected", error);
  }
}

// Record a sign that the member is connected (no need to write it again if we knew).
function noteUserConnected(userID) {
  if (readUserConnected(userID)?.connected !== true) saveUserConnected(userID, true);
}

// True or false, or undefined when we can't tell.
async function isUserConnected(userID) {
  const saved = readUserConnected(userID);
  if (saved?.connected === true) return true;
  if (saved?.connected === false && Date.now() - Number(saved.checkedAt) < UNCONNECTED_RECHECK_MS) return false;
  try {
    const [person] = await WikiTreeAPI.getProfile(WBE_DIST_REL_APP_ID, userID, "Connected");
    if (person?.Connected === undefined || person?.Connected === null) return saved?.connected;
    const connected = Number(person.Connected) === 1;
    saveUserConnected(userID, connected);
    return connected;
  } catch (error) {
    console.log("[WBE dist-rel] could not check whether the member is connected", error);
    return saved?.connected;
  }
}

// Offer a lookup ("?°") only if a connection is possible. A member connected to the main tree can't
// be connected to someone who isn't, and the other way round, so there's then no badge at all. Two
// unconnected profiles may be on the same separate branch, so they get one. So does a new profile with no
// featured connections yet, as we can't tell.
async function showPlaceholderBadgeIfConnectable(userID, profileID) {
  const profileConnected = isPageProfileConnected();
  if (!profileConnected && isNewProfile()) {
    showPlaceholderBadge("unknown", userID, profileID);
    return;
  }
  const userConnected = await isUserConnected(userID);
  if (userConnected !== undefined && userConnected !== profileConnected) {
    console.log("[WBE dist-rel] no connection possible; no badge", { userConnected, profileConnected });
    return;
  }
  showPlaceholderBadge("unknown", userID, profileID);
}

// The badge shown in place of a distance: "unknown" (not looked up yet; click to look up), "loading",
// "none" (no connection found) or "failed" (WikiTree didn't answer). The last two can be clicked to try
// again. A lookup that finds a distance replaces it with the usual badge.
function showPlaceholderBadge(state, userID, profileID) {
  const name = profileFirstName() || "this person";
  const badges = {
    unknown: ["?°", `Click to see how you're connected to ${name}`],
    loading: ["…", "Looking up…"],
    none: ["–", `No connection found between you and ${name}. Click to try again.`],
    failed: ["?°", "WikiTree didn't answer. Click to try again."],
  };
  const [text, tip] = badges[state];
  $("#distanceFromYouTooltip").remove();
  $(".distanceFromYou").remove();
  const badge = $("<span class='distanceFromYou distancePlaceholder' role='button'></span>")
    .addClass(`distance-${state}`)
    .text(text)
    .attr("aria-label", tip)
    .data("tip", tip);
  $("#person h1").append(badge);
  if (state === "loading") return;
  badge.attr("tabindex", "0");
  attachDistanceHandlers(userID, profileID);
  badge.off("click.distRel keydown.distRel").on("click.distRel keydown.distRel", function (e) {
    if (e.type === "keydown" && e.key !== "Enter" && e.key !== " ") return;
    e.preventDefault();
    showPlaceholderBadge("loading", userID, profileID);
    initDistanceAndRelationship(userID, profileID, false, false);
  });
}

// A lookup the member started by clicking found no distance: say so on the badge. A background
// refresh, which leaves the cached distance on show, changes nothing. A distance worked out from the family
// comes back: WikiTree can take a while to find connections to a new profile.
async function showLookupEnded(failed) {
  if (!$(".distanceFromYou.distance-loading").length) return;
  const userID = getEffectiveUserId();
  const profileID = profilePerson?.Name;
  if (workedOut) {
    const tip = `${failed ? "WikiTree didn't answer." : "WikiTree hasn't found a connection yet."} Click to try again.`;
    if (await showDistanceFromFamily(userID, profileID, workedOut.savedRecord, tip)) return;
  }
  showPlaceholderBadge(failed ? "failed" : "none", userID, profileID);
}

function doRelationshipText(userID, profileID, source = "api") {
  relationshipFlowStarted = true;
  // When source is "legacy", skip the getConnections API entirely and let the
  // legacy getRelationJSON fallback handle the full response.
  const connectionPromise =
    source === "legacy"
      ? Promise.resolve(null)
      : WikiTreeAPI.getConnections(
          WBE_DIST_REL_APP_ID,
          [userID, profileID],
          "Id,Name,Gender,FirstName,LastNameCurrent,LastNameAtBirth,BirthDate,DeathDate,BirthDateDecade,DeathDateDecade,DataStatus",
          { relation: 2 }
        );
  connectionPromise
    .then(async function (data) {
      console.log("[WBE dist-rel] getConnections (relation=2) response:", data);
      try {
        if (data && Array.isArray(data.path)) {
          console.log(
            "[WBE dist-rel] raw path types:",
            data.path.map((n) => ({ Id: n.Id, Name: n.Name, pathType: n.pathType }))
          );
        }
      } catch (e) {
        console.log("[WBE dist-rel] error logging raw path types:", e);
      }
      let relationshipText = "";
      let commonAncestors = [];
      let lookupFailed = false;

      if (data && Array.isArray(data.path) && data.path.length > 0) {
        // If path entries are present but the per-node pathType is missing for
        // simple two-node paths, attempt to infer parent/child direction from
        // the API (this avoids incorrectly treating the relation as 'self').
        if (Array.isArray(data.path) && data.path.length === 2 && !data.path[1].pathType) {
          try {
            const pivot = data.path[1]; // index 1 is the profile in getConnections(user, profile)
            // Ask the API for relatives of the profile to determine if the
            // first node (user) is a parent or child.
            const rels = await WikiTreeAPI.getRelatives(
              WBE_DIST_REL_APP_ID,
              [pivot.Name || pivot.Id || profileID],
              "Id,Name,Gender",
              { getParents: true, getChildren: true }
            );
            const person = rels?.[0]?.person || {};
            const parents = person?.Parents ? Object.values(person.Parents).map((p) => Number(p.Id)) : [];
            const children = person?.Children ? Object.values(person.Children).map((c) => Number(c.Id)) : [];
            const otherId = Number(data.path[0].Id);
            if (parents.includes(otherId)) {
              // Other is a parent of pivot -> pivot is child of other
              data.path[1].pathType = "child";
            } else if (children.includes(otherId)) {
              // Other is a child of pivot -> pivot is parent of other
              data.path[1].pathType = "parent";
            }
          } catch (err) {
            console.log("Could not infer missing pathType for two-node path", err);
          }
        }

        const pathAnalysis = analyzeAncestorPath(data.path);
        relationshipText = relationshipFromPathAnalysis(pathAnalysis, profilePerson.Gender);
        commonAncestors = commonAncestorsFromPath(data.path, pathAnalysis);
        commonAncestors = await augmentWithOtherParentCommonAncestor(
          userID,
          profileID,
          data,
          pathAnalysis,
          commonAncestors
        );
        commonAncestors = sortCommonAncestorsByCouple(commonAncestors);
        addRelationshipText(relationshipText, cleanCommonAncestors(commonAncestors));
      } else if (isApiNoRelationship(data)) {
        // The API searched and found no blood relationship. Its search goes through private
        // profiles too (it hides their names), so asking the main site again would only repeat the
        // answer, for most profiles a member visits.
        console.log("[WBE dist-rel] getConnections found no relationship; not asking the legacy endpoint");
      } else {
        console.log("[WBE dist-rel] No path from getConnections; invoking legacy fallback");
        try {
          const legacy = await getRelationJSON("DistanceAndRelationship_Relationship", userID, profileID);
          console.log("[WBE dist-rel] getRelationJSON fallback response:", legacy);
          if (legacy) {
            const parser = new DOMParser();
            const doc = parser.parseFromString(legacy.html || "", "text/html");

            const h2Element = doc.querySelector("h2");
            const noRelationship = h2Element && h2Element.textContent.trim() === "No Relationship Found";
            console.log("[WBE dist-rel] legacy html noRelationship:", noRelationship);

            if (!noRelationship) {
              const derivedRelationship = deriveRelationshipFromLegacyDoc(doc, {
                profilePerson,
                profileID,
                userWtIdRaw: getEffectiveUserId(),
                userColloquialNameRaw: await getEffectiveUserColloquialName(),
                legacyCommonAncestors: legacy.commonAncestors,
              });

              if (derivedRelationship) {
                let relationshipParts = derivedRelationship.split(" ");
                relationshipParts[0] = ordinalWordToNumberAndSuffix(relationshipParts[0]);
                relationshipText = fixOrdinalSuffix(relationshipParts.join(" "));
                console.log("[WBE dist-rel] derived relationshipText from legacy:", relationshipText);

                // If modern distance was not available (privacy/no path), estimate from relationship label.
                if (!Number.isFinite(window.distance) || window.distance <= 0) {
                  const estimatedDistance = estimateDistanceFromRelationship(relationshipText);
                  if (Number.isFinite(estimatedDistance) && estimatedDistance > 0) {
                    window.distance = estimatedDistance;
                    console.log("[WBE dist-rel] estimated distance from legacy relationship:", {
                      relationshipText,
                      estimatedDistance,
                    });

                    showDistanceBadge(window.distance, userID, profileID);

                    if (!isTestAsActive()) {
                      initDistanceDB((event) => {
                        const connectionFinderDB = event.target.result;
                        const obj = {
                          theKey: distRelDbKeyFor(profileID, userID),
                          userId: userID,
                          id: profileID,
                          distance: window.distance,
                          profileModified: getProfileModifiedDate(),
                          updatedAt: Date.now(),
                        };
                        addToDBAndClose(connectionFinderDB, CONNECTION_STORE_NAME, obj);
                      });
                    }
                  }
                }
              }
            }

            if (Array.isArray(legacy.commonAncestors) && legacy.commonAncestors.length > 0) {
              console.log("[WBE dist-rel] legacy commonAncestors raw:", legacy.commonAncestors);
              commonAncestors = legacy.commonAncestors.map((ca) => ({
                ...ca,
                path1Length: reducePathLength(Number(ca.path1Length) || 0),
                path2Length: reducePathLength(Number(ca.path2Length) || 0),
                ancestor: {
                  ...ca.ancestor,
                  mDerived: {
                    LongNameWithDates: normalizeDateRangeDashes(ca?.ancestor?.mDerived?.LongNameWithDates || ""),
                  },
                },
              }));
              commonAncestors = sortCommonAncestorsByCouple(commonAncestors);
              console.log("[WBE dist-rel] legacy commonAncestors normalized:", commonAncestors);
            }

            addRelationshipText(relationshipText, cleanCommonAncestors(commonAncestors));
          }
        } catch (err) {
          console.log("[WBE dist-rel] legacy fallback error:", err);
          lookupFailed = true;
        }
      }

      // The relationship finder only follows blood lines; if the user is the profile person's
      // spouse, say so even when no blood relationship was found (or the lookup failed).
      const spouseLabel = userSpouseLabel();
      if (spouseLabel && $(".yourRelationshipText").length === 0) {
        addRelationshipText(relationshipText, []);
      }

      // Cached records don't expire, so a failed lookup must not be saved as "no relationship".
      if (lookupFailed) {
        saveRetryTime(initRelationshipDB, RELATIONSHIP_STORE_NAME, userID, profileID, true);
      } else if (!isTestAsActive()) {
        initRelationshipDB((event) => {
          const relationshipFinderDB = event.target.result;
          const obj = {
            theKey: distRelDbKeyFor(profileID, userID),
            userId: userID,
            id: profileID,
            distance: window.distance,
            relationship: spouseLabel || relationshipText,
            bloodRelationship: spouseLabel ? relationshipText : "",
            commonAncestors: cleanCommonAncestors(commonAncestors),
            source,
            profileModified: getProfileModifiedDate(),
            updatedAt: Date.now(),
          };
          addToDBAndClose(relationshipFinderDB, RELATIONSHIP_STORE_NAME, obj);
        });
      }
    })
    .catch((error) => {
      console.log("Error while retrieving relationship from getConnections", error);
      saveRetryTime(initRelationshipDB, RELATIONSHIP_STORE_NAME, userID, profileID, true);
    });
}

// True only for the API's definite "no relationship". Any other empty answer, such as
// "Profile for user2 not viewable.", still goes to the legacy endpoint, which uses the member's
// main-site login and may see more.
function isApiNoRelationship(data) {
  return (
    String(data?.status || "")
      .trim()
      .toLowerCase() === "no connection found." && !(Array.isArray(data?.path) && data.path.length > 0)
  );
}

const reducePathLength = (len) => {
  if (len > 0) return len - 1;
  return len;
};

async function addDistance(data, source = "api", failed = false) {
  const profileID = profilePerson.Name;
  const userID = getEffectiveUserId();

  const pathLength = Number(data?.pathLength);
  if (Number.isFinite(pathLength) && pathLength > 0) {
    window.distance = pathLength - 1;
  } else if (Array.isArray(data?.path) && data.path.length > 0) {
    window.distance = data.path.length - 1;
  } else {
    window.distance = -1;
  }

  // Privacy-blocked or otherwise unavailable distance results should not clobber
  // existing cached values (or remove currently rendered UI).
  if (!(window.distance > 0)) {
    console.log("[WBE dist-rel] Distance unavailable; preserving existing cache/UI", {
      profileID,
      userID,
      status: data?.status,
      pathLength: data?.pathLength,
      pathSize: Array.isArray(data?.path) ? data.path.length : null,
      failed,
    });
    saveRetryTime(initDistanceDB, CONNECTION_STORE_NAME, userID, profileID, failed);
    // The relationship lookup may still estimate a distance from a legacy relationship; give it a moment.
    setTimeout(() => showLookupEnded(failed), 3000);
    return;
  }

  showDistanceBadge(window.distance, userID, profileID);

  if (isTestAsActive()) return;
  if (isPageProfileConnected()) noteUserConnected(userID);

  initDistanceDB((event) => {
    const connectionFinderDB = event.target.result;
    const obj = {
      theKey: distRelDbKeyFor(profileID, userID),
      userId: userID,
      id: profileID,
      distance: window.distance,
      source,
      profileModified: getProfileModifiedDate(),
      updatedAt: Date.now(),
    };
    addToDBAndClose(connectionFinderDB, CONNECTION_STORE_NAME, obj);
  });

  // Add the distance to the relationship record, keeping any relationship already saved there, and
  // when it was looked up (the distance and relationship requests can finish in either order).
  mergeIntoRecord(initRelationshipDB, RELATIONSHIP_STORE_NAME, userID, profileID, (existing) => ({
    source,
    updatedAt: Date.now(),
    ...existing,
    distance: window.distance,
  }));
}

async function getDistance(source = "api") {
  const id2 = profileID;
  const id1 = getEffectiveUserId();

  const hasUsablePath = (result) => {
    const pathLength = Number(result?.pathLength);
    return (Number.isFinite(pathLength) && pathLength > 0) || (Array.isArray(result?.path) && result.path.length > 0);
  };

  let data;
  let failed = false;
  if (source !== "legacy") {
    try {
      data = await WikiTreeAPI.getConnections(WBE_DIST_REL_APP_ID, [id1, id2], "Id,Name,Gender", { relation: 0 });
      console.log("[WBE dist-rel] getConnections (relation=0) response:", data);
    } catch (error) {
      console.log("[WBE dist-rel] getConnections (relation=0) error; trying legacy getConnectionJSON", error);
      failed = true;
    }
  }

  if (!hasUsablePath(data)) {
    try {
      const legacyData = await getConnectionJSON("DistanceAndRelationship_Distance", id1, id2);
      console.log("[WBE dist-rel] getConnectionJSON fallback response:", legacyData);
      if (hasUsablePath(legacyData)) {
        data = legacyData;
      } else if (legacyData?.cfdown || legacyData?.error) {
        failed = true; // the Connection Finder is down, which is not the same as "no path"
      }
    } catch (error) {
      console.log("[WBE dist-rel] getConnectionJSON fallback error:", error);
      failed = true;
    }
  }

  addDistance(data || {}, source, failed);
}

export function ordinal(i) {
  var j = i % 10,
    k = i % 100;
  if (j == 1 && k != 11) {
    return i + "st";
  }
  if (j == 2 && k != 12) {
    return i + "nd";
  }
  if (j == 3 && k != 13) {
    return i + "rd";
  }
  return i + "th";
}

export function ancestorType(generation, gender) {
  let relType;
  if (generation >= 0) {
    if (gender == "Female") {
      relType = "Mother";
    } else if (gender == "Male") {
      relType = "Father";
    } else {
      relType = "Parent";
    }
  }
  if (generation >= 1) {
    relType = "Grand" + relType.toLowerCase();
  }
  if (generation >= 2) {
    relType = "Great " + relType.toLowerCase();
  }
  if (generation >= 3) {
    relType = ordinal(generation - 1) + " " + relType;
  }
  return relType;
}

export function ordinalWordToNumberAndSuffix(word) {
  const ordinalsMap = {
    first: "1st",
    second: "2nd",
    third: "3rd",
    fourth: "4th",
    fifth: "5th",
    sixth: "6th",
    seventh: "7th",
    eighth: "8th",
    ninth: "9th",
    tenth: "10th",
    eleventh: "11th",
    twelfth: "12th",
    thirteenth: "13th",
    fourteenth: "14th",
    fifteenth: "15th",
    sixteenth: "16th",
    seventeenth: "17th",
    eighteenth: "18th",
    nineteenth: "19th",
    twentieth: "20th",
    "twenty-first": "21st",
    "twenty-second": "22nd",
    "twenty-third": "23rd",
    "twenty-fourth": "24th",
    "twenty-fifth": "25th",
    "twenty-sixth": "26th",
    "twenty-seventh": "27th",
    "twenty-eighth": "28th",
    "twenty-ninth": "29th",
    thirtieth: "30th",
    "thirty-first": "31st",
    "thirty-second": "32nd",
    "thirty-third": "33rd",
    "thirty-fourth": "34th",
    "thirty-fifth": "35th",
    "thirty-sixth": "36th",
    "thirty-seventh": "37th",
    "thirty-eighth": "38th",
    "thirty-ninth": "39th",
    fortieth: "40th",
    "forty-first": "41st",
    "forty-second": "42nd",
    "forty-third": "43rd",
    "forty-fourth": "44th",
    "forty-fifth": "45th",
    "forty-sixth": "46th",
    "forty-seventh": "47th",
    "forty-eighth": "48th",
    "forty-ninth": "49th",
    fiftieth: "50th",
    "fifty-first": "51st",
    "fifty-second": "52nd",
    "fifty-third": "53rd",
    "fifty-fourth": "54th",
    "fifty-fifth": "55th",
    "fifty-sixth": "56th",
    "fifty-seventh": "57th",
    "fifty-eighth": "58th",
    "fifty-ninth": "59th",
    sixtieth: "60th",
    "sixty-first": "61st",
    "sixty-second": "62nd",
    "sixty-third": "63rd",
  };

  return ordinalsMap[word] || word;
}

function initDistanceAndRelationship(userID, profileID, clicked = false, clearExisting = true) {
  relationshipFlowStarted = true;
  if (clearExisting) {
    $(".distanceFromYou").fadeOut().remove();
    $(".yourRelationshipText").fadeOut().remove();
  }
  if (clicked == true) {
    const source = PREFER_LEGACY_ON_MANUAL_REFRESH ? "legacy" : "api";
    getDistance(source);
    doRelationshipText(userID, profileID, source);
  } else {
    WikiTreeAPI.getProfile(WBE_DIST_REL_APP_ID, profileID, "Privacy,Connected")
      .then(([person]) => {
        console.log("[WBE dist-rel] getProfile response:", person);
        // If getProfile returned an empty object (often due to privacy),
        // proceed anyway so the relationship flow (which includes a legacy
        // fallback) can attempt to determine relationships.
        if (!person || Object.keys(person).length === 0) {
          console.log("[WBE dist-rel] getProfile empty — proceeding to relationship flow (legacy fallback enabled)");
          getDistance();
          doRelationshipText(userID, profileID);
          return;
        }

        // With no featured connections on the page, we only get here if there may be a connection all the same
        // (a new profile, the member's own unconnected branch, or a distance from CC7 Views), so Connected
        // doesn't settle it.
        if (person.Privacy > 29 && (person.Connected == 1 || !isPageProfileConnected())) {
          getDistance();
          doRelationshipText(userID, profileID);
        } else {
          saveRetryTime(initDistanceDB, CONNECTION_STORE_NAME, userID, profileID, false);
          showLookupEnded(false);
        }
      })
      .catch((error) => {
        console.log(error);
        saveRetryTime(initDistanceDB, CONNECTION_STORE_NAME, userID, profileID, true);
        showLookupEnded(true);
      });
  }
}

function addToDBAndClose(db, objStore, obj) {
  const putRequest = db.transaction(objStore, "readwrite").objectStore(objStore).put(obj);
  putRequest.onsuccess = () => {
    db.close();
  };
}

// Update part of a cached record in one transaction, so that it can't undo another write.
// getFields is given the existing record (if any) and returns the fields to set.
function mergeIntoRecord(initStoreDB, storeName, userID, profileID, getFields) {
  initStoreDB((event) => {
    const db = event.target.result;
    const theKey = distRelDbKeyFor(profileID, userID);
    const objectStore = db.transaction(storeName, "readwrite").objectStore(storeName);
    const getRequest = objectStore.get(theKey);
    getRequest.onsuccess = () => {
      const existing = getRequest.result;
      const putRequest = objectStore.put({
        ...existing,
        ...getFields(existing),
        theKey,
        userId: userID,
        id: profileID,
      });
      putRequest.onsuccess = () => db.close();
    };
  });
}
