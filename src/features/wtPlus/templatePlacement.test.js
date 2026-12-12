import { SLOT, templateSlot, slotLookup, placeTemplate, findBiographyHeading } from "./templatePlacement";

// A few entries as they are in templatesExp.json (spelling and all).
const templates = [
  { name: "Unsourced", type: "Profile Box", group: "Research note box" },
  { name: "Conflated", type: "Profile Box", group: "Research Note Box" },
  { name: "Research pending", type: "Profile Box", group: "DBE_844" },
  { name: "Closed Account", type: "Profile box", group: "Members" },
  { name: "Adopted Child", type: "Navigation Profile Box", group: "General" },
  { name: "Easily Confused", type: "Navigation Box", group: "" },
  { name: "Succession box", type: "Navigation Profile Box", group: "Succession" },
  { name: "Succession", type: "Navigation Box", group: "Succession" },
  { name: "Notables Project", type: "Project Box", group: "Projects" },
  { name: "US Black Heritage Project", type: "Project Box", group: "Project" },
  { name: "Died Young", type: "Sticker", group: "General" },
  { name: "Ireland Native", type: "Sticker", group: "National" },
  { name: "Notability", type: "Formatting Template", group: "System" },
  { name: "FindAGrave", type: "External Link", group: "Links" },
  { name: "Category Info Box", type: "CategoryInfoBox", group: "Categories" },
];
const slotOf = slotLookup(templates);
const place = (text, name) => placeTemplate(text, `{{${name}}}`, slotOf(name), slotOf);

describe("templateSlot", () => {
  test.each([
    ["Unsourced", SLOT.researchNote],
    ["Conflated", SLOT.researchNote],
    ["Research pending", SLOT.researchNote],
    ["Closed Account", SLOT.researchNote],
    ["Adopted Child", SLOT.researchNote],
    ["Easily Confused", SLOT.easilyConfused],
    ["Succession box", SLOT.succession],
    ["Succession", SLOT.succession],
    ["Notables Project", SLOT.project],
    ["US Black Heritage Project", SLOT.project],
    ["Died Young", SLOT.sticker],
    ["Notability", SLOT.notability],
    ["FindAGrave", null],
    ["Category Info Box", null],
  ])("%s", (name, slot) => {
    expect(templateSlot(templates.find((t) => t.name === name))).toBe(slot);
  });

  test("names match whatever their case and underscores", () => {
    expect(slotOf("died_young")).toBe(SLOT.sticker);
    expect(slotOf(" Notables  Project ")).toBe(SLOT.project);
    expect(slotOf("Nonesuch")).toBe(null);
  });
});

describe("findBiographyHeading", () => {
  test.each(["== Biography ==", "==Biography==", "== Biographie ==", "== Biografía ==", "=== Biografie ===", "== Životopis =="])(
    "finds %s",
    (heading) => {
      const text = `[[Category: X]]\n${heading}\nText.`;
      expect(findBiographyHeading(text)).toEqual({ start: 16, end: 16 + heading.length + 1 });
    }
  );

  test("not other headings", () => {
    expect(findBiographyHeading("== Sources ==\n<references />")).toBe(null);
  });
});

