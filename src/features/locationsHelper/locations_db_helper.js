import { normalise } from "./locations_common.js";
import { countryCodeMap } from "./country_codes.js";

export { countryCodeMap };

export const CLEAR = {
  NONE: 0,
  ALL: 1,
  COUNTRY: 2,
};

const DB_NAME = "WTLocationSuggestionsDB";
const DB_VERSION = 4; // Increment version for schema change
const DATASETS_STORE = "datasets";
const LOCATIONS_STORE = "locations";

let dbPromise = null;

export function openDB() {
  if (dbPromise) {
    return dbPromise;
  }

  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = (event) => {
      const db = event.target.result;

      // ---- datasets store
      let datasets;
      if (!db.objectStoreNames.contains(DATASETS_STORE)) {
        datasets = db.createObjectStore(DATASETS_STORE, {
          keyPath: "country",
        });
      } else {
        datasets = event.target.transaction.objectStore(DATASETS_STORE);
      }

      // ---- locations store
      let locations;
      if (!db.objectStoreNames.contains(LOCATIONS_STORE)) {
        locations = db.createObjectStore(LOCATIONS_STORE, {
          keyPath: "id",
          autoIncrement: true,
        });
      } else {
        locations = event.target.transaction.objectStore(LOCATIONS_STORE);
      }

      // ---- indexes (additive only)
      if (!locations.indexNames.contains("byCountry")) {
        locations.createIndex("byCountry", "c");
      }
      if (!locations.indexNames.contains("byPath")) {
        locations.createIndex("byPath", "np");
      }
      if (!locations.indexNames.contains("byOrigin")) {
        locations.createIndex("byOrigin", "no");
      }
      if (!locations.indexNames.contains("byAlias")) {
        locations.createIndex("byAlias", "na", { multiEntry: true });
      }
      // The dataset (manifest key, e.g. "PL") a record was loaded from. Because of jurisdiction changes a
      // dataset can contain records of other countries (e.g. German names for places now in Poland), so
      // a record's own country (c) does not tell us which dataset to remove it with.
      if (!locations.indexNames.contains("byDataset")) {
        locations.createIndex("byDataset", "ds");
      }
    };

    request.onsuccess = (event) => {
      const db = event.target.result;

      // If the database connection closes unexpectedly, clear the promise so next call reopens it.
      db.onclose = () => {
        dbPromise = null;
      };

      // Handle version upgrades initiated by other tabs
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };

      resolve(db);
    };

    request.onerror = (event) => {
      dbPromise = null;
      reject("IndexedDB error: " + event.target.error);
    };
  });

  return dbPromise;
}

/*
  Expected return shape:
  {
    GB: {country: 'GB', version: '2026.01.02.1', recordCount: 121004, loadedAt: '2026-01-08T18:30:22.724Z'}
    ZA: {country: 'ZA', version: '2026.01.02.2', recordCount: 11353, loadedAt: '2026-01-08T18:30:23.628Z'}
  }
*/
export async function readLocalDatasets() {
  const db = await openDB();
  const tx = db.transaction([DATASETS_STORE], "readonly");
  const store = tx.objectStore(DATASETS_STORE);

  return new Promise((resolve, reject) => {
    const result = {};
    store.openCursor().onsuccess = (e) => {
      const cursor = e.target.result;
      if (!cursor) {
        resolve(result);
        return;
      }
      result[cursor.value.country] = cursor.value;
      cursor.continue();
    };
    tx.onerror = () => reject("Failed reading datasets store");
  });
}

export async function upsertDatasetMetadata(record) {
  const db = await openDB();

  return new Promise((resolve, reject) => {
    const tx = db.transaction([DATASETS_STORE], "readwrite");
    const store = tx.objectStore(DATASETS_STORE);

    store.put(record);

    tx.oncomplete = resolve;
    tx.onerror = () => reject(`Failed updating metadata for ${record.c}`);
  });
}

export async function deleteDatasetMetadata(country) {
  const db = await openDB();

  return new Promise((resolve, reject) => {
    const tx = db.transaction([DATASETS_STORE], "readwrite");
    tx.objectStore(DATASETS_STORE).delete(country);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(`Failed removing metadata for ${country}`);
  });
}

