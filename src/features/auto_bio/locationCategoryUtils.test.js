jest.mock("../../core/API/wtPlusAPI", () => ({ wtAPICatCIBSearch: jest.fn() }));

import { wtAPICatCIBSearch } from "../../core/API/wtPlusAPI";
import {
  clearCategorySearchCache,
  getLocationCategory,
  isNamedAfterPlace,
  isUsableLocationCategory,
  olderEnglishCountyPlaces,
} from "./locationCategoryUtils.js";

describe("isUsableLocationCategory", () => {
  // G2G: profiles in Parramatta were getting Category: Parramatta Rifle Club, Parramatta, New South Wales
  const parramattaSearches = [
    "Parramatta, New South Wales, Australia",
    "Parramatta, New South Wales",
    "Parramatta, Australia",
  ];

  test("accepts the place's own category", () => {
    expect(isUsableLocationCategory("Parramatta, New South Wales", parramattaSearches)).toBe(true);
  });

  test("rejects something inside the place", () => {
    expect(
      isUsableLocationCategory("Parramatta Rifle Club, Parramatta, New South Wales", parramattaSearches)
    ).toBe(false);
    expect(isUsableLocationCategory("Rosehill, Parramatta, New South Wales", parramattaSearches)).toBe(false);
  });

  test("rejects institutions even without a search list", () => {
    expect(isUsableLocationCategory("Parramatta Rifle Club, Parramatta, New South Wales")).toBe(false);
    expect(isUsableLocationCategory("St John's Church, Parramatta, New South Wales")).toBe(false);
  });

  test("keeps a county category for a town of the same name", () => {
    expect(isUsableLocationCategory("Houston County, Georgia", ["Houston, Georgia"])).toBe(true);
  });

  test("rejects empty names", () => {
    expect(isUsableLocationCategory("", parramattaSearches)).toBe(false);
    expect(isUsableLocationCategory(undefined, parramattaSearches)).toBe(false);
  });
});

describe("getLocationCategory with the live WT+ Parramatta results (G2G, Dec 2026)", () => {
  // What WT+ returned for Auto Bio's three searches for "Parramatta, New South Wales, Australia".
  const rifleClub = { category: "Parramatta Rifle Club, Parramatta, New South Wales" };
  const responses = {
    "Parramatta, New South Wales, Australia": [rifleClub],
    "Parramatta, New South Wales": [
      { category: "Brentwood Nursing Home, Parramatta, New South Wales" },
      { category: "North Parramatta, New South Wales" },
      { category: "Parramatta District Hospital, Parramatta, New South Wales" },
      { category: "Parramatta Native Institution, New South Wales" },
      rifleClub,
      { category: "Parramatta, New South Wales" },
      { category: "Silverwater, City of Parramatta, New South Wales" },
    ],
    "Parramatta, Australia": [rifleClub],
  };

  beforeEach(() => {
    clearCategorySearchCache();
    wtAPICatCIBSearch.mockReset();
    wtAPICatCIBSearch.mockImplementation((caller, type, query) =>
      Promise.resolve({ response: { found: (responses[query] || []).length, categories: responses[query] || [] } })
    );
    document.body.innerHTML = `
      <input id="mBirthLocation" value="Parramatta, New South Wales, Australia">
      <input id="mBirthDate" value="1920-01-01">`;
    window.profilePerson = {};
  });

  test("picks the town, not the Rifle Club", async () => {
    const result = await getLocationCategory("Birth");
    expect(result).toBe("Parramatta, New South Wales");
  });

  // Before 1901 Auto Bio searches "Parramatta, Colony of New South Wales", which WT+ has no category for.
  test("falls back to the modern state name when the colonial name finds nothing", async () => {
    document.getElementById("mBirthDate").value = "1850-01-01";
    const result = await getLocationCategory("Birth");
    const queries = wtAPICatCIBSearch.mock.calls.map((call) => call[2]);
    expect(queries[0]).toBe("Parramatta, Colony of New South Wales");
    expect(queries).toContain("Parramatta, New South Wales");
    expect(result).toBe("Parramatta, New South Wales");
  });

  test("keeps a colonial-name category when there is one", async () => {
    document.getElementById("mBirthDate").value = "1850-01-01";
    responses["Parramatta, Colony of New South Wales"] = [{ category: "Parramatta, Colony of New South Wales" }];
    try {
      const result = await getLocationCategory("Birth");
      expect(result).toBe("Parramatta, Colony of New South Wales");
      expect(wtAPICatCIBSearch.mock.calls.map((call) => call[2])).not.toContain("Parramatta, New South Wales");
    } finally {
      delete responses["Parramatta, Colony of New South Wales"];
    }
  });

  test("searches WT+ once per place string, however many lookups ask", async () => {
    await getLocationCategory("Birth");
    const firstRun = wtAPICatCIBSearch.mock.calls.length;
    await getLocationCategory("Birth");
    await getLocationCategory("Source", "Parramatta, New South Wales, Australia");
    expect(wtAPICatCIBSearch.mock.calls.length).toBe(firstRun);
  });

  test("does not search for '<place>, undefined'", async () => {
    await getLocationCategory("Source", "Parramatta");
    expect(wtAPICatCIBSearch.mock.calls.map((call) => call[2])).toEqual(["Parramatta"]);
  });
});

