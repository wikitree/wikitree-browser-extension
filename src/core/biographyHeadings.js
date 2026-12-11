/*
The Biography heading in the languages WikiTree profiles are written in (2026-12-11).

Profiles written in another language often use their own word for "== Biography ==". Bio Check
(features/bioCheck/SourceRules.js) and the easter egg each kept a partial list; this one has both, and the
everyday word for "biography" in the other languages WikiTree profiles are written in. Lower case;
compare with isBiographyHeading, which ignores case and spaces at the ends.

No imports and no side effects, so anything (tests included) can use it.
*/

export const BIOGRAPHY_HEADINGS = [
  // English
  "biography",
  // German, French
  "biographie",
  // Dutch, Afrikaans, Romanian
  "biografie",
  "levensschets",
  "levensloop",
  "lewensbeskrywing",
  // Italian, Portuguese, Polish, Catalan
  "biografia",
  // Spanish
  "biografía",
  // Swedish, Norwegian, Danish
  "biografi",
  "levnadsbeskrivning",
  // Finnish
  "elämäntarina",
  "elämäkerta",
  // Estonian
  "biograafia",
  // Icelandic
  "æviskrá",
  "ævisaga",
  // Slovenian, Croatian, Serbian, Bosnian, Lithuanian
  "biografija",
  "biografijo",
  "životopis",
  // Latvian
  "biogrāfija",
  // Czech, Slovak
  "životopis",
  // Hungarian
  "életrajz",
  // Welsh
  "bywgraffiad",
  // Irish
  "beathaisnéis",
  // Greek
  "βιογραφία",
  // Russian, Bulgarian, Ukrainian
  "биография",
  "биографија",
  "біографія",
].filter((heading, i, all) => all.indexOf(heading) === i);

/** Whether a heading's text (without the = signs) is the Biography heading, in any of those languages. */
export function isBiographyHeading(text) {
  return BIOGRAPHY_HEADINGS.includes((text || "").trim().toLowerCase());
}
