/* The user's abbreviations, for features that put the text in themselves, such as the Visual Editor. */

let lookUp = null;

/** Called by Text Expander, when it's on. find(abbreviation) gives {text, cursorOffset, hasPlaceholder} or null. */
export const setExpansions = (find) => (lookUp = find);

/** What an abbreviation stands for, as {text, cursorOffset, hasPlaceholder}, or null. Always null when Text Expander is off. */
export const findExpansion = (abbreviation) => (abbreviation && lookUp?.(abbreviation)) || null;
