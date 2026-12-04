/* dateUtils reads chrome.runtime (via core/common) at import time, so stub it first. */
let formatDate;
let convertDate;

beforeAll(async () => {
  const noop = () => {};
  global.chrome = {
    runtime: {
      getManifest: () => ({ name: "WBE (Debug)", version: "0" }),
      getURL: (path) => path,
      onMessage: { addListener: noop },
      sendMessage: noop,
      lastError: null,
    },
    storage: { sync: { get: noop, set: noop }, local: { get: noop, set: noop } },
  };
  ({ formatDate, convertDate } = await import("./dateUtils.js"));
});

describe("formatDate", () => {
  it("formats ordinary dates", () => {
    expect(formatDate("1843-05-22", "", { format: "DMY", needOn: true })).toBe("on 22 May 1843");
    expect(formatDate("22 May 1843", "", { format: "DMY", needOn: true })).toBe("on 22 May 1843");
    expect(formatDate("1843", "", { format: "DMY", needOn: true })).toBe("in 1843");
  });

  // Coetsee-1144: a baptism citation with no baptism date once handed this non-date over.
  it("returns an empty string for text that isn't a date instead of throwing", () => {
    const notADate = "Colesberg, Cape Colony.'' Added by [[Smit-641|Riël Smit]] on 2026";
    expect(() => formatDate(notADate, "", { needOn: true })).not.toThrow();
    expect(formatDate(notADate, "", { needOn: true })).toBe("");
  });

  it("drops an impossible month rather than crashing", () => {
    expect(formatDate("1843-13-05", "", { format: "DMY" })).toBe("1843");
  });
});

describe("convertDate", () => {
  // Gerrard-1534, Yeagy-5: a pasted date with a trailing space made this return null,
  // and Auto Bio's getFormData then crashed reading its length.
  it("ignores surrounding whitespace", () => {
    expect(convertDate("12 Mar 1850 ", "YMD")).toBe("1850-03-12");
    expect(convertDate(" 1850-03-12", "YMD")).toBe("1850-03-12");
    expect(convertDate("1850 ", "YMD")).toBe("1850");
    expect(convertDate("29 Mar 1920,", "YMD")).toBe("1920-03-29");
  });

  // The reporter pastes dates from Find a Grave: the death date carries the age, the birth date a line break.
  it("reads dates pasted from Find a Grave", () => {
    expect(convertDate("7 Apr 1965 (aged 76)", "YMD")).toBe("1965-04-07");
    expect(convertDate("11 Sep 1888\n", "YMD")).toBe("1888-09-11");
  });

  it("reads Sept and other longer month abbreviations", () => {
    expect(convertDate("11 Sept 1888", "YMD")).toBe("1888-09-11");
    expect(convertDate("Sept. 11, 1888", "YMD")).toBe("1888-09-11");
    expect(convertDate("11 Sep. 1888", "DMY")).toBe("11 September 1888");
  });

  it("drops a leading qualifier (certainty is in the status radios)", () => {
    expect(convertDate("abt 1850", "YMD")).toBe("1850");
    expect(convertDate("ca. 1850", "YMD")).toBe("1850");
    expect(convertDate("c. 1850", "YMD")).toBe("1850");
    expect(convertDate("about 12 Mar 1850", "YMD")).toBe("1850-03-12");
  });

  it("reads month-and-year dates", () => {
    expect(convertDate("September 1888", "YMD")).toBe("1888-09-");
    expect(convertDate("Mar 1850", "DMY")).toBe("March 1850");
    expect(convertDate("1850-03-00", "MDY")).toBe("March 1850");
  });

  it("reads numeric dates when the day and month can't be confused", () => {
    expect(convertDate("1888-9-11", "YMD")).toBe("1888-09-11");
    expect(convertDate("1888/09/11", "YMD")).toBe("1888-09-11");
    expect(convertDate("13/03/1850", "YMD")).toBe("1850-03-13");
    expect(convertDate("03/13/1850", "YMD")).toBe("1850-03-13");
  });

  it("returns null for dates it can't read rather than guessing", () => {
    expect(convertDate("12/03/1850", "YMD")).toBeNull(); // 12 March or 3 December?
    expect(convertDate("1850/51", "YMD")).toBeNull();
    expect(convertDate("1850s", "YMD")).toBeNull();
  });
});
