This feature shows the distance (degrees) and relationship between the logged-in user and the profile being viewed.

## How it works

1. **Primary path (modern API)**

   - Calls `WikiTreeAPI.getConnections(..., { relation: 2 })`.
   - If a valid path is returned, it derives:
     - `distance` from path length,
     - relationship text from path analysis,
     - common ancestor entries from the path.

- It may enrich common ancestors with a second MRCA:
  - `getRelatives(getParents)` on the MRCA's child on each side of the path (user's line and profile's line); a parent both children share is a common ancestor at the same distance, so no extra `getConnections` call is needed. A parent of only one side (half relation) is left out, and the MRCA's spouse is never assumed.
  - Only if either child is hidden (privacy) does it fall back to `getConnections(..., { relation: 2, ignoreIds: [firstMrcaId] })`, accepting the result only when the returned path matches the first path except at the MRCA node.

2. **Fallback path (legacy endpoint)**
   - If modern `getConnections` answers `status: "No connection found."` with no path, that is trusted and the
     relationship is cached as `""` (`isApiNoRelationship`). The API's search goes through private profiles too (it
     returns them with no name), so the legacy endpoint would only repeat the answer. This saves a main-site request
     for most profiles a member visits.
   - Any other answer with no usable path (e.g. `"Profile for user2 not viewable."`, an empty reply) calls:
     - `getRelationJSON("DistanceAndRelationship_Relationship", userID, profileID)`.

- The legacy HTML parsing lives in `legacyRelationshipParser.js` (`deriveRelationshipFromLegacyDoc`), which is pure
  DOM/string logic covered by `legacyRelationshipParser.test.js`.
- The fallback then uses the **stable parser behavior** with safety guards:
  - parses `h3` text first (preferred source of direct relationship),
  - strips WikiTree's trailing certainty from the `h3` first (`Grandson (Confident)`, `... are siblings (DNA Confirmed)`),
  - if `h3` is generic (e.g. `Grandson`), derives from explicit `This makes ... the <rel> of ...` text. The generic
    `h3` is the descendant's label whichever way round the two people are, so it is never used directly. The subject
    of "This makes" is the person linked in the last numbered trail line; when that WT ID is the user's or the
    profile's, it decides the orientation (names can be private or shared),
  - uses `bold` / `ancestor_1` legacy patterns when needed,
  - orients the parsed relationship to the **profile perspective** by checking whether the logged-in user name
    (from `#userData[data-mcolloquialname]`) is sentence subject or object,
  - inverts only when needed (e.g. `Ian is the grandson of X` => profile shown as grandparent,
    with gender-aware `grandfather`/`grandmother`),
  - preserves headline relations like sibling/cousin/nephew where applicable,
  - uses legacy `commonAncestors` if present.
- The late link/name heuristic overrides (h3 parent-link, `ancestor_1` user-link, user-subject) are last resorts:
  - they are skipped entirely when the relationship was already deterministically oriented from an explicit
    "X is the ... of Y" or "This makes ..." sentence,
  - a link is treated as the logged-in user only when its WT ID matches the user's WT ID — a name match alone is
    not enough, because relatives often share the user's first name (e.g. a father named after the son),
  - the `ancestor_1` override applies only to single-step paths; in longer paths `ancestor_1` relates the user to
    their parent, not the profile to the user.
- Aunt/uncle and niece/nephew labels get a final, name-independent check (`orientAvuncularByPathLengths`): the
  headline always names the younger person first and uses preferred names, which need not match the profile's
  first-name field or the viewer's stored name. Whoever is further from the common ancestor in legacy
  `commonAncestors` (`path1Length` = viewer, `path2Length` = profile) is the niece/nephew. Other labels, and
  results without decisive path lengths, are left as derived.
- Legacy `commonAncestors` path lengths are normalized via `reducePathLength` for compatibility with extension-side relationship rendering.
- If modern distance is unavailable in fallback cases, distance is estimated from the resolved relationship text
  (and then cached/rendered), so privacy-only fallback pages can still show a degree badge.

## Caching

- Distance cache: IndexedDB `ConnectionFinderWTE` / `distance2`.
- Relationship cache: IndexedDB `RelationshipFinderWTE` / `relationship2`.
- Cache key: `distRelDbKeyFor(profileID, userID)`.
- A profile with no cached distance is not looked up automatically: it shows what can be worked out from its family, or
  else a `?°` badge, and is looked up when the
  member clicks it (see UI behavior). These are among the heaviest queries on the API server, and the feature is on
  by default.
- Cached results do not expire with age, to keep load off the API server. They are fetched again only when:
  - the profile's "Last modified" date (read from the page, so no request) is later than the one saved with the result
    (`profileModified`), or
  - the member clicks the distance or relationship.
- Changes to other people along the path don't alter that date, so they only show up after a click. The date has no
  time, so a second edit on the same day isn't noticed either.
- A successful lookup that found no relationship is cached as `""`.
- When a background lookup (an edited profile, or a missing relationship record) gives nothing to show, it is not
  repeated on every visit. `retryAfter` on the record says when to try again:
  - 24 hours for an unconnected or private profile, or no path (`NO_RESULT_RETRY_MS`),
  - 1 hour after a server error (`FAILED_RETRY_MS`). Any older result is kept and shown meanwhile.
  - Editing the profile ends the wait (`triedModified` holds its "Last modified" date at the time).
- The feature's API calls (appId `WBE_distance_and_relationship`) are not retried by `postToAPI` when the server
  answers 429/5xx (`WikiTreeAPI.disableRetriesFor`), so an overloaded server gets one request, not three. The
  1-hour wait above takes over.

