import { readTarget } from "./linkTarget";

test.each([
  ["google.com", "https://google.com"],
  [" Google.com ", "https://Google.com"],
  ["www.google.com", "https://www.google.com"],
  ["example.co.uk/a/page?x=1#here", "https://example.co.uk/a/page?x=1#here"],
  ["localhost.test:8080/x", "https://localhost.test:8080/x"],
  ["http://example.com", "http://example.com"],
])("%s is a website", (typed, target) => expect(readTarget(typed)).toEqual({ target, external: true }));

test.each([
  ["Smith-1", "Smith-1"],
  ["John Smith", "John Smith"],
  ["J.Smith", "J.Smith"],
  ["J. Smith", "J. Smith"],
  ["St.Louis", "St.Louis"],
  ["Category:Foo", "Category:Foo"],
  ["Space:Notes 1.2", "Space:Notes 1.2"],
  ["wikitree.com/wiki/Smith-1", "Smith-1"],
  ["www.wikitree.com/wiki/Space:My_Page", "Space:My Page"],
  ["https://www.wikitree.com/wiki/Smith-1", "Smith-1"],
])("%s is on WikiTree", (typed, target) => expect(readTarget(typed)).toEqual({ target, external: false }));