describe("isNamedAfterPlace", () => {
  test("matches the place's own name, allowing County, Town and similar", () => {
    expect(isNamedAfterPlace("Ballarat, Victoria", ["Ballarat, Victoria, Australia"])).toBe(true);
    expect(isNamedAfterPlace("Houston County, Georgia", ["Houston, Georgia"])).toBe(true);
    expect(isNamedAfterPlace("Hobart Town, Van Diemen's Land", ["Hobart, Van Diemen's Land"])).toBe(true);
    expect(isNamedAfterPlace("Kingston (town), New York", ["Kingston, Ulster"])).toBe(true);
  });

  test("rejects a category named after something else", () => {
    expect(isNamedAfterPlace("Eureka Stockade", ["Ballarat, Victoria, Australia", "Ballarat, Australia"])).toBe(false);
    expect(isNamedAfterPlace("North Parramatta, New South Wales", ["Parramatta, New South Wales"])).toBe(false);
  });
});

describe("getLocationCategory with live WT+ results for Ballarat (Dec 2026)", () => {
  // WT+ matches words anywhere, so two of the three searches found only "Eureka Stockade".
  const responses = {
    "Ballarat, Victoria, Australia": [{ category: "Eureka Stockade" }],
    "Ballarat, Victoria": [
      { category: "Ascot (Ballarat), Victoria" },
      { category: "Ballarat East, Victoria" },
      { category: "Ballarat, Victoria" },
      { category: "Eureka Stockade" },
    ],
    "Ballarat, Australia": [{ category: "Eureka Stockade" }],
  };

  beforeEach(() => {
    clearCategorySearchCache();
    wtAPICatCIBSearch.mockReset();
    wtAPICatCIBSearch.mockImplementation((caller, type, query) =>
      Promise.resolve({ response: { found: (responses[query] || []).length, categories: responses[query] || [] } })
    );
    window.profilePerson = {};
  });

  test("picks the town, not Eureka Stockade", async () => {
    await expect(getLocationCategory("Source", "Ballarat, Victoria, Australia")).resolves.toBe("Ballarat, Victoria");
  });
});

describe("olderEnglishCountyPlaces", () => {
  test("swaps a post-1974 county for the older ones", () => {
    expect(olderEnglishCountyPlaces("Bristol, Avon")).toEqual(["Bristol, Gloucestershire", "Bristol, Somerset"]);
    expect(olderEnglishCountyPlaces("Clifton, Bristol, Avon")).toEqual([
      "Clifton, Bristol, Gloucestershire",
      "Clifton, Bristol, Somerset",
    ]);
  });

  test("leaves other places alone", () => {
    expect(olderEnglishCountyPlaces("Bath, Somerset")).toEqual([]);
    expect(olderEnglishCountyPlaces("Avon")).toEqual([]);
  });
});

describe("isUsableLocationCategory and place names that contain an institution word", () => {
  test("keeps a place named Chapel or Temple", () => {
    expect(isUsableLocationCategory("Chapel Hill, North Carolina", ["Chapel Hill, North Carolina"])).toBe(true);
    expect(isUsableLocationCategory("Temple, Texas", ["Temple, Bell, Texas"])).toBe(true);
  });

  test("still drops plural institution names", () => {
    expect(isUsableLocationCategory("Cape Town, Primary Schools", ["Cape Town, Western Cape"])).toBe(false);
  });
});

