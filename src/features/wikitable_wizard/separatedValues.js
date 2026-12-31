// Rows of values with something between them that quotes can protect, as spreadsheets write them:
// "Boston, Massachusetts","Ann ""Annie"" Smith". Quotes that aren't around a whole value are just text.
export function parseSeparatedValues(data, delimiter) {
  const text = data.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").replace(/\n+$/, "");
  const rows = [[]];
  for (let at = 0; at <= text.length; ) {
    const quoted = text.slice(at).match(/^"((?:[^"]|"")*)"/);
    const after = quoted && text[at + quoted[0].length];
    let value;
    if (quoted && (after === undefined || after === delimiter || after === "\n")) {
      value = quoted[1].replace(/""/g, '"').replace(/\n/g, "<br>");
      at += quoted[0].length;
    } else {
      let end = at;
      while (end < text.length && text[end] !== delimiter && text[end] !== "\n") end++;
      value = text.slice(at, end);
      at = end;
    }
    rows[rows.length - 1].push(value.trim());
    if (text[at] === "\n") rows.push([]);
    at++;
  }
  return rows;
}
