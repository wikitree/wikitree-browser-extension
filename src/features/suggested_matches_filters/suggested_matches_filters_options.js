/*
Created By: Ian Beacall (Beacall-6)
*/

import { registerFeature, OptionType } from "../../core/options/options_registry";
import { isProfileAddRelative, isAddUnrelatedPerson } from "../../core/pageType";

registerFeature({
  name: "Suggested Matches Filters",
  id: "suggestedMatchesFilters",
  description:
    "Lets you filter out suggested matches for new profiles by location, name, and/or date. " +
    "The Highlight and Sort option finds exact name, date, and location matches, highlights them and brings " +
    "suggestions with the most matches to the top of the list. A Details switch shows each suggestion's family, " +
    "sources, stickers and categories. Suggestions with a different surname, and (unless you mark the birth date or place " +
    "as uncertain) those born in another country or many years apart, or with no birthplace, are collapsed to one line " +
    "each at the end of the list.",
  category: "Editing/Add_Person",
  creators: [{ name: "Ian Beacall", wikitreeid: "Beacall-6" }],
  contributors: [],
  defaultValue: true,
  options: [
    {
      id: "highlightMatches",
      type: OptionType.CHECKBOX,
      label: "Highlight and Sort",
      defaultValue: true,
    },
    {
      id: "collapseUnlikely",
      type: OptionType.CHECKBOX,
      label: "Collapse unlikely matches to one line each",
      defaultValue: true,
    },
    {
      id: "detailsSiblings",
      type: OptionType.CHECKBOX,
      label: "Include siblings in Details (collapsed)",
      defaultValue: true,
    },
    {
      id: "defaultFilterText",
      type: OptionType.TEXT,
      label: "Filter Text",
      defaultValue: "",
    },
  ],
  pages: [isProfileAddRelative, isAddUnrelatedPerson],
});