describe("placeTemplate", () => {
  const bio = [
    "[[Category: Smith Family]]",
    "[[Category: Ireland]]",
    "{{Unsourced}}",
    "{{Notables Project}}",
    "== Biography ==",
    "{{Notability}}",
    "{{Died Young}}",
    "John Smith was born in 1800.",
    "",
    "== Sources ==",
    "<references />",
  ].join("\n");

  test("a research note box goes after the ones there, before the project boxes", () => {
    const result = place(bio, "Conflated");
    expect(result.text).toBe(bio.replace("{{Unsourced}}\n", "{{Unsourced}}\n{{Conflated}}\n"));
    expect(result.text.slice(result.start, result.end)).toBe("{{Conflated}}");
  });

  test("a project box goes after the project boxes there", () => {
    const result = place(bio, "US Black Heritage Project");
    expect(result.text).toBe(bio.replace("{{Notables Project}}\n", "{{Notables Project}}\n{{US Black Heritage Project}}\n"));
  });

  test("Easily Confused goes straight after the categories", () => {
    expect(place(bio, "Easily Confused").text).toBe(
      bio.replace("[[Category: Ireland]]\n", "[[Category: Ireland]]\n{{Easily Confused}}\n")
    );
  });

  test("a succession box goes last before the heading", () => {
    expect(place(bio, "Succession box").text).toBe(bio.replace("== Biography ==", "{{Succession box}}\n== Biography =="));
  });

  test("a sticker goes after the stickers there", () => {
    expect(place(bio, "Ireland Native").text).toBe(bio.replace("{{Died Young}}\n", "{{Died Young}}\n{{Ireland Native}}\n"));
  });

  test("Notability goes before the stickers", () => {
    const text = "== Biography ==\n{{Died Young}}\nText.";
    expect(place(text, "Notability").text).toBe("== Biography ==\n{{Notability}}\n{{Died Young}}\nText.");
  });

  test("a sticker goes straight after the heading when there are none", () => {
    const text = "[[Category: X]]\n== Biography ==\nText.";
    const result = place(text, "Died Young");
    expect(result.text).toBe("[[Category: X]]\n== Biography ==\n{{Died Young}}\nText.");
    expect(result.text.slice(result.start, result.end)).toBe("{{Died Young}}");
  });

  test("a box with no categories or boxes goes at the top", () => {
    expect(place("== Biography ==\nText.", "Unsourced").text).toBe("{{Unsourced}}\n== Biography ==\nText.");
  });

  test("a research note box goes before a project box when there are no others", () => {
    const text = "[[Category: X]]\n\n{{Notables Project}}\n== Biography ==\nText.";
    expect(place(text, "Unsourced").text).toBe("[[Category: X]]\n{{Unsourced}}\n\n{{Notables Project}}\n== Biography ==\nText.");
  });

  test("works with the heading in another language", () => {
    const text = "{{Unsourced}}\n== Biographie ==\n{{Died Young}}\nTexte.";
    expect(place(text, "Ireland Native").text).toBe("{{Unsourced}}\n== Biographie ==\n{{Died Young}}\n{{Ireland Native}}\nTexte.");
    expect(place(text, "Notables Project").text).toBe("{{Unsourced}}\n{{Notables Project}}\n== Biographie ==\n{{Died Young}}\nTexte.");
  });

  test("templates with parameters and on several lines", () => {
    const text = "{{Estimated Date\n|Birth\n|note=[[Space:X|x]] {{Inner}}\n}}\n== Biography ==\nText.";
    const local = slotLookup([...templates, { name: "Estimated Date", type: "Profile Box", group: "Research note box" }]);
    const result = placeTemplate(text, "{{Unsourced}}", SLOT.researchNote, local);
    expect(result.text).toBe(text.replace("}}\n== Biography", "}}\n{{Unsourced}}\n== Biography"));
  });

  test("unknown templates and comments at the top don't stop the scan", () => {
    const text = "<!-- note -->\n{{Some Template}}\n{{Unsourced}}\n== Biography ==\nText.";
    expect(place(text, "Conflated").text).toBe(text.replace("{{Unsourced}}\n", "{{Unsourced}}\n{{Conflated}}\n"));
  });

  test("text above the heading: boxes go at the very top", () => {
    const text = "Stray text.\n== Biography ==\nText.";
    expect(place(text, "Unsourced").text).toBe("{{Unsourced}}\n" + text);
  });

  test("an item at the end of the text with no line break", () => {
    expect(place("== Biography ==\n{{Died Young}}", "Ireland Native").text).toBe(
      "== Biography ==\n{{Died Young}}\n{{Ireland Native}}\n"
    );
  });

  test("a messy real profile (Darwin-15's layout): comments after categories, a project box above Easily Confused, text above the heading", () => {
    const local = slotLookup([
      ...templates,
      { name: "England", type: "Project Box", group: "Project" },
      { name: "Notables Sticker", type: "Sticker", group: "General" },
    ]);
    const text = [
      "[[Category:Shropshire Notables]]",
      "[[Category:Featured Connections Archive 2025]]<!--Fathers-->",
      "{{England}}",
      "{{Easily Confused",
      "|profile1= [[Darwin-15|Charles Robert Darwin]] the naturalist",
      "}}",
      " '''Charles Robert Darwin''' was an English naturalist.''",
      "",
      "== Biography ==",
      "{{Notables Sticker|England, Notables}}",
      "'''Charles Robert Darwin''' was an English naturalist.",
    ].join("\n");
    const rnb = placeTemplate(text, "{{Unsourced}}", SLOT.researchNote, local);
    expect(rnb.text).toBe(text.replace("}}\n '''", "}}\n{{Unsourced}}\n '''"));
    const sticker = placeTemplate(text, "{{Died Young}}", SLOT.sticker, local);
    expect(sticker.text).toBe(text.replace("Notables}}\n", "Notables}}\n{{Died Young}}\n"));
    // With the heading gone, the new one goes below the boxes, so the stray text becomes the biography's.
    const noHeading = placeTemplate(text.replace("== Biography ==\n", ""), "{{Unsourced}}", SLOT.researchNote, local);
    expect(noHeading.text).toContain("}}\n{{Unsourced}}\n== Biography ==\n '''Charles");
  });

  describe("with no Biography heading, one is added", () => {
    test("below the boxes, for a box", () => {
      const result = place("[[Category: X]]\n{{Unsourced}}\nJohn was born.", "Notables Project");
      expect(result.text).toBe("[[Category: X]]\n{{Unsourced}}\n{{Notables Project}}\n== Biography ==\nJohn was born.");
      expect(result.text.slice(result.start, result.end)).toBe("{{Notables Project}}");
    });

    test("above the sticker, for a sticker", () => {
      const result = place("[[Category: X]]\nJohn was born.", "Died Young");
      expect(result.text).toBe("[[Category: X]]\n== Biography ==\n{{Died Young}}\nJohn was born.");
      expect(result.text.slice(result.start, result.end)).toBe("{{Died Young}}");
    });

    test("above stickers already at the top", () => {
      expect(place("{{Unsourced}}\n{{Died Young}}\nText.", "Conflated").text).toBe(
        "{{Unsourced}}\n{{Conflated}}\n== Biography ==\n{{Died Young}}\nText."
      );
    });

    test("in an empty biography", () => {
      expect(place("", "Unsourced").text).toBe("{{Unsourced}}\n== Biography ==\n");
      expect(place("", "Died Young").text).toBe("== Biography ==\n{{Died Young}}\n");
    });
  });
});

