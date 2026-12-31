import { messageAt, readMessage, splitAutoBio } from "./autoBioText";
import { readWikitext } from "./converter";

const MESSAGE =
  "\n<!-- \n --- WikiTree Browser Extension Auto Bio --- \nNEXT: \n1. Edit the new biography (above).\n2. Delete this message and the old biography (below) by clicking the 'Delete Old Bio' button (above).\nThank you.\n\nNotes:\n* Changed Leeds, England to Leeds, England, United Kingdom.\n* Another.\n-->\n";

test("the new biography, the message and the old biography are told apart", () => {
  const text = `<!-- mine -->\n== Biography ==\nNew.\n${MESSAGE}Old text.\n<!-- also mine -->\n`;
  const { newBio, message, oldBio } = splitAutoBio(text);
  expect(newBio).toBe("<!-- mine -->\n== Biography ==\nNew.\n\n");
  expect(oldBio).toBe("Old text.\n<!-- also mine -->\n");
  expect(newBio + message + oldBio).toBe(text);
  expect(splitAutoBio(oldBio)).toBe(null);
});

test("the message's steps and notes", () => {
  const { steps, notes } = readMessage(MESSAGE);
  expect(steps).toHaveLength(2);
  expect(notes).toEqual(["Changed Leeds, England to Leeds, England, United Kingdom.", "Another."]);
  expect(readMessage("<!-- \nNEXT: \n1. One\n-->").notes).toEqual([]);
});

test.each(["Old text.", "== Biography ==\nOld.", "[[Category:A]]\n{{Died Young}}\n* list", ""])("the message is a block of its own above %j", (old) => {
  const { doc, exact } = readWikitext(`== Biography ==\nNew.\n${MESSAGE}${old}`);
  expect(exact).toBe(true);
  expect(messageAt(doc)).toBeGreaterThan(0);
});
