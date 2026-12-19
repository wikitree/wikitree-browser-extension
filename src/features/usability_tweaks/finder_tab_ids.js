/*
The Find Connection and Find Relationship tabs are plain links, so the two WikiTree IDs are lost when
switching between them. This puts the IDs in the other tab's link. Each page names its parameters after its inputs.

It also covers the "also see Relationship Finder" link in the Connection Finder's form. WikiTree only puts the IDs in
that link when the page loads with them in the URL, not after a search with the Find Connection button.
*/
const FINDERS = [
  { title: "Special:Connection", action: "connect", ids: ["person1Name", "person2Name"] },
  { title: "Special:Relationship", action: "calculate", ids: ["person1_name", "person2_name"] },
];

function updateFinderTabLink(event) {
  const link = event.target.closest?.(".nav-tabs a[href], form a[href]");
  if (!link) {
    return;
  }
  const url = new URL(link.href, window.location.href);
  const title = url.searchParams.get("title") || decodeURIComponent(url.pathname).replace(/^\/wiki\//, "");
  const to = FINDERS.find((finder) => finder.title === title);
  const from = FINDERS.find((finder) => finder !== to);
  const input = to && document.getElementById(from.ids[0]);
  const isTab = Boolean(link.closest(".nav-tabs"));
  if (!input || (!isTab && !link.closest("form").contains(input))) {
    return;
  }

  const ids = from.ids
    .map((id, i) => [to.ids[i], document.getElementById(id)?.value.trim()])
    .filter(([, value]) => value);
  const params = ids.map(([name, value]) => `&${name}=${encodeURIComponent(value)}`).join("");
  // WikiTree's own version of the link in the form runs the search, so keep that. The tabs only fill in the boxes.
  const action = !isTab && ids.length === 2 ? `&action=${to.action}` : "";
  // The parameters only work with index.php; /wiki/Special:... ignores them.
  link.setAttribute("href", params ? `/index.php?title=${to.title}${action}${params}` : `/wiki/${to.title}`);
}

export function carryIdsBetweenFinderTabs() {
  // Not just click, so that the link is also right for middle-click, the context menu and the keyboard.
  ["pointerdown", "focusin", "click"].forEach((type) => document.addEventListener(type, updateFinderTabLink, true));
}
