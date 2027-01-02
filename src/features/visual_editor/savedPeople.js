/*
 * People that other features have saved in this browser: CC7 Changes, Genie's copy of the watchlist, and Distance and
 * Relationship, which only has IDs. Everything is read once while the page is open, and nothing is changed or created.
 */
import { profileIdOf } from "./checks";

const ownKey = (name) =>
  String(name || "")
    .replace(/_/g, " ")
    .toLowerCase();

async function open(name) {
  if (typeof indexedDB === "undefined") return null;
  if (typeof indexedDB.databases === "function") {
    const all = await indexedDB.databases().catch(() => null);
    if (all && !all.some((database) => database.name === name)) return null;
  }
  return new Promise((resolve) => {
    const request = indexedDB.open(name);
    // It isn't there. Opening it would create it empty, which would stop its own feature from setting it up.
    request.onupgradeneeded = () => request.transaction.abort();
    request.onerror = (event) => {
      event.preventDefault();
      resolve(null);
    };
    request.onblocked = () => resolve(null);
    request.onsuccess = () => resolve(request.result);
  });
}

async function readAll(name, store) {
  const database = await open(name).catch(() => null);
  if (!database) return [];
  try {
    if (!database.objectStoreNames.contains(store)) return [];
    return await new Promise((resolve) => {
      const request = database.transaction(store, "readonly").objectStore(store).getAll();
      request.onsuccess = () => resolve(request.result || []);
      request.onerror = () => resolve([]);
    });
  } catch {
    return [];
  } finally {
    database.close();
  }
}

let reading = null;

/** {people: [{person, label, from: "saved"}], ids}: ids are profiles seen before that nothing else is known about. */
export function readSavedPeople(userId = "") {
  reading ||= Promise.all([
    readAll("CC7Database", "cc7Profiles"),
    readAll("WBE_genie_watchlist", "lists"),
    readAll("RelationshipFinderWTE", "relationship2"),
    readAll("ConnectionFinderWTE", "distance2"),
  ]).then(([cc7, lists, relationships, distances]) => {
    const mine = (records) => records.filter((record) => !userId || ownKey(record.userId) === ownKey(userId));
    const relationOf = new Map();
    for (const { id, relationship } of mine(relationships)) {
      if (relationship && typeof relationship === "string" && relationship.length < 60)
        relationOf.set(ownKey(id), relationship);
    }
    const people = new Map();
    const add = (person, label) => {
      const id = profileIdOf(String(person?.Name || ""));
      if (!id || people.has(id)) return;
      const relationship = relationOf.get(ownKey(id));
      people.set(id, {
        person: { ...person, Name: id },
        label: relationship ? `Your ${relationship}` : label,
        from: "saved",
      });
    };
    cc7.forEach((person) => add(person, "In your CC7"));
    lists.forEach((list) =>
      (Array.isArray(list.entries) ? list.entries : []).forEach((person) => add(person, "On your watchlist"))
    );
    const seen = [...mine(relationships), ...mine(distances)].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    const ids = [...new Set(seen.map(({ id }) => profileIdOf(String(id || ""))))].filter((id) => id && !people.has(id));
    return { people: [...people.values()], ids };
  });
  return reading;
}

/** For tests. */
export const forgetSavedPeople = () => (reading = null);