## UI behavior

- Shows distance badge (e.g. `1°`) near the profile heading.
- With no cached distance, and none that can be worked out, it shows a placeholder badge instead (`showPlaceholderBadge`, class `distancePlaceholder`):
  the same circle, grey with a dashed border, turning green on hover or keyboard focus.
  - `?°` (`distance-unknown`): not looked up yet. Click, or Enter/Space, to look up the distance and relationship.
  - `…` (`distance-loading`, pulsing): looking up. Replaced by the usual badge when a distance is found.
  - `–` (`distance-none`): no connection found (unconnected or private profile, or no path).
  - `?°` (`distance-failed`): WikiTree didn't answer.
  - Both of the last two can be clicked to try again. The tooltip and `aria-label` say what each means.
- No badge at all when no connection is possible (`showPlaceholderBadgeIfConnectable`): a member connected to the main
  tree can't be connected to a profile that isn't, and the other way round. Two unconnected profiles may be on the
  same separate branch, so they do get a `?°`.
  - A profile created in the last 3 days (`isNewProfile`, from "Created …" in the page's `#Edits`) also gets a `?°`.
    WikiTree can take a day to add the featured connections, so their absence says nothing yet. No request.
  - When the page has no featured connections but a lookup is made anyway, `Connected` = 0 doesn't stop it.
  - The profile: `isPageProfileConnected` reads the page. Connected profiles list featured connections ("… degrees
    from George Washington"); unconnected ones don't (the same check as Connector Image). No request.
  - The member: kept in `localStorage` as `wbeDistRelUserConnected:<WT ID>` = `{ connected, checkedAt }`. Recorded
    as connected for free when a distance to a connected profile is shown, or their own profile shows featured
    connections. Otherwise `getProfile(user, "Connected")` is asked: once for a connected member, at most daily for
    an unconnected one (`UNCONNECTED_RECHECK_MS`), so that we notice when they connect. If it can't say, the badge is
    offered.
- **Worked out from the family** (`familyInference.js`, `showDistanceFromFamily`). Whenever no looked-up distance is
  saved, and before falling back to `?°`, the family members on the page (parents, siblings, spouses, children, the
  Ancestors tab, and the Descendants tab if it has loaded) are looked for in the saved distances and relationships, and
  in the degrees saved by CC7 Changes (`CC7Database`, read only). No requests.
  - The distance is the shortest found: each member's distance plus the steps to them. It is certain when all the
    close family are known, or a known member rules out anything shorter, or it follows a bloodline that is the
    shortest way. Otherwise it is an upper limit: the father of someone at 20° may be at 21°, or at 19° if the way to
    them goes through him. The badge looks the same either way, so as not to confuse people; the tooltip says who it
    came from, and a click checks it.
  - The relationship is given only when it is certain: the father of a 4th great-grandfather is a 5th
    great-grandfather, but a cousin's father may be an uncle by marriage. He isn't if one of the
    common ancestors saved for the cousin is in his Ancestors tab (`stepsThroughCommonAncestors`), or is him. The closest
    relationship found is used. If none is certain, only the distance is shown.
  - Both are saved with `source: "family"`, so that other profiles can be worked out from this one. An upper limit is
    saved as `atMost`, not `distance`, so the tables that list distances leave it out. They are worked out again on each
    visit, getting better as more of the family is known. A lookup replaces them, but one that finds nothing doesn't.
  - It works as soon as a profile is created, and with the lists rebuilt by Change Family Lists.
- A refresh click that finds no distance also ends on `–` or `?°`, rather than leaving no badge.
- Shows relationship box (`Your cousin`, `Your daughter`, etc.) and common ancestor lines when available.
- Common ancestor lines are grouped by couple (`sortCommonAncestorsByCouple`): ancestors the same number of steps
  from both people are kept next to each other, closest couple first, father before mother. The `More` button
  therefore reveals whole couples rather than one member of each.
- Clicking distance or relationship triggers refresh.
- The `showRelationship` option (default on) hides the relationship box. The relationship is still computed,
  cached and rendered, but with the `relationshipHidden` class (`display: none`), because Change Family Lists reads
  the box's text to decide whether the profile's parents are the user's ancestors.

## Testing as another member

Append URL parameters to any profile page to compute distance/relationship as if logged in as someone else:

```
https://www.wikitree.com/wiki/Combs-1234?wbe_test_as=Combs-9000&wbe_test_as_name=Major
```

- `wbe_test_as` — WT ID of the member to impersonate.
- `wbe_test_as_name` — their colloquial (preferred first) name, used by the legacy parser's name matching;
  fetched from the API (`RealName`/`FirstName`) if omitted.

While impersonating, cached records are neither read nor written, so test runs never pollute the real
user's cache. Results still depend on what the _logged-in_ session is allowed to see (private data stays private).
The `testAs` constant in `distanceAndRelationship.js` still works as a code-level alternative.

## Debug logs

Useful console logs include:

- `[WBE dist-rel] getConnections (relation=2) response:`
- `[WBE dist-rel] No path from getConnections; invoking legacy fallback`
- `[WBE dist-rel] getRelationJSON fallback response:`
- `[WBE dist-rel] legacy firstPText:`
- `[WBE dist-rel] legacy commonAncestors raw:` / `normalized:`
- `[WBE dist-rel] derived relationshipText from legacy:`
- `[WBE dist-rel] estimated distance from legacy relationship:`

## Notes

- `getConnections` remains the primary source of truth.
- Fallback is intentionally conservative for privacy-blocked cases and now includes orientation + inversion safeguards.
