/* profileUtils imports dateUtils, which reads chrome.runtime (via core/common) at import time. */
let getFormData;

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
  ({ getFormData } = await import("./profileUtils.js"));
});

function editForm(birth, death) {
  document.body.innerHTML = `<form id="editform">
    <input id="mFirstName" value="Alexander">
    <input id="mBirthDate" value="${birth}">
    <input id="mDeathDate" value="${death}">
  </form>`;
}

describe("getFormData", () => {
  it("reads typed dates, including ones with stray spaces", () => {
    editForm("11 Sep 1888 ", " 7 Apr 1965");
    expect(getFormData()).toMatchObject({ FirstName: "Alexander", BirthDate: "1888-09-11", DeathDate: "1965-04-07" });
  });

  // Gerrard-1534, Yeagy-5: an unreadable typed date crashed Auto Bio ("r is null").
  it("leaves out a date it can't read instead of crashing", () => {
    editForm("11/09/1888", "Apr 1965");
    const data = getFormData();
    expect(data).not.toHaveProperty("BirthDate");
    expect(data.DeathDate).toBe("1965-04-00");
  });
});
