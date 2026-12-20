/**
 * @jest-environment jsdom
 */
// Runs the real feature against a small in-memory IndexedDB and counts the requests it makes.

const PROFILE = "Smith-1";
const USER = "Jones-2";
const KEY = `${PROFILE}:${USER}`;
const MONTHS_AGO = Date.now() - 200 * 24 * 60 * 60 * 1000;

let stores;
// What the page tells the feature about the profile person.
let pagePerson;
let api;
let www;

function request(run) {
  const req = {};
  setTimeout(() => {
    req.result = run();
    req.onsuccess?.({ target: req });
  }, 0);
  return req;
}

function cursorRequest(values) {
  const req = {};
  let index = 0;
  const step = () =>
    setTimeout(() => {
      const value = values[index++];
      req.result = value ? { value, continue: step } : null;
      req.onsuccess({ target: req });
    }, 0);
  step();
  return req;
}

// As in real IndexedDB, write transactions run one at a time: the next one starts only when the
// last one has no requests left.
function fakeIndexedDB() {
  let lastWrite = Promise.resolve();

  function writeTransaction(name) {
    const myTurn = lastWrite;
    let pending = 0;
    let finish;
    lastWrite = new Promise((resolve) => (finish = resolve));
    const queued = (run) => {
      const req = {};
      pending++;
      myTurn.then(() =>
        setTimeout(() => {
          req.result = run();
          req.onsuccess?.({ target: req });
          if (--pending === 0) finish();
        }, 0)
      );
      return req;
    };
    return {
      get: (key) => queued(() => stores[name][key]),
      put: (obj) => queued(() => void (stores[name][obj.theKey] = obj)),
    };
  }

  const readStore = (name) => ({
    get: (key) => request(() => stores[name][key]),
    openCursor: () => cursorRequest(Object.values(stores[name])),
  });

  const db = {
    close() {},
    transaction: (_, mode) => ({ objectStore: mode === "readwrite" ? writeTransaction : readStore }),
  };
  return { open: () => request(() => db) };
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// A connected profile lists its featured connections; an unconnected one doesn't.
const FEATURED_CONNECTIONS = `<div class="container"><p>Connection Checkers: Ann is
  <a href="/index.php?title=Special:Connection">12 degrees from George Washington</a></p></div>`;

// connected: whether the profile is connected to the main tree. user: the member viewing it.
async function visitProfile(modified = "2020-01-01", { connected = true, user = USER } = {}) {
  document.head.innerHTML = modified ? `<meta itemprop="dateModified" content="${modified}">` : "";
  document.body.innerHTML =
    `<div id="person"><h1 itemprop="name">Ann Smith</h1></div>` + (connected ? FEATURED_CONNECTIONS : "");
  jest.resetModules();
  jest.doMock("../../core/options/options_storage", () => ({
    shouldInitializeFeature: async () => true,
    getFeatureOptions: async () => ({}),
  }));
  jest.doMock("../../core/pageType", () => ({
    mainDomain: "www.wikitree.com",
    isProfileEdit: false,
    isProfilePage: true,
  }));
  jest.doMock("../../core/common", () => ({
    getProfilePersonInfo: () => ({ ...pagePerson }),
    getObjectStores: () => [],
    distRelDbKeyFor: (id, userId) => `${id}:${userId}`,
    getUserWtId: () => user,
  }));
  jest.doMock("../../core/API/WikiTreeAPI", () => ({ WikiTreeAPI: api }));
  jest.doMock("../../core/API/wwwWikiTree", () => www);
  jest.doMock("../auto_bio/person_name", () => ({ PersonName: class {} }));
  require("./distanceAndRelationship");
  await wait(2000); // well past the 500 ms wait before a missing relationship is fetched, even under load
}

const badge = () => document.querySelector(".distanceFromYou");

// Click the badge, as a member does to look up a profile, and wait until a lookup that finds nothing
// has said so (3 s after the distance answer).
async function clickBadge() {
  badge().click();
  await wait(4000);
}

async function visitAndLookUp(modified) {
  await visitProfile(modified);
  await clickBadge();
}

const CONNECTED_KEY = `wbeDistRelUserConnected:${USER}`;
const setUserConnected = (connected, checkedAt = Date.now()) =>
  localStorage.setItem(CONNECTED_KEY, JSON.stringify({ connected, checkedAt }));
const userConnected = () => JSON.parse(localStorage.getItem(CONNECTED_KEY))?.connected;

const requestCount = () =>
  [...Object.values(api), ...Object.values(www)].reduce((sum, mock) => sum + mock.mock.calls.length, 0);

// Pretend the saved retry times were set this long ago.
function passTime(ms) {
  Object.values(stores).forEach((store) =>
    Object.values(store).forEach((record) => {
      if (record.retryAfter) record.retryAfter -= ms;
    })
  );
}
const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;

beforeEach(() => {
  jest.spyOn(console, "log").mockImplementation(() => {});
  // Run every timer (the feature's and the test's) twenty times faster, keeping their order.
  const realSetTimeout = window.setTimeout;
  jest.spyOn(window, "setTimeout").mockImplementation((run, ms = 0) => realSetTimeout(run, ms / 20));
  window.indexedDB = fakeIndexedDB();
  stores = { distance2: {}, relationship2: {} };
  pagePerson = { Name: PROFILE, FirstName: "Ann", FullName: "Ann Smith", Gender: "Female" };
  localStorage.clear();
  setUserConnected(true);
  api = {
    getProfile: jest.fn(async () => [{ Privacy: 60, Connected: 1 }]),
    getConnections: jest.fn(async (appId, keys, fields, { relation }) =>
      relation === 0 ? { pathLength: 13 } : { status: "No connection found.", path: [] }
    ),
    getRelatives: jest.fn(async () => []),
  };
  // Not a request, so kept out of requestCount.
  Object.defineProperty(api, "disableRetriesFor", { value: jest.fn(), enumerable: false });
  www = {
    getConnectionJSON: jest.fn(async () => ({})),
    getRelationJSON: jest.fn(async () => ({ html: "<h2>No Relationship Found</h2>", commonAncestors: [] })),
  };
});

afterEach(() => jest.restoreAllMocks());

test("lookups that fail are not retried by postToAPI", async () => {
  await visitProfile();
  expect(api.disableRetriesFor).toHaveBeenCalledWith("WBE_distance_and_relationship");
});

test("old cached results are shown without any requests", async () => {
  stores.distance2[KEY] = { theKey: KEY, id: PROFILE, userId: USER, distance: 12, updatedAt: MONTHS_AGO };
  stores.relationship2[KEY] = { ...stores.distance2[KEY], relationship: "5th cousin", commonAncestors: [] };
  await visitProfile();
  expect(requestCount()).toBe(0);
  expect(document.querySelector(".distanceFromYou").textContent).toBe("12°");
  expect(document.querySelector(".yourRelationshipText").textContent).toContain("5th cousin");
});

describe("a profile that hasn't been looked up", () => {
  test("shows a ?° badge and makes no requests", async () => {
    await visitProfile();
    expect(requestCount()).toBe(0);
    expect(badge().textContent).toBe("?°");
    expect(badge().classList).toContain("distancePlaceholder");
    expect(badge().getAttribute("aria-label")).toBe("Click to see how you're connected to Ann");
    expect(document.querySelector(".yourRelationshipText")).toBeNull();
  });

  test("is looked up when the badge is clicked, showing … meanwhile", async () => {
    let answer;
    api.getConnections.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    await visitProfile();
    badge().click();
    await wait(100);
    expect(badge().textContent).toBe("…");
    answer({ pathLength: 13 });
    await wait(800);
    expect(badge().textContent).toBe("12°");
    expect(badge().classList).not.toContain("distancePlaceholder");
    expect(requestCount()).toBe(3);
  });

  test("a private profile's page has no first name, so the heading's is used", async () => {
    delete pagePerson.FirstName;
    pagePerson.FullName = "Edna (Beacall) Peach";
    await visitProfile();
    expect(badge().getAttribute("aria-label")).toBe("Click to see how you're connected to Edna");
    await clickBadge();
    expect(badge().title).toBe("Edna is 12 degrees from you.");
  });

  test("can be looked up from the keyboard", async () => {
    await visitProfile();
    badge().dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    await wait(800);
    expect(badge().textContent).toBe("12°");
  });
});

describe("when no connection is possible", () => {
  test("a connected member gets no badge on an unconnected profile, and no requests are made", async () => {
    await visitProfile(undefined, { connected: false });
    expect(badge()).toBeNull();
    expect(requestCount()).toBe(0);
  });

  test("an unconnected member gets no badge on a connected profile", async () => {
    setUserConnected(false);
    await visitProfile();
    expect(badge()).toBeNull();
    expect(requestCount()).toBe(0);
  });

  test("two unconnected profiles may be on the same branch, so get a badge", async () => {
    setUserConnected(false);
    await visitProfile(undefined, { connected: false });
    expect(badge().textContent).toBe("?°");
  });
});

describe("finding out whether the member is connected", () => {
  beforeEach(() => localStorage.clear());

  test("asks the API once, then remembers", async () => {
    await visitProfile(undefined, { connected: false });
    expect(api.getProfile).toHaveBeenCalledWith("WBE_distance_and_relationship", USER, "Connected");
    expect(userConnected()).toBe(true);
    expect(badge()).toBeNull();
    await visitProfile(undefined, { connected: false });
    expect(requestCount()).toBe(1);
  });

  test("an unconnected member is asked about again after a day, and gets badges once connected", async () => {
    setUserConnected(false, Date.now() - 23 * HOUR);
    await visitProfile();
    expect(requestCount()).toBe(0);
    setUserConnected(false, Date.now() - 25 * HOUR);
    await visitProfile();
    expect(requestCount()).toBe(1);
    expect(userConnected()).toBe(true);
    expect(badge().textContent).toBe("?°");
  });

  test("an unconnected answer is remembered for a day", async () => {
    api.getProfile.mockResolvedValue([{ Connected: 0 }]);
    await visitProfile();
    await visitProfile();
    expect(requestCount()).toBe(1);
    expect(userConnected()).toBe(false);
  });

  test("a cached distance to a connected profile shows it, with no request", async () => {
    stores.distance2[KEY] = { theKey: KEY, id: PROFILE, userId: USER, distance: 12 };
    stores.relationship2[KEY] = { ...stores.distance2[KEY], relationship: "", commonAncestors: [] };
    await visitProfile();
    expect(userConnected()).toBe(true);
    expect(requestCount()).toBe(0);
  });

  test("the member's own profile shows it, with no request", async () => {
    await visitProfile(undefined, { user: PROFILE });
    expect(JSON.parse(localStorage.getItem(`wbeDistRelUserConnected:${PROFILE}`)).connected).toBe(true);
    expect(requestCount()).toBe(0);
  });

  test("if the API can't say, the badge is offered", async () => {
    api.getProfile.mockRejectedValue(new Error("503"));
    await visitProfile(undefined, { connected: false });
    expect(badge().textContent).toBe("?°");
    expect(userConnected()).toBeUndefined();
  });
});

test("a second visit makes no requests, even when no relationship was found", async () => {
  await visitAndLookUp();
  const afterFirstVisit = requestCount();
  await visitProfile();
  expect(requestCount()).toBe(afterFirstVisit);
  expect(badge().textContent).toBe("12°");
});

test("a distance that arrives last does not wipe the saved relationship", async () => {
  api.getConnections.mockImplementation(async (appId, keys, fields, { relation }) => {
    if (relation !== 0) return { status: "No connection found.", path: [] };
    await wait(200);
    return { pathLength: 13 };
  });
  await visitAndLookUp();
  expect(stores.relationship2[KEY]).toMatchObject({ relationship: "", distance: 12 });
});

// The relationship lookup (relation 2) fails the first time it is asked.
const relationshipFailsOnce = () => {
  const answer = api.getConnections.getMockImplementation();
  let failed = false;
  api.getConnections.mockImplementation(async (appId, keys, fields, options) => {
    if (options.relation === 2 && !failed) {
      failed = true;
      throw new Error("503");
    }
    return answer(appId, keys, fields, options);
  });
};
const relationshipLookups = () => api.getConnections.mock.calls.filter(([, , , o]) => o.relation === 2).length;

test("a failed relationship lookup is not saved, and is retried after an hour", async () => {
  relationshipFailsOnce();
  await visitAndLookUp();
  expect(stores.relationship2[KEY].relationship).toBeUndefined();
  await visitProfile();
  expect(relationshipLookups()).toBe(1);
  passTime(61 * MINUTE);
  await visitProfile();
  expect(relationshipLookups()).toBe(2);
  expect(api.getProfile).toHaveBeenCalledTimes(1);
  expect(stores.relationship2[KEY].relationship).toBe("");
});

test("another member's cached results are not shown", async () => {
  const theKey = `${PROFILE}:Brown-3`;
  stores.distance2[theKey] = { theKey, id: PROFILE, userId: "Brown-3", distance: 3, updatedAt: MONTHS_AGO };
  await visitProfile();
  expect(badge().textContent).toBe("?°");
});

describe("when the profile has been edited", () => {
  const cache = (fields) => {
    const record = { theKey: KEY, id: PROFILE, userId: USER, distance: 20, ...fields };
    stores.distance2[KEY] = record;
    stores.relationship2[KEY] = { ...record, relationship: "5th cousin", commonAncestors: [] };
  };

  test("the result is looked up again, once", async () => {
    cache({ profileModified: "2026-03-01", updatedAt: MONTHS_AGO });
    await visitProfile("2026-12-01");
    expect(api.getConnections).toHaveBeenCalledTimes(2);
    expect(document.querySelectorAll(".distanceFromYou")).toHaveLength(1);
    expect(document.querySelector(".distanceFromYou").textContent).toBe("12°");
    expect(stores.distance2[KEY]).toMatchObject({ distance: 12, profileModified: "2026-12-01" });
    expect(stores.relationship2[KEY]).toMatchObject({ relationship: "", profileModified: "2026-12-01" });
    const count = requestCount();
    await visitProfile("2026-12-01");
    expect(requestCount()).toBe(count);
  });

  test("a result the member got by clicking is refreshed from the same endpoint", async () => {
    cache({ profileModified: "2026-03-01", source: "legacy" });
    www.getConnectionJSON.mockResolvedValue({ pathLength: 10 });
    await visitProfile("2026-12-01");
    expect(api.getConnections).not.toHaveBeenCalled();
    expect(stores.distance2[KEY]).toMatchObject({ distance: 9, source: "legacy" });
  });

  test("if only the relationship lookup fails, only that is retried", async () => {
    cache({ profileModified: "2026-03-01" });
    relationshipFailsOnce();
    await visitProfile("2026-12-01");
    expect(stores.relationship2[KEY]).toMatchObject({ relationship: "5th cousin", distance: 12 });
    passTime(61 * MINUTE);
    await visitProfile("2026-12-01");
    expect(api.getProfile).toHaveBeenCalledTimes(1);
    expect(stores.relationship2[KEY].relationship).toBe("");
  });
});

test.each([
  ["looked up after the edit", Date.UTC(2026, 10, 1), "2026-10-01", 0],
  ["looked up before the edit", Date.UTC(2026, 8, 1), "2026-10-01", 3],
  ["with no lookup time, not edited since", undefined, "2026-01-01", 0],
  ["with no lookup time, edited since", undefined, "2026-10-01", 3],
  ["on a page with no modified date", Date.UTC(2026, 8, 1), "", 0],
])("older cached result %s", async (_, updatedAt, modified, requests) => {
  stores.distance2[KEY] = { theKey: KEY, id: PROFILE, userId: USER, distance: 12, updatedAt };
  stores.relationship2[KEY] = { ...stores.distance2[KEY], relationship: "", commonAncestors: [] };
  await visitProfile(modified);
  expect(requestCount()).toBe(requests);
});

describe("when the API finds no relationship", () => {
  test("the main site is not asked again", async () => {
    await visitAndLookUp();
    expect(www.getRelationJSON).not.toHaveBeenCalled();
    expect(requestCount()).toBe(3);
    expect(stores.relationship2[KEY].relationship).toBe("");
  });

  test.each([
    ["the profile is hidden from the API", { status: "Profile for user2 not viewable.", path: [] }],
    ["the answer is empty", {}],
  ])("the main site is still asked when %s", async (_, answer) => {
    api.getConnections.mockImplementation(async (appId, keys, fields, { relation }) =>
      relation === 0 ? { pathLength: 13 } : answer
    );
    await visitAndLookUp();
    expect(www.getRelationJSON).toHaveBeenCalledTimes(1);
    expect(stores.relationship2[KEY].relationship).toBe("");
  });
});

describe("when there is nothing to show", () => {
  const noPath = () => api.getConnections.mockResolvedValue({});
  const serverDown = () =>
    [...Object.values(api), ...Object.values(www)].forEach((mock) => mock.mockRejectedValue(new Error("503")));

  const NONE = "No connection found between you and Ann. Click to try again.";
  const FAILED = "WikiTree didn't answer. Click to try again.";

  // [what happened, how to set it up, requests for the lookup, badge text, its tooltip]
  test.each([
    ["unconnected profile", () => api.getProfile.mockResolvedValue([{ Privacy: 60, Connected: 0 }]), 1, "–", NONE],
    ["private profile", () => api.getProfile.mockResolvedValue([{ Privacy: 20, Connected: 1 }]), 1, "–", NONE],
    ["no path", noPath, 5, "–", NONE],
    ["server down", serverDown, 1, "?°", FAILED],
    [
      "Connection Finder down",
      () => {
        noPath();
        www.getConnectionJSON.mockResolvedValue({ cfdown: 1 });
      },
      5,
      "?°",
      FAILED,
    ],
  ])("%s: the badge says so, and nothing is asked on the next visit", async (_, setUp, requests, text, tip) => {
    setUp();
    await visitAndLookUp();
    expect(requestCount()).toBe(requests);
    expect(badge().textContent).toBe(text);
    expect(badge().getAttribute("aria-label")).toBe(tip);
    await visitProfile();
    expect(requestCount()).toBe(requests);
    expect(badge().textContent).toBe("?°");
    await clickBadge();
    expect(requestCount()).toBe(2 * requests);
  });

  test("a refresh click that finds nothing says so, instead of leaving no badge", async () => {
    stores.distance2[KEY] = { theKey: KEY, id: PROFILE, userId: USER, distance: 20, profileModified: "2020-01-01" };
    await visitProfile();
    await clickBadge();
    expect(www.getConnectionJSON).toHaveBeenCalledTimes(1);
    expect(badge().textContent).toBe("–");
  });

  test("an older result stays on show while a failed refresh waits", async () => {
    const record = { theKey: KEY, id: PROFILE, userId: USER, distance: 20, profileModified: "2026-03-01" };
    stores.distance2[KEY] = record;
    stores.relationship2[KEY] = { ...record, relationship: "5th cousin", commonAncestors: [] };
    serverDown();
    await visitProfile("2026-12-01");
    const count = requestCount();
    await visitProfile("2026-12-01");
    expect(requestCount()).toBe(count);
    expect(document.querySelector(".distanceFromYou").textContent).toBe("20°");
    expect(document.querySelector(".yourRelationshipText").textContent).toContain("5th cousin");
  });
});