describe("categories", () => {
  const { CATEGORY_RANK, categoryRank, categoryIsForPlace, placeCategory } = require("./templatePlacement");
  const places = { birth: "Shrewsbury, Shropshire, England", death: "Downe, Kent, England" };

  test.each([
    ["Shrewsbury, Shropshire", "Shrewsbury, Shropshire, England", true],
    ["Shropshire", "Shrewsbury, Shropshire, England", true],
    ["England, Geologists", "Shrewsbury, Shropshire, England", false],
    ["Shropshire Notables", "Shrewsbury, Shropshire, England", false],
    ["Suffolk County, Massachusetts", "Boston, Suffolk, Massachusetts, USA", true],
    ["Montréal, Québec", "Montreal, Quebec, Canada", true],
    ["Shrewsbury, Shropshire", "", false],
    ["Bromley, Kent (London)", "Down House, Bromley, Kent, England", true],
    ["Downe, Kent", "Down House, Bromley, Kent, England", false],
  ])("%s is for %s: %s", (category, place, expected) => {
    expect(categoryIsForPlace(category, place)).toBe(expected);
  });

  test("ranks", () => {
    expect(categoryRank("Shrewsbury, Shropshire", places)).toBe(CATEGORY_RANK.birth);
    expect(categoryRank("Downe, Kent", places)).toBe(CATEGORY_RANK.death);
    expect(categoryRank("Westminster Abbey, Westminster, Middlesex", places, "Cemetery")).toBe(CATEGORY_RANK.cemetery);
    expect(categoryRank("Mount Auburn Cemetery, Cambridge, Massachusetts", places)).toBe(CATEGORY_RANK.cemetery);
    expect(categoryRank("Fellows of the Royal Society", places)).toBe(null);
  });

  const bio = [
    "[[Category: Fellows of the Royal Society]]",
    "[[Category: Shrewsbury, Shropshire]]",
    "[[Category: Downe, Kent]]",
    "[[Category: HMS Beagle]]",
    "{{Unsourced}}",
    "== Biography ==",
    "Text.",
  ].join("\n");

  test("a birth place's category goes after the birth ones, before the death ones", () => {
    const result = placeCategory(bio, "[[Category: Shropshire]]", CATEGORY_RANK.birth, places);
    expect(result.text).toBe(bio.replace("Shropshire]]\n", "Shropshire]]\n[[Category: Shropshire]]\n"));
    expect(result.text.slice(result.start, result.end)).toBe("[[Category: Shropshire]]");
  });

  test("a death place's category goes after the death ones", () => {
    expect(placeCategory(bio, "[[Category: Kent]]", CATEGORY_RANK.death, places).text).toBe(
      bio.replace("Downe, Kent]]\n", "Downe, Kent]]\n[[Category: Kent]]\n")
    );
  });

  test("a cemetery's category goes after the death ones", () => {
    expect(placeCategory(bio, "[[Category: Downe Churchyard]]", CATEGORY_RANK.cemetery, places).text).toBe(
      bio.replace("Downe, Kent]]\n", "Downe, Kent]]\n[[Category: Downe Churchyard]]\n")
    );
  });

  test("a birth category goes before the death ones when there are no others", () => {
    const text = "[[Category: Other]]\n[[Category: Downe, Kent]]\n== Biography ==";
    expect(placeCategory(text, "[[Category: Shropshire]]", CATEGORY_RANK.birth, places).text).toBe(
      "[[Category: Other]]\n[[Category: Shropshire]]\n[[Category: Downe, Kent]]\n== Biography =="
    );
  });

  test("anything else, or with no place categories to go by, goes at the very top", () => {
    expect(placeCategory(bio, "[[Category: Naturalists]]", null, places).text).toBe("[[Category: Naturalists]]\n" + bio);
    expect(placeCategory("[[Category: Other]]\nText.", "[[Category: Shropshire]]", CATEGORY_RANK.birth, places).text).toBe(
      "[[Category: Shropshire]]\n[[Category: Other]]\nText."
    );
    expect(placeCategory("", "[[Category: X]]", null).text).toBe("[[Category: X]]\n");
  });

  test("categories with comments after them on the line (as on Darwin-15)", () => {
    const text = "[[Category: Shrewsbury, Shropshire]]<!--born-->\n[[Category: Other]]\n";
    expect(placeCategory(text, "[[Category: Shropshire]]", CATEGORY_RANK.birth, places).text).toBe(
      "[[Category: Shrewsbury, Shropshire]]<!--born-->\n[[Category: Shropshire]]\n[[Category: Other]]\n"
    );
  });
});

