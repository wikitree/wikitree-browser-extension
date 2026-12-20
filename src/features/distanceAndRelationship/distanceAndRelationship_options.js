import { registerFeature, OptionType } from "../../core/options/options_registry";
import { isProfilePage, isProfileEdit } from "../../core/pageType";

registerFeature({
  name: "Distance and Relationship",
  id: "distanceAndRelationship",
  description:
    "Adds the distance (degrees) between you and the profile person and any relationship between you. " +
    "For a profile you haven't looked up yet, click the ?° to see how you're connected. " +
    "Click the degree number or relationship text to update.",
  category: "Profile",
  creators: [{ name: "Ian Beacall", wikitreeid: "Beacall-6" }],
  contributors: [{ name: "Riël Smit", wikitreeid: "Smit-641" }],
  defaultValue: true,
  pages: [isProfilePage, isProfileEdit],
  options: [
    {
      id: "showRelationship",
      type: OptionType.CHECKBOX,
      label: 'Show the relationship box (e.g. "Your 2nd cousin") with your common ancestors.',
      defaultValue: true,
    },
    {
      id: "relationshipBoxPosition",
      type: OptionType.RADIO,
      label: "Position of the relationship box",
      values: [
        {
          text: "Above the birth and death details",
          value: "above",
        },
        {
          text: "Below the birth and death details",
          value: "below",
        },
      ],
      defaultValue: "below",
    },
    {
      id: "alignImageAndCopyButtonsToTop",
      type: OptionType.CHECKBOX,
      label: "Align profile image and copy buttons with the name.",
      defaultValue: true,
    },
  ],
});
