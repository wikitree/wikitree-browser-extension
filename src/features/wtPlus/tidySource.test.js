import { tidySource } from "./tidySource";
import rules from "./include_sources.json";

const tidy = (text) => tidySource(text, rules);

describe("tidySource", () => {
  test.each([
    ["https://www.findagrave.com/memorial/1234/", "{{FindAGrave|1234}} "],
    ["https://www.wikidata.org/wiki/Q75532495", "{{Wikidata|Q75532495}}"],
    ["https://it.wikipedia.org/wiki/Bonifacio_del_Vasto", "[[Wikipedia:it:Bonifacio_del_Vasto]]"],
    ["https://www.ancestry.com/sharing/21675347?h=9854d0&utm_campaign=x", "{{Ancestry Sharing|21675347|9854d0}}"],
    ["https://www.ancestry.co.uk/family-tree/person/tree/79/person/32/facts", "{{Ancestry Tree|79|32}}"],
    ["https://www.familysearch.org/ark:/61903/1:1:MFKY-YJQ", "{{FamilySearch Record|MFKY-YJQ}}"],
    ["https://www.familysearch.org/ark:/61903/3:1:33SQ-GYPR-SK1F?i=1012&cc=1491143", "{{FamilySearch Image|33SQ-GYPR-SK1F}}"],
    ["https://www.prdh-igd.com/Membership/en/PRDH/Famille/620", "{{PRDH|Famille|620|lang=en}}"],
  ])("%s", (address, expected) => {
    expect(tidy(address)).toMatchObject({ text: expected, isChanged: true });
  });

  test("an address no rule changes stays as it is", () => {
    expect(tidy("https://example.com/a")).toMatchObject({ text: "https://example.com/a", isChanged: false });
  });

  test("other text has no rule, even with a % in it", () => {
    expect(tidy("50% of the 1881 census")).toBeNull();
    expect(tidySource("anything", undefined)).toBeNull();
  });
});
