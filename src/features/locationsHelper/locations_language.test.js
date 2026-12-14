import { languageMatches, toDatasetLanguage } from "./locations_db_helper.js";

describe("languageMatches", () => {
  test("matches the exact base language", () => {
    expect(languageMatches("fr", "fr")).toBe(true);
  });
  test("matches script variants of the base language", () => {
    expect(languageMatches("mk-latn", "mk")).toBe(true);
    expect(languageMatches("mk-cyrl", "mk")).toBe(true);
    expect(languageMatches("sr-Cyrl", "sr")).toBe(true);
  });
  test("does not match other languages that share a prefix", () => {
    expect(languageMatches("gag", "ga")).toBe(false);
    expect(languageMatches("cnr", "cy")).toBe(false);
    expect(languageMatches("bg-latn", "mk")).toBe(false);
  });
  test("handles missing values", () => {
    expect(languageMatches(undefined, "mk")).toBe(false);
    expect(languageMatches("mk", "")).toBe(false);
  });
});

describe("toDatasetLanguage", () => {
  test("maps WikiTree's legacy codes", () => {
    expect(toDatasetLanguage("iw")).toBe("he");
    expect(toDatasetLanguage("in")).toBe("id");
  });
  test("leaves other codes as they are, lowercased", () => {
    expect(toDatasetLanguage("MK")).toBe("mk");
    expect(toDatasetLanguage("")).toBe("");
  });
});
