// Christmas Tree's sound and motion switches: the two checkboxes in WBE options (christmasTree_options), which the
// small buttons in the popup's bottom right change too. Motion is also off whenever the computer asks for reduced
// motion. Until the saved settings are read, both count as on.
import { getFeatureOptions } from "../../core/options/options_storage";

const FEATURE = "christmasTree";
const STORAGE_KEY = `${FEATURE}_options`;
const state = { sound: true, motion: true };
const listeners = new Set();

const storage = () => (typeof chrome !== "undefined" && chrome.storage?.sync) || null;

/** True when the computer asks for less motion (a system setting). */
export function prefersReducedMotion() {
  try {
    return typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
  } catch (error) {
    return false;
  }
}

export const soundOn = () => state.sound;

/** Animations play: motion is on and the computer doesn't ask for less. */
export const motionOn = () => state.motion && !prefersReducedMotion();

/** The switches as saved (motion as chosen, whatever the computer says). */
export const settings = () => ({ ...state });

function apply(values) {
  let changed = false;
  for (const key of ["sound", "motion"]) {
    if (typeof values?.[key] === "boolean" && values[key] !== state[key]) {
      state[key] = values[key];
      changed = true;
    }
  }
  if (changed) listeners.forEach((listener) => listener(settings()));
}

/** Read the saved switches. */
export async function loadSettings() {
  try {
    apply(await getFeatureOptions(FEATURE));
  } catch (error) {
    // Keep the defaults
  }
  return settings();
}

/** Change one switch ("sound" or "motion") and save it with the feature's other options. */
export function setSetting(key, value) {
  apply({ [key]: value });
  const sync = storage();
  if (!sync) return;
  sync.get(STORAGE_KEY, (items) => {
    sync.set({ [STORAGE_KEY]: { ...(items?.[STORAGE_KEY] || {}), [key]: value } });
  });
}

/** Call `listener(settings)` whenever a switch changes, here or in WBE options. Returns a function to stop. */
export function onSettingsChange(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

let watching = false;
/** Follow changes made in WBE options while a page is open. */
export function watchSettings() {
  if (watching || !storage() || !chrome.storage.onChanged) return;
  watching = true;
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "sync" && changes[STORAGE_KEY]) apply(changes[STORAGE_KEY].newValue);
  });
}
