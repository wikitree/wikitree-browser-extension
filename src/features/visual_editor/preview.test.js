/* eslint-env jest */
import { readPreview } from "./preview";

const HTML = `<head/><div class="body-text"><h2 id="Sources">Sources</h2><p onclick="x()">Hi<sup id="_ref-0"><a href="#_note-0">[1]</a></sup>
<a href="/wiki/Smith-1">John Smith</a> <a href="javascript:x()">bad</a></p><script>x()</script><ol><li id="_note-0">Census</li></ol></div>`;

test("nothing in the preview runs or repeats the page's ids", () => {
  const page = readPreview(HTML);
  expect(page.querySelector("script, [id], [onclick], [href^='javascript']")).toBeNull();
  expect(page.textContent).toContain("Census");
});

test("links open in a new tab, and links to sources stay in the preview", () => {
  const page = readPreview(HTML);
  expect(page.querySelector("a[href='/wiki/Smith-1']").target).toBe("_blank");
  const note = page.querySelector("li");
  note.scrollIntoView = jest.fn();
  const click = new MouseEvent("click", { bubbles: true, cancelable: true });
  page.querySelector("a[href='#_note-0']").dispatchEvent(click);
  expect(click.defaultPrevented).toBe(true);
  expect(note.scrollIntoView).toHaveBeenCalled();
});
