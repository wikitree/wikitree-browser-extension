import { readTarget, similarIds } from "./linkTarget";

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
  ["#Biography", "#Biography"],
  ["Smith-1#Biography", "Smith-1#Biography"],
  ["Help:Sources#Inline-2", "Help:Sources#Inline-2"],
  ["Project:Italy", "Project:Italy"],
  ["help: Sources", "Help:Sources"],
  ["Space:1850-1900 (notes), part 2.", "Space:1850-1900 (notes), part 2."],
  ["Wikipedia:Ohio", "Wikipedia:Ohio"],
  ["Space:Notes 1.2", "Space:Notes 1.2"],
  ["wikitree.com/wiki/Smith-1", "Smith-1"],
  ["www.wikitree.com/wiki/Space:My_Page", "Space:My Page"],
  ["https://www.wikitree.com/wiki/Smith-1", "Smith-1"],
])("%s is on WikiTree", (typed, target) => expect(readTarget(typed)).toEqual({ target, external: false }));

test.each([
  ["Category:Foo", ":Category:Foo"],
  [":Category:Foo", ":Category:Foo"],
  ["[[category: Foo, Ohio]]", ":Category:Foo, Ohio"],
  ["https://www.wikitree.com/wiki/Category:Foo_Bar", ":Category:Foo Bar"],
  ["Image:Smith-1.jpg", ":Image:Smith-1.jpg"],
])("%s is a link to the page, and doesn't put the profile in it", (typed, target) => expect(readTarget(typed)).toEqual({ target, external: false }));

test.each([
  ["[Hooper-5345", "Hooper-5345"],
  ["[[Hooper-5345|Grace]]", "Hooper-5345"],
  ["(Hooper-5345),", "Hooper-5345"],
  ["“Hooper-5345”.", "Hooper-5345"],
  ["'Hooper-5345'", "Hooper-5345"],
  ["Hooper – 5345", "Hooper-5345"],
  ["Hooper--5345", "Hooper-5345"],
  ["'t Hart-1", "'t Hart-1"],
  ["O'Brien-10", "O'Brien-10"],
  ["O’Brien-10", "O’Brien-10"],
  ["St. Clair-10", "St. Clair-10"],
  ["Smith-Jones-3", "Smith-Jones-3"],
  ["Van_der_Berg-12", "Van_der_Berg-12"],
  ["Müller-1", "Müller-1"],
  ["Mu\u0308ller-1", "Mu\u0308ller-1"],
  ["Иванов-7", "Иванов-7"],
  ["山田-2", "山田-2"],
  ["\u200fכהן-12\u200e", "כהן-12"],
  ["[حسن-4]", "حسن-4"],
  ["नेहरू-1", "नेहरू-1"],
])("%s is the ID %s", (typed, target) => expect(readTarget(typed)).toEqual({ target, external: false }));

test.each([
  ["Hoo[per-5345", "["],
  ["Hooper, Grace-5345", ","],
  ["Hooper2-5345", "number"],
  ["5345-Hooper-1", "number"],
  ["Hooper٣-1", "number"],
])("%s isn't an ID", (typed, problem) => expect(readTarget(typed).problem).toContain(problem));

test("a page needs a name", () => expect(readTarget("Space:").problem).toContain("Space:"));

test.each([
  ["[https://example.com/a-1 words]", "https://example.com/a-1"],
  ["<https://example.com/a_(b)>", "https://example.com/a_(b)"],
  ["https://example.com/John-Smith2-1", "https://example.com/John-Smith2-1"],
])("%s is the website in it", (typed, target) => expect(readTarget(typed)).toEqual({ target, external: true }));

test("a name to search for stays as it is", () => {
  for (const name of ["John Smith 1850", "Jean-Paul Martin", "John (Jack) Smith"]) expect(readTarget(name)).toEqual({ target: name, external: false });
});

test.each([
  ["`Beacall-123", "Beacall-123"],
  ["O`Brien-10", "O'Brien-10"],
  ["O'Brien-10", "O’Brien-10"],
  ["Hoo[per-5345", "Hooper-5345"],
  ["Hooper2-5345", "Hooper-5345"],
])("%s may be %s", (wrong, right) => {
  expect(similarIds(wrong)).toContain(right);
  expect(similarIds(wrong)).not.toContain(wrong);
});

test("an ID with nothing odd in it isn't like another", () => expect(similarIds("Smith-1")).toEqual([]));
