import { WikiTreeAPI } from "../../core/API/WikiTreeAPI";
import { clearedSide } from "./nodeViews";
import { isPhotoName, newPhoto, photoAddresses, profilePhotos, readPhoto, readPhotoName, writePhoto } from "./photo";

const TEMPLATE = "{{Image|file=Smith-1.jpg\n|align=r\n|size=m\n|caption=John ''about'' 1880, by [[Lee-2|Ann Lee]]\n}}";
const LINK = "[[Image:Smith-1.jpg|thumb|right|250px|John [[Lee-2|Lee]]]]";

test("where WikiTree keeps a picture", () => {
  const [thumb, full] = photoAddresses("trtnik-2.jpg");
  expect(thumb).toBe("https://www.wikitree.com/photo.php/thumb/7/74/Trtnik-2.jpg/300px-Trtnik-2.jpg");
  expect(full).toBe("https://www.wikitree.com/photo.php/7/74/Trtnik-2.jpg");
  // Seen on WikiTree: a PDF is shown as a picture of its first page
  expect(photoAddresses("Will-3.pdf")).toEqual(["https://www.wikitree.com/photo.php/thumb/2/27/Will-3.pdf/300px-Will-3.png"]);
  expect(photoAddresses("Will-3.tiff")).toEqual([]);
});

test("reads both ways of writing a photo", () => {
  expect(readPhoto(TEMPLATE)).toEqual({ file: "Smith-1.jpg", side: "right", size: "m", caption: "John ''about'' 1880, by [[Lee-2|Ann Lee]]" });
  expect(readPhoto(LINK)).toEqual({ file: "Smith-1.jpg", side: "", size: "250", caption: "John [[Lee-2|Lee]]" });
  expect(readPhoto("[[File:A b.png]]")).toEqual({ file: "A b.png", side: "", size: "", caption: "" });
  // WikiTree puts it in the center, and makes it medium
  expect(readPhoto("{{Image|file=a.jpg}}")).toEqual({ file: "a.jpg", side: "center", size: "m", caption: "" });
});

test.each(["{{Image Table|file=a.jpg}}", "{{Image|a.jpg}}", "{{Image|file=a.jpg|size={{x}}}}", "[[Image:a.jpg]] and more", "{{Died Young}}"])("leaves %s alone", (raw) => {
  expect(readPhoto(raw)).toBe(null);
});

test("nothing changed is nothing written again", () => {
  for (const raw of [TEMPLATE, LINK, "[[ image : a.jpg | left ]]", "{{ Image | file = a.jpg }}"]) expect(writePhoto(raw, readPhoto(raw))).toBe(raw);
});

test("changes only what's changed", () => {
  expect(writePhoto(TEMPLATE, { side: "left", size: "300" })).toBe(TEMPLATE.replace("align=r", "align=l").replace("size=m", "size=300"));
  expect(writePhoto("{{Image|file=a.jpg}}", { file: "a.jpg", side: "center", size: "m", caption: "" })).toBe("{{Image|file=a.jpg}}");
  expect(readPhoto(writePhoto("{{Image|file=a.jpg}}", { side: "left" })).side).toBe("left");
  expect(writePhoto(TEMPLATE, { side: "", caption: "" })).toBe("{{Image|file=Smith-1.jpg\n|size=m\n}}");
  expect(writePhoto(LINK, { side: "", size: "", caption: "New" })).toBe("[[Image:Smith-1.jpg|thumb|right|New]]");
  expect(writePhoto("[[Image:a.jpg|Cap]]", { file: "b.png", size: "90" })).toBe("[[Image:b.png|90px|Cap]]");
  expect(writePhoto("[[Image:a.jpg|90px]]", { caption: "Cap" })).toBe("[[Image:a.jpg|90px|Cap]]");
  expect(writePhoto("[[Image:a.jpg|90px|Cap]]", { size: "50", caption: "Hat" })).toBe("[[Image:a.jpg|50px|Hat]]");
});

test("an [[Image:…]] that's given a side becomes an {{Image}}", () => {
  expect(writePhoto(LINK, { ...readPhoto(LINK), side: "right" })).toBe("{{Image|file=Smith-1.jpg\n|align=r\n|size=250\n|caption=John [[Lee-2|Lee]]\n}}");
  expect(writePhoto("[[File:a.jpg]]", { side: "center" })).toBe("{{Image|file=a.jpg\n|align=c\n}}");
  expect(writePhoto("[[Image:a.jpg|alt=A shop|link=Smith-1|Cap]]", { side: "left" })).toBe(
    "{{Image|file=a.jpg\n|align=l\n|label=A shop\n|link=https://www.wikitree.com/wiki/Smith-1\n|caption=Cap\n}}"
  );
});

test("a new one reads back the same", () => {
  const photo = { file: "Smith-1.jpg", side: "right", size: "m", caption: "John = Ann" };
  expect(newPhoto(photo)).toBe("{{Image|file=Smith-1.jpg\n|align=r\n|size=m\n|caption=John = Ann\n}}");
  expect(readPhoto(newPhoto(photo))).toEqual(photo);
  expect(newPhoto({ file: "a.jpg" })).toBe("{{Image|file=a.jpg\n}}");
});

test("the name, from whatever's pasted", () => {
  expect(readPhotoName(" https://www.wikitree.com/photo/jpg/Smith-1 ")).toBe("Smith-1.jpg");
  expect(readPhotoName("https://www.wikitree.com/photo.php/thumb/7/74/Trtnik-2.jpg/75px-Trtnik-2.jpg")).toBe("Trtnik-2.jpg");
  expect(readPhotoName("Image:Smith-1.jpg")).toBe("Smith-1.jpg");
  expect(readPhotoName(LINK)).toBe("Smith-1.jpg");
  expect(isPhotoName("Smith-1.jpg")).toBe(true);
  expect(isPhotoName("Smith-1")).toBe(false);
});

test("being refused isn't the same as having no photos", async () => {
  const ask = jest.spyOn(WikiTreeAPI, "postToAPI");
  ask.mockResolvedValueOnce([{ status: "Permission denied" }]);
  await expect(profilePhotos("Smith-1")).rejects.toThrow("Permission denied");
  ask.mockResolvedValueOnce([{ status: 0, photos: [{ ImageName: "a.jpg", Title: "A" }] }]);
  expect(await profilePhotos("Smith-1")).toEqual([{ file: "a.jpg", title: "A" }]);
  ask.mockRestore();
});

test("knows what ends the text beside a photo", () => {
  for (const raw of ['<br clear="all">', "<br clear=all />", '<br style="clear:both">', "{{Clear}}", '<div style="clear: both"></div>']) expect(clearedSide(raw)).toBe("both");
  expect(clearedSide('<br clear="left">')).toBe("left");
  for (const raw of ["<br>", "{{Clearwater}}", '<span title="clear=left">', "{{Image|file=a.jpg}}"]) expect(clearedSide(raw)).toBe("");
});