export async function clearAllPlaces() {
  const db = await openDB();

  return new Promise((resolve, reject) => {
    const tx = db.transaction([LOCATIONS_STORE, DATASETS_STORE], "readwrite");

    tx.objectStore(LOCATIONS_STORE).clear();
    tx.objectStore(DATASETS_STORE).clear();

    tx.oncomplete = () => resolve();

    tx.onerror = (event) => {
      reject("Failed to clear places: " + event.target.error);
    };
  });
}

/**
 * Remove all records that were loaded from the given dataset. Records loaded before datasets were recorded
 * (DB_VERSION < 4) have no ds; they came from single-country datasets, so for those we go by their country.
 */
export async function clearCountry(dataset) {
  await deleteFromIndex("byDataset", dataset);
  await deleteFromIndex("byCountry", dataset, (value) => value.ds === undefined);
}

/**
 * Remove a single dataset from the local store: its records and its metadata, leaving all other datasets in place.
 * The metadata goes first, so that if removing the records fails the dataset shows as not loaded (as a failed load does).
 */
export async function removeDataset(dataset) {
  await deleteDatasetMetadata(dataset);
  await clearCountry(dataset);
}

// Delete the records with the given key in the given index (and, if a filter is given, for which filter(value) is true).
// Each index gets its own transaction, as Safari has trouble with several cursors in one transaction.
async function deleteFromIndex(indexName, key, filter = null) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction([LOCATIONS_STORE], "readwrite");
    const index = tx.objectStore(LOCATIONS_STORE).index(indexName);

    index.openCursor(IDBKeyRange.only(key)).onsuccess = (e) => {
      const cursor = e.target.result;
      if (cursor) {
        if (!filter || filter(cursor.value)) cursor.delete();
        cursor.continue();
      }
    };

    tx.oncomplete = resolve;
    tx.onerror = () => reject(`Failed clearing ${key}`);
  });
}

export async function insertChunk(data, dataset) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction([LOCATIONS_STORE], "readwrite");
    const locations = transaction.objectStore(LOCATIONS_STORE);

    data.forEach((item) => {
      const np = normalise(item.p);
      const no = normalise(item.o || "");
      const na = (item.a || []).map(normalise);
      const { a = [], ...withoutA } = item;
      locations.add({
        ...withoutA,
        ds: dataset,
        np,
        no,
        na,
      });
    });

    transaction.oncomplete = () => {
      // console.log("IndexedDB populated with " + data.length + " items.");
      resolve(data.length);
    };

    transaction.onerror = (event) => {
      reject("Error populating DB: " + event.target.error);
    };
  });
}

export async function isDBEmpty() {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction([LOCATIONS_STORE], "readonly");
    const store = transaction.objectStore(LOCATIONS_STORE);
    const request = store.count();

    request.onsuccess = () => {
      resolve(request.result === 0);
    };
    request.onerror = (e) => reject(e);
  });
}

let countries = null;
export async function getAvailableCountriesFromDb() {
  const datasets = await readLocalDatasets();
  const result = [];

  for (const [code, data] of Object.entries(datasets)) {
    result.push({
      Code: code,
      Country: countryCodeMap[code] || code,
    });
  }

  // Sort by country name for display
  result.sort((a, b) => a.Country.localeCompare(b.Country));

  countries = result;
  return result;
}

export async function getAvailableCountries(force = false) {
  if (!force && countries && countries.length) {
    return countries;
  }
  return await getAvailableCountriesFromDb();
}

// The language code of a record that gives a place's own (untranslated) name.
const NEUTRAL_LANGUAGE = "00";

// WikiTree's language select uses a few legacy ISO 639-1 codes; map them to the codes used in the datasets.
const WIKITREE_LANGUAGE_ALIASES = {
  iw: "he", // Hebrew
  in: "id", // Indonesian
};

// Normalise a WikiTree language code (e.g. "mk", "iw") to the base code used in the datasets (e.g. "mk", "he").
export function toDatasetLanguage(language) {
  const code = (language || "").trim().toLowerCase();
  return WIKITREE_LANGUAGE_ALIASES[code] || code;
}

// True if a record's language (e.g. "mk", "mk-latn", "mk-cyrl", "sr-cyrl") belongs to the requested base language
// (e.g. "mk"). WikiTree only offers base languages, while the datasets can hold script variants (BCP 47 style
// "<lang>-<script>"), so every script variant of the chosen language counts as a match.
export function languageMatches(recordLanguage, language) {
  if (!recordLanguage || !language) return false;
  const l = recordLanguage.toLowerCase();
  return l === language || l.startsWith(language + "-");
}

