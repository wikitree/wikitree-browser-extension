import { OptionType, registerFeature } from "../../core/options/options_registry";
import { isMainDomain } from "../../core/pageType.js";
import { isChristmasSeason } from "./christmas_tree_season";

// Here all year; on by default from 1 December to 7 January (Orthodox Christmas), and it switches itself off once
// that's over (see christmas_tree_season.js)
registerFeature({
  name: "Christmas Tree",
  id: "christmasTree",
  description:
    "Your CC7, watchlist or ancestors drawn as a Christmas tree: lit where profiles are in good shape, dark where they need " +
    "help (no dates, no death date, unsourced, no parents, or not connected). Each day in December an Advent door " +
    "gives you one profile and one small job; do the job and a light comes on. Choose Christmas Tree in the Find " +
    "menu. It's on by default from 1 December and switches itself off after Orthodox Christmas (7 January); switch it " +
    "back on if you want to keep going.",
  category: "Navigation/Find_Menu",
  creators: [{ name: "Ian Beacall", wikitreeid: "Beacall-6" }],
  contributors: [],
  defaultValue: isChristmasSeason(), // matches christmas_tree_bootstrap.js
  pages: [isMainDomain],
  // The popup's bottom-right buttons change these too (christmas_tree_settings.js)
  options: [
    {
      id: "sound",
      label: "Sound: bells, sleigh bells and a jingle when the star lights",
      type: OptionType.CHECKBOX,
      defaultValue: true,
    },
    {
      id: "motion",
      label:
        "Animation: doors that swing open, lights that fly to the tree, and now and then a snow flurry or Santa " +
        "passing (always off if your computer is set to reduce motion)",
      type: OptionType.CHECKBOX,
      defaultValue: true,
    },
  ],
});
