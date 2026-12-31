import { registerFeature } from "../../core/options/options_registry";
import { isProfileEdit, isSpaceEdit } from "../../core/pageType";

registerFeature({
  name: "Visual Biography Editor",
  id: "visualEditor",
  description:
    "Adds a “Visual Editor” button to the edit page. It opens the biography much as it looks on the profile, so you " +
    "can write headings, lists, links, sources, stickers and tables without typing wikitext. It points out broken " +
    "links, empty sources and missing headings as you go, along with Bio Check's results if that feature is on, and " +
    "shows you every change before it goes in the edit box. On profiles, it can also run Auto Bio, and improve the " +
    "result with AI if Auto Bio has an AI key. The edit page's menus are there too, along with Clipboard, Notes and " +
    "Genie, for the features you have turned on.",
  category: "Editing",
  creators: [{ name: "Ian Beacall", wikitreeid: "Beacall-6" }],
  contributors: [],
  defaultValue: true,
  pages: [isProfileEdit, isSpaceEdit],
});