// Drop the language-neutral records of places (and periods) for which there is also a record in the given language.
function preferLanguage(items, language) {
  const placeKey = (item) => [item.o, item.c, item.s, item.e].join("\u0000");
  const translated = new Set(items.filter((item) => languageMatches(item.l, language)).map(placeKey));
  return items.filter((item) => item.l !== NEUTRAL_LANGUAGE || !translated.has(placeKey(item)));
}

function prefixRange(prefix) {
  return IDBKeyRange.bound(prefix, prefix + "\uffff");
}

// returns an array of items:
//  {
//    p: path,
//    o: origin,
//    c: country,
//    s: startDate,
//    e: endDate,
//    l: lang,
//    np: normalised p (lowercase and diacriticals removed),
//    no: normalised o
//    na: aliases (normalised array),
//    dt: 1/0 (is/is not valid for requested date)
//  }
//
// If language (WikiTree's ISO 639-1 code, e.g. "fr") is given, only records in that language (including its script
// variants, e.g. "mk-latn" and "mk-cyrl" for "mk") are returned, plus the
// language-neutral records (l: "00", the place's own name) of places/periods that have no record in that language.
export async function searchLocations({ startsWith, date, countries, allDates, language }) {
  const db = await openDB();
  try {
    language = toDatasetLanguage(language);
    const lower = normalise(startsWith);
    const range = prefixRange(lower);

    // We'll collect results from all indexes here
    const allResults = [];
    // We use a Set to track primary keys (ids) we've already added to avoid duplicates
    const seenIds = new Set();

    // Helper to run a cursor on a specific index in its OWN transaction
    // Returns a promise that resolves with an array of matching items
    function runIndex(indexName) {
      return new Promise((resolve, reject) => {
        const results = [];
        // Create a NEW transaction for each index search to avoid "Unable to open cursor" in Safari
        // when multiple cursors share a transaction or when transactions are reused improperly.
        const tx = db.transaction([LOCATIONS_STORE], "readonly");
        const store = tx.objectStore(LOCATIONS_STORE);
        const index = store.index(indexName);

        const req = index.openCursor(range);

        req.onsuccess = (event) => {
          const cursor = event.target.result;
          if (!cursor) {
            resolve(results);
            return;
          }

          const item = cursor.value;
          const key = cursor.primaryKey;

          let match = true;

          if (countries && countries.length > 0 && !countries.includes(item.c)) {
            match = false;
          }

          if (!allDates && match && date && (date < item.s || date > item.e)) {
            match = false;
          }

          if (match && language && item.l && item.l !== NEUTRAL_LANGUAGE && !languageMatches(item.l, language)) {
            match = false;
          }

          if (match) {
            item.dt = date ? (date >= item.s && date <= item.e ? 1 : 0) : 1;
            results.push({ item, key });
          }

          cursor.continue();
        };

        req.onerror = (event) => reject("Search error: " + event.target.error);
      });
    }

    // Run all index searches in parallel, but heavily isolated by separate transactions
    const [pathResults, originResults, aliasResults] = await Promise.all([
      runIndex("byPath"),
      runIndex("byOrigin"),
      runIndex("byAlias"),
    ]);

    // Merge results. The same place can be in more than one loaded dataset (overlapping datasets because of
    // jurisdiction changes), so we also drop records that are identical apart from their id and dataset.
    const seenRecords = new Set();
    for (const source of [pathResults, originResults, aliasResults]) {
      for (const { item, key } of source) {
        if (seenIds.has(key)) continue;
        seenIds.add(key);
        const recordKey = [item.p, item.o, item.s, item.e, item.l, item.c].join("\u0000");
        if (seenRecords.has(recordKey)) continue;
        seenRecords.add(recordKey);
        allResults.push(item);
      }
    }

    return language ? preferLanguage(allResults, language) : allResults;
  } catch (error) {
    // If we hit an error (e.g. transaction closed), allow the next call to try reopening
    // Check if the error is related to a closed database or transaction
    // dbPromise could be reset here if needed, but the onclose handler should handle it.
    throw error;
  }
}

