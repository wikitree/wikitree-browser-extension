import { createHash } from "crypto";
import { KINDS, findStickers, imageOf, imageUrl, PICTURE_TEMPLATES, hasPictures, pictureFill } from "./stickerSearch";
import data from "./stickerImages.json";

const names = (query, kind) => findStickers(data.stickers, query, kind).map((sticker) => sticker.name);

describe("findStickers", () => {
  test("finds by the start of a word, not the middle of one", () => {
    const miners = names("miner");
    expect(miners.length).toBeGreaterThan(0);
    const small = [
      { name: "Tin Miner", template: "Occupation", params: {} },
      { name: "Determiner", template: "Occupation", params: {} },
    ];
    expect(findStickers(small, "miner").map((s) => s.name)).toEqual(["Tin Miner"]);
  });

  test("plurals, capitals and part-typed words", () => {
    expect(names("BLACKSMITHS")).toEqual(names("blacksmith"));
    expect(names("blacksm")).toEqual(names("blacksmith"));
    expect(names("blacksmith")[0]).toMatch(/^Blacksmith/);
  });

  test("another word for the same thing, after the word itself", () => {
    expect(names("fireman").length).toBeGreaterThan(0);
    expect(names("firemen")).toEqual(names("fireman"));
    expect(names("firefighter")).toContain("Fire Fighter");
    expect(names("jewish")).toContain("Star of David");
    expect(names("postman")[0]).toMatch(/mail|postal/i);
    expect(names("housewife")[0]).toMatch(/homemaker/i);
    const lawyers = names("solicitor");
    expect(lawyers[0]).toMatch(/solicitor/i);
    expect(lawyers.length).toBeGreaterThan(lawyers.filter((name) => /solicitor/i.test(name)).length);
  });

  test("every word has to match", () => {
    expect(names("bus driver").length).toBeGreaterThan(0);
    expect(names("bus driver").every((name) => /bus/i.test(name))).toBe(true);
    expect(names("blacksmith zzz")).toEqual([]);
  });

  test("odd characters are only separators", () => {
    expect(names("(baker")).toEqual(names("baker"));
    expect(names("  ")).toHaveLength(data.stickers.length);
  });

  test("the kinds cover every sticker once", () => {
    const perKind = KINDS.filter((kind) => kind.templates).map((kind) => names("", kind.id).length);
    expect(perKind.every(Boolean)).toBe(true);
    expect(perKind.reduce((a, b) => a + b)).toBe(data.stickers.length);
  });
});

describe("stickerImages.json", () => {
  test("every sticker has a name, a source and a picture in the folder WikiTree keeps it in", () => {
    for (const sticker of data.stickers) {
      expect(sticker.name).toBeTruthy();
      expect(data.sources[sticker.page]).toBeTruthy();
      expect(sticker.folder).toBe(createHash("md5").update(imageOf(sticker)).digest("hex").slice(0, 2));
    }
    expect(new Set(data.stickers.map(imageOf)).size).toBe(data.stickers.length);
  });

  test("no placeholders or sample service details are left to end up on a profile", () => {
    for (const { params } of data.stickers) {
      expect(Object.values(params).join(" ")).not.toContain("…");
      for (const key of ["rank", "startdate", "enddate", "start-year", "end-year"]) expect(params[key]).toBeUndefined();
    }
  });
});

test("imageUrl", () => {
  const sticker = { folder: "74", params: { image: "Trtnik-2.jpg" } };
  expect(imageUrl(sticker, "www.wikitree.com", 75)).toBe(
    "https://www.wikitree.com/photo.php/thumb/7/74/Trtnik-2.jpg/75px-Trtnik-2.jpg"
  );
  expect(imageUrl(sticker, "www.wikitree.com")).toBe("https://www.wikitree.com/photo.php/7/74/Trtnik-2.jpg");
});

test("PICTURE_TEMPLATES are the templates in the list (but Image, which is for any picture)", () => {
  const inList = new Set(data.stickers.map((sticker) => sticker.template));
  inList.delete("Image");
  expect(new Set(PICTURE_TEMPLATES)).toEqual(inList);
  expect(hasPictures(" occupation ")).toBe(true);
  expect(hasPictures("Image")).toBe(false);
  expect(hasPictures("Died Young")).toBe(false);
});

describe("pictureFill", () => {
  const form = (image, text) => [
    { name: "image", value: image },
    { name: "text", value: text },
  ];
  const blacksmith = { image: "Bob_Burley_s_Public_Domain_Images-64.png", text: "was a Blacksmith" };
  const lady = { image: "Religion_Images-33.png" }; // (no wording of its own)

  test("an empty form gets the picture and its wording", () => {
    expect(pictureFill(form("", ""), {}, blacksmith)).toEqual({
      values: [blacksmith.image, "was a Blacksmith"],
      kept: [],
    });
  });

  test("wording of your own stays, and is reported", () => {
    expect(pictureFill(form("", "was a smith in Bristol"), {}, blacksmith)).toEqual({
      values: [blacksmith.image, "was a smith in Bristol"],
      kept: ["text"],
    });
  });

  test("the last picture's wording is replaced, or emptied when the new one has none", () => {
    const after = form(blacksmith.image, "was a Blacksmith");
    expect(pictureFill(after, blacksmith, lady).values).toEqual([lady.image, ""]);
    expect(pictureFill(after, blacksmith, { image: "x.png", text: "was a Farrier" }).values).toEqual([
      "x.png",
      "was a Farrier",
    ]);
  });

  test("a box that's read only is left alone", () => {
    const fields = [{ name: "image", value: "old.png", readOnly: true }, { name: "text", value: "" }];
    expect(pictureFill(fields, {}, blacksmith).values).toEqual(["old.png", "was a Blacksmith"]);
  });
});

