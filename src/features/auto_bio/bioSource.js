/*
The old biography that Auto Bio works from. Usually it's the edit box, but the Visual Editor gives it its own text,
which isn't in the box yet.
*/
let given = null;

/** Auto Bio reads this text instead of the box, until it's called with null. */
export function useBioText(text) {
  given = text;
}

export const isBioGiven = () => given !== null;

export function currentBioText() {
  return given ?? document.getElementById("wpTextbox1")?.value;
}
