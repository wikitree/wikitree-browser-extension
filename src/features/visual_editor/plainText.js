/* Wikitext as plain text, for tooltips, lists and labels. */
export function getInlineText(wikitext) {
  return wikitext
    .replace(/<!--[\s\S]*?-->|<ref[^<>]*\/>|<ref[\s\S]*?<\/ref\s*>/gi, "")
    // Tables: just the words in the cells
    .replace(/^\s*\{\|.*$|^\s*\|\}|^\s*\|-.*$/gm, "")
    .replace(/^\s*(?:\|\+?|!)|\|\||!!/gm, " ")
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<\/?[a-z][^<>]*>/gi, "")
    .replace(/\[\[(?:[^[\]|]*\|)?([^[\]]*)\]\]/g, "$1")
    .replace(/\[(?:https?:)?\/\/\S+\s+([^\]]*)\]/gi, "$1")
    .replace(/\{\{\s*([^{}|]*)\|?([^{}|]*)[^{}]*\}\}/g, (whole, name, value) => `${name.trim()} ${value.trim()}`.trim())
    .replace(/'{2,}/g, "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/\s+/g, " ")
    .trim();
}
