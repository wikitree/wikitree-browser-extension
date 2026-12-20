jest.mock("./common", () => ({ getUserNumId: () => 1 }));
jest.mock("./API/WikiTreeAPI", () => ({ WikiTreeAPI: {} }));

import { WikiTreeAPI } from "./API/WikiTreeAPI";
import { addLoginButton, clientLoginUrl } from "./loginButton";

const thanksPage = "https://www.wikitree.com/index.php?title=Special:Thanks&action=feed&who=19076274";

describe("clientLoginUrl", () => {
  test("keeps action=clientLogin when the return page has its own action", () => {
    const url = new URL(clientLoginUrl({ appId: "haunted_tree" }, thanksPage));
    expect(url.searchParams.getAll("action")).toEqual(["clientLogin"]);
    expect(url.searchParams.get("appId")).toBe("haunted_tree");
    expect(url.searchParams.get("returnURL")).toBe(thanksPage);
    expect(url.searchParams.has("who")).toBe(false);
  });

  test("returns to the page as it was, without encoding it twice", () => {
    const page = "https://www.wikitree.com/index.php?title=Special%3AEditPerson&u=12345";
    expect(new URL(clientLoginUrl({ appId: "x" }, page)).searchParams.get("returnURL")).toBe(page);
  });

  test("leaves out the #fragment, where the authcode would end up", () => {
    const url = new URL(clientLoginUrl({ appId: "x" }, "https://www.wikitree.com/wiki/Beacall-9#Biography"));
    expect(url.searchParams.get("returnURL")).toBe("https://www.wikitree.com/wiki/Beacall-9");
  });

  test("builds the logout address too", () => {
    const url = new URL(clientLoginUrl({ doLogout: 1 }, thanksPage));
    expect(url.searchParams.get("action")).toBe("clientLogin");
    expect(url.searchParams.get("doLogout")).toBe("1");
    expect(url.searchParams.get("returnURL")).toBe(thanksPage);
  });
});

describe("addLoginButton", () => {
  const options = { appId: "WBE_api_login_button", btnId: "testLoginBtn", btnTitle: "Log in" };
  const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

  beforeEach(() => {
    document.body.innerHTML = `<div id="box"></div>`;
    WikiTreeAPI.isLoggedIntoAPI = jest.fn(async () => false);
  });

  test("uses a remembered answer without asking the API", async () => {
    WikiTreeAPI.getRememberedApiLoginStatus = () => true;
    await addLoginButton({ ...options, btnContainer: document.getElementById("box") });
    await flush();
    expect(WikiTreeAPI.isLoggedIntoAPI).not.toHaveBeenCalled();
    expect(document.getElementById("testLoginBtn")).toBeNull();
  });

  test("shows the button for a remembered logged-out answer", async () => {
    WikiTreeAPI.getRememberedApiLoginStatus = () => false;
    await addLoginButton({ ...options, btnContainer: document.getElementById("box") });
    await flush();
    expect(WikiTreeAPI.isLoggedIntoAPI).not.toHaveBeenCalled();
    expect(document.getElementById("testLoginBtn")).not.toBeNull();
  });

  test("asks the API when nothing recent is remembered", async () => {
    WikiTreeAPI.getRememberedApiLoginStatus = () => undefined;
    await addLoginButton({ ...options, btnContainer: document.getElementById("box") });
    await flush();
    expect(WikiTreeAPI.isLoggedIntoAPI).toHaveBeenCalledWith(1, "WBE_api_login_button");
    expect(document.getElementById("testLoginBtn")).not.toBeNull();
  });
});
