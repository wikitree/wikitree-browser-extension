// Loads Christmas Tree (chunk "christmas-tree") where it's enabled. It's on by default from 1 December to 7 January
// (an unsaved switch counts as on then, off otherwise). Once 7 January is over it switches itself off, once (see
// christmas_tree_season.js), by forgetting the saved switch so the default turns it on again next December; a member
// who switched it off themselves keeps it off. While it's off out of season the first page load clears what it saved.
import { loadFeatureWhereEnabled } from "../../core/options/lazy_feature";
import { CHRISTMAS_MARK, christmasSwitch, isChristmasSeason } from "./christmas_tree_season";
import { clearChristmasTreeIfSaved } from "./christmas_tree_store";

chrome.storage.sync.get(["christmasTree", CHRISTMAS_MARK], (items) => {
  const { on, markIt, switchOff } = christmasSwitch({
    enabled: items?.christmasTree ?? isChristmasSeason(), // on by default, in season
    marked: Boolean(items?.[CHRISTMAS_MARK]),
  });
  if (markIt) chrome.storage.sync.set({ [CHRISTMAS_MARK]: true });
  if (switchOff) {
    // Someone who switched it off in the season keeps their "off"; anyone else goes back to the default
    const forget = items?.christmasTree === false ? [CHRISTMAS_MARK] : ["christmasTree", CHRISTMAS_MARK];
    chrome.storage.sync.remove(forget);
  }
  if (on) {
    loadFeatureWhereEnabled("christmasTree", () =>
      import(
        /* webpackChunkName: "christmas-tree" */
        "./christmas_tree"
      )
    );
  } else if (!isChristmasSeason()) {
    clearChristmasTreeIfSaved();
  }
});