describe("already there", () => {
  const { findTemplateInText, findCategoryInText } = require("./templatePlacement");
  const text = "[[Category: Shrewsbury,_Shropshire]]\n{{Easily Confused\n|profile1= [[X-1|X]] {{Inner}}\n}}\n== Biography ==\n{{died young|pic=x}}\nText.";

  test("finds a template whatever its spacing and case, and only a whole name", () => {
    expect(findTemplateInText(text, "Died Young")).toEqual({ start: text.indexOf("{{died"), end: text.indexOf("Text.") - 1 });
    expect(findTemplateInText(text, "Easily_Confused").start).toBe(text.indexOf("{{Easily"));
    expect(findTemplateInText(text, "Inner").start).toBe(text.indexOf("{{Inner"));
    expect(findTemplateInText(text, "Died")).toBe(null);
    expect(findTemplateInText("", "X")).toBe(null);
  });

  test("finds a category whatever its spacing and case", () => {
    expect(findCategoryInText(text, "Shrewsbury, Shropshire")).toEqual({ start: 0, end: text.indexOf("\n") });
    expect(findCategoryInText(text, "shrewsbury, shropshire")).not.toBe(null);
    expect(findCategoryInText("[[Category:X|sort key]]", "X")).toEqual({ start: 0, end: 23 });
    expect(findCategoryInText(text, "Shropshire")).toBe(null);
  });
});

describe("stickers a person can have more than one of", () => {
  const { isRepeatable, findSameSticker } = require("./templatePlacement");
  const text =
    "== Biography ==\n{{Occupation\n|image= ADWP-974.png\n|text= was an Actor in [[London-1|London]]\n}}\n" +
    "{{Medal |medal=Military Cross |image=A-1.jpg}}\nText.";

  test("occupations and medals can repeat; Died Young and the project boxes can't", () => {
    expect(isRepeatable("Occupation")).toBe(true);
    expect(isRepeatable("veteran_Recognition")).toBe(true);
    expect(isRepeatable("Died Young")).toBe(false);
    expect(isRepeatable("England")).toBe(false);
  });

  test("the same picture is the same sticker, whatever its spacing", () => {
    const start = text.indexOf("{{Occupation");
    const same = { start, end: text.indexOf("}}") + 2 };
    expect(findSameSticker(text, "Occupation", { image: "ADWP-974.png" })).toEqual(same);
    expect(findSameSticker(text, "occupation", { image: "ADWP 974.png" })).toBe(null);
    expect(findSameSticker(text.replace("ADWP-974", "My Image-1"), "Occupation", { image: "My_Image-1.png" })).not.toBe(null);
  });

  test("another picture, another template or no picture isn't", () => {
    expect(findSameSticker(text, "Occupation", { image: "ADWP-975.png" })).toBe(null);
    expect(findSameSticker(text, "Religion", { image: "ADWP-974.png" })).toBe(null);
    expect(findSameSticker(text, "Occupation", { text: "was an Actor" })).toBe(null);
    expect(findSameSticker("", "Occupation", { image: "ADWP-974.png" })).toBe(null);
  });

  test("the same medal is the same sticker, even with another picture", () => {
    expect(findSameSticker(text, "Medal", { medal: "Military Cross", image: "B-2.jpg" })).not.toBe(null);
    expect(findSameSticker(text, "Medal", { medal: "Military Medal", image: "B-2.jpg" })).toBe(null);
  });

  test("finds the second one of a template", () => {
    const two = text + "\n{{Occupation|image=X-1.jpg|text=was a Baker}}";
    expect(findSameSticker(two, "Occupation", { image: "X-1.jpg" })).toEqual({
      start: two.lastIndexOf("{{Occupation"),
      end: two.length,
    });
  });
});