/* Live WT+ results (Dec 2026), cut down to what matters. */
describe("getLocationCategory with other live WT+ results", () => {
  let responses = {};
  let existingCategories = [];
  const filler = (count) => Array.from({ length: count }, (_, i) => ({ category: `Abram ${i}, Lancashire` }));

  beforeEach(() => {
    clearCategorySearchCache();
    wtAPICatCIBSearch.mockReset();
    wtAPICatCIBSearch.mockImplementation((caller, type, query) =>
      Promise.resolve({ response: { found: (responses[query] || []).length, categories: responses[query] || [] } })
    );
    existingCategories = [];
    global.fetch = jest.fn((url) =>
      Promise.resolve({
        ok: existingCategories.includes(decodeURIComponent(url.split("/wiki/Category:")[1]).replace(/_/g, " ")),
      })
    );
    window.profilePerson = {};
  });

  afterAll(() => {
    delete global.fetch;
  });

  test("matches a category that keeps the country", async () => {
    responses = {
      "Amsterdam, Noord-Holland": [
        { category: "Amsterdam, Noord-Holland, Nederland" },
        { category: "Universiteit van Amsterdam" },
        { category: "Vrije Universiteit Amsterdam" },
      ],
    };
    await expect(getLocationCategory("Source", "Amsterdam, Noord-Holland, Nederland")).resolves.toBe(
      "Amsterdam, Noord-Holland, Nederland"
    );
  });

  test("matches accents and a bracketed note", async () => {
    responses = {
      "Montreal, Quebec": [
        { category: "Montreal Canadiens" },
        { category: "Montréal, Province de Québec, 1763-1791", startDate: "7 October 1763", endDate: "25 December 1791" },
        { category: "Montréal, Québec", startDate: "1 July 1867", endDate: "Present" },
      ],
      "Kensington, Middlesex": [
        { category: "Chelsea, Middlesex (London)" },
        { category: "Kensington, Middlesex (London)" },
        { category: "South Kensington, Middlesex (London)" },
      ],
    };
    await expect(getLocationCategory("Source", "Montreal, Quebec, Canada")).resolves.toBe("Montréal, Québec");
    await expect(getLocationCategory("Source", "Kensington, Middlesex, England")).resolves.toBe(
      "Kensington, Middlesex (London)"
    );
  });

  test("prefers the current category when the place has no date", async () => {
    responses = {
      "Launceston, Tasmania": [{ category: "Launceston, Tasmania", startDate: "1 January 1856" }],
      "Launceston, Australia": [{ category: "Launceston, Van Diemen's Land", startDate: "1825", endDate: "31 December 1855" }],
    };
    await expect(getLocationCategory("Source", "Launceston, Tasmania, Australia")).resolves.toBe("Launceston, Tasmania");
  });

  test("checks WikiTree for 'Town, County' when WT+ cut its list at 100", async () => {
    responses = { "Manchester, Lancashire": filler(100) };
    existingCategories = ["Manchester, Lancashire"];
    await expect(getLocationCategory("Source", "Manchester, Lancashire, England")).resolves.toBe("Manchester, Lancashire");
  });

  test("does not check WikiTree when WT+ returned everything", async () => {
    responses = { "Manchester, Lancashire": filler(99) };
    existingCategories = ["Manchester, Lancashire"];
    await expect(getLocationCategory("Source", "Manchester, Lancashire, England")).resolves.toBeNull();
    expect(global.fetch).not.toHaveBeenCalled();
  });

  test("tries the older county for a post-1974 one", async () => {
    responses = {
      "Bristol, Avon": [],
      "Bristol, Gloucestershire": [
        { category: "Bristol Times and Mirror" },
        { category: "Bristol, Gloucestershire" },
        { category: "Clifton, Gloucestershire" },
      ],
    };
    await expect(getLocationCategory("Source", "Bristol, Avon, England")).resolves.toBe("Bristol, Gloucestershire");
  });
});
