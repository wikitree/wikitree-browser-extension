/*
What the visual editor points out as people write. findIssues only reads the document: whether profiles exist is
looked up elsewhere (see profileLookup.js) and passed in.

An issue is {id, level: "error" | "warning" | "tip", message, from, to, fix}. from and to are null when it's about
the biography as a whole. help is a page about it, {label, page}. fix is {label, type, …}, which fixIssue in visual_editor.js carries out.
*/
import { isBiographyHeading, isSourcesHeading } from "../../core/biographyHeadings";
import { apostrophesFor, readWikitext, rawWithApostrophes } from "./converter";
import { similarIds } from "./linkTarget";
import { collectSources } from "./sources";

const PROFILE_ID = /^[^\s:|#[\]<>{}/][^:|#[\]<>{}/]*-\d+$/;
const NEEDS_NO_CLOSE = new Set(["p", "li", "dd", "dt", "hr", "br", "td", "th", "tr"]);

/** The WikiTree ID that a link's target is, written the usual way, or "". */
export function profileIdOf(target) {
  const id = target.trim().replace(/_/g, " ");
  return PROFILE_ID.test(id) ? id.charAt(0).toUpperCase() + id.slice(1) : "";
}

/** The WikiTree IDs that may have been meant by one that has no profile. */
export const similarProfiles = (wrongId) => [...new Set(similarIds(wrongId).map(profileIdOf))].filter((id) => id && id !== wrongId);

const insideCache = new Map();

/** The links in a source, which the editor's document holds as wikitext. */
function linksInside(raw) {
  if (!insideCache.has(raw)) {
    if (insideCache.size > 2000) insideCache.clear();
    const links = [];
    const content = raw.replace(/^<ref[^<>]*>/i, "").replace(/<\/ref\s*>$/i, "");
    eachLink(readWikitext(content).doc, (mark, from, to, text) => links.push({ mark, text }));
    insideCache.set(raw, links);
  }
  return insideCache.get(raw);
}

function eachLink(doc, visit) {
  doc.descendants((parent, parentPos) => {
    if (!parent.isTextblock) return;
    let open = null;
    parent.forEach((node, offset) => {
      const mark = node.marks.find((other) => other.type.name === "link");
      const from = parentPos + 1 + offset;
      if (open && mark?.eq(open.mark)) {
        open.to = from + node.nodeSize;
        open.text += node.text || "";
        return;
      }
      if (open) visit(open.mark, open.from, open.to, open.text);
      open = mark ? { mark, from, to: from + node.nodeSize, text: node.text || "" } : null;
    });
    if (open) visit(open.mark, open.from, open.to, open.text);
  });
}

/** Calls visit(mark, from, to, inSource) for each link, in the text and in sources. */
export function eachLinkEverywhere(doc, visit) {
  eachLink(doc, (mark, from, to, text) => visit(mark, from, to, false, text));
  doc.descendants((node, pos) => {
    if (node.attrs.kind === "ref") {
      linksInside(node.attrs.raw).forEach(({ mark, text }) => visit(mark, pos, pos + node.nodeSize, true, text));
    }
  });
}

/** Every WikiTree ID the document links to. */
export function linkedProfiles(doc) {
  const ids = new Set();
  eachLinkEverywhere(doc, (mark) => {
    const id = !mark.attrs.external && profileIdOf(mark.attrs.target);
    if (id) ids.add(id);
  });
  return [...ids];
}

function checkLink({ target, external }, profiles, text) {
  if (external) {
    const own = target.match(/^https?:\/\/(?:www\.)?wikitree\.com\/wiki\/([^/?#:]+-\d+)$/i);
    if (own) {
      let id = own[1];
      try {
        id = decodeURIComponent(id);
      } catch {
        // Left as it is
      }
      id = id.replace(/_/g, " ");
      return { level: "tip", message: `This goes to ${id} as a web address. A profile link is better.`, fix: { label: "Make it a profile link", type: "target", target: id } };
    }
    if (/^https?:\/\/https?:?\/\//i.test(target)) {
      return { level: "error", message: "This web address starts with http twice.", fix: { label: "Fix it", type: "target", external: true, target: target.replace(/^https?:\/\/(https?):?\/\//i, "$1://") } };
    }
    if (target.includes("|")) {
      return { level: "error", message: "This web address has a | in it, which breaks the link. It needs a space there." };
    }
    if (/^https?:\/\//i.test(target) && !/^https?:\/\/(?:[^\s/@]+@)?[^\s/.]+(?:\.[^\s/.]+)+/i.test(target)) {
      return { level: "error", message: `“${target}” isn't a complete web address.` };
    }
    return null;
  }
  if (/^\s*(?:https?:)?\/\//i.test(target)) {
    return { level: "error", message: "A web address is in a link meant for WikiTree pages.", fix: { label: "Make it a web link", type: "target", external: true, target: target.trim() } };
  }
  const id = profileIdOf(target);
  if (id) {
    const profile = profiles.get(id);
    if (profile?.status === "missing") {
      const right = similarProfiles(id).map((other) => profiles.get(other)?.name).find(Boolean);
      return {
        level: "error",
        message: `There's no profile ${id}.${right ? ` Did you mean ${right}?` : ""}`,
        fix: right ? { label: `Change it to ${right}`, type: "target", target: right, text: text === target ? right : null } : null,
      };
    }
    if (profile?.status === "moved" && profile.name) {
      return {
        level: "warning",
        message: `${id} has been merged into ${profile.name}.`,
        fix: { label: `Link to ${profile.name}`, type: "target", target: profile.name, text: text === target ? profile.name : null },
      };
    }
    return null;
  }
  const bare = target.trim().replace(/^:/, "");
  if (!/[:#/]/.test(bare) && /\d/.test(bare)) {
    const guess = bare.replace(/^(.*?\D)\s*[-–—_ ]\s*(\d+)$/, "$1-$2");
    const fixable = guess !== bare && profileIdOf(guess);
    return {
      level: "error",
      message: `“${bare}” isn't a WikiTree ID.`,
      fix: fixable ? { label: `Change it to ${fixable}`, type: "target", target: fixable, text: text === target ? fixable : null } : null,
    };
  }
  if (!/[:#/]/.test(bare)) return { level: "warning", message: `“${bare}” isn't a WikiTree ID, so this link goes nowhere.` };
  return null;
}

function checkSources(sources, add) {
  const same = new Map();
  for (const source of sources.list) {
    const [first] = source.uses;
    const place = [first.pos, first.pos + 1];
    if (!source.contents.length) {
      if (source.name) add("error", `Source “${source.name}” is used, but its text isn't here.`, ...place);
      else add("error", "This source is empty.", ...place, { label: "Remove it", type: "remove" });
      continue;
    }
    if (new Set(source.contents).size > 1) {
      add("error", `Two different sources have the name “${source.name}”. WikiTree shows only one of them.`, ...place);
    }
    const key = `${source.group}|${source.content.trim().replace(/\s+/g, " ")}`;
    if (!same.has(key)) same.set(key, []);
    same.get(key).push(source);
  }
  for (const group of same.values()) {
    if (group.length < 2) continue;
    const uses = group.flatMap((source) => source.uses);
    const count = group.length === 2 ? "twice" : `${group.length} times`;
    const later = group[1].uses[0];
    // Only when all of them can be changed here, and at most one already has a name
    const canJoin = uses.every((use) => !use.hidden) && group.filter((source) => source.name).length <= 1;
    const fix = canJoin ? { label: "Combine them", type: "combine", content: group[0].content } : null;
    add("tip", `The same source is written out ${count}. It can be one source, used more than once.`, later.pos, later.pos + 1, fix);
  }
}

function checkTags(doc, add) {
  const open = [];
  doc.descendants((node, pos) => {
    const { kind, raw } = node.attrs;
    const place = [pos, pos + node.nodeSize];
    if (kind === "quote") add("warning", "The bold or italics here are never closed on this line.", ...place, { label: "Remove the marks", type: "remove" });
    if (kind === "unclosed" && /^<(?:ref|!)/i.test(raw)) {
      const what = raw === "<!--" ? "hidden note" : "source";
      add("warning", `This ${what} isn't closed yet, so what's after it on the line is part of it.`, ...place, { label: "Remove it", type: "remove" });
    }
    if (kind === "tag") {
      const [, closing, name] = raw.match(/^<(\/?)([a-z0-9]+)/i) || [];
      const tag = (name || "").toLowerCase();
      if (!tag || NEEDS_NO_CLOSE.has(tag) || (/\/>$/.test(raw) && tag !== "ref")) return;
      if (!closing) {
        open.push({ tag, place });
        return;
      }
      const at = open.map((other) => other.tag).lastIndexOf(tag);
      if (at === -1) add("warning", `There's a ${raw} here with nothing for it to close.`, ...place, { label: "Remove it", type: "remove" });
      else open.splice(at, 1);
    }
    if (node.isText) {
      for (const [mark, name] of [["{{", "template"], ["[[", "link"]]) {
        const at = node.text.indexOf(mark);
        if (at !== -1) add("error", `A ${name} is opened here with ${mark} but never closed.`, pos + at, pos + at + 2);
      }
      const ref = node.text.match(/<\/?ref\b[^<>]*>?/i);
      if (ref) add("error", `There's a ${ref[0]} here that isn't part of a source.`, pos + ref.index, pos + ref.index + ref[0].length);
      const web = node.text.match(/\[(?:www\.)[^\s\]]+/i);
      if (web) add("error", "This link needs https:// at the start of its address.", pos + web.index, pos + web.index + web[0].length);
    }
  });
  for (const { tag, place } of open) {
    const message = tag === "ref" ? "This source is never closed, so the text after it can disappear." : `This <${tag}> is never closed.`;
    const fix = /^(?:i|em|b|strong)$/.test(tag) ? { label: "Remove it", type: "remove" } : null;
    add(tag === "ref" ? "error" : "warning", message, ...place, fix);
  }
}

// Tags that WikiTree works with but that aren't on Help:Recommended Tags
const NOT_RECOMMENDED = /^(?:font|big|small|div|span|b|strong|i|em|p|tt|code|ins|del|strike|h[1-6]|ul|ol|li|dl|dt|dd|table|tr|td|th|gallery|var|cite|q|abbr)$/;

/** Bold and italics written as tags, in the text, sources or templates: WikiTree uses apostrophes. One button changes them all. */
function checkApostrophes(doc, add) {
  const found = new Map();
  doc.descendants((node, pos) => {
    const place = [pos, pos + node.nodeSize];
    const see = (name) => found.has(name) || found.set(name, place);
    node.marks.forEach((mark) => apostrophesFor(mark) && see(mark.attrs.tag));
    if (rawWithApostrophes(node.attrs.raw, node.attrs.kind) !== node.attrs.raw) {
      (node.attrs.raw.match(/<(?:i|em|b|strong)(?=\s*>)/gi) || []).forEach((tag) => see(tag.slice(1).toLowerCase()));
    }
  });
  if (!found.size) return;
  const names = [...found.keys()];
  const hasItalics = names.some((name) => /^(?:i|em)$/.test(name));
  const hasBold = names.some((name) => /^(?:b|strong)$/.test(name));
  const how = [hasItalics && "two for ''italics''", hasBold && "three for '''bold'''"].filter(Boolean).join(" and ");
  const message = `WikiTree uses apostrophes instead of ${joinTags(names)} tags: ${how}.`;
  add("warning", message, ...[...found.values()][0], { label: "Use apostrophes", type: "apostrophes" }, { label: "Editing Tips", page: "Help:Editing_Tips" });
}

const joinTags = (names) => {
  const tags = names.map((name) => `<${name}>`);
  return tags.length > 1 ? `${tags.slice(0, -1).join(", ")} and ${tags[tags.length - 1]}` : tags[0];
};

/** One gentle tip for all of them together. A tag that only gives a place on the page a name is needed for links to it. */
function checkRecommended(doc, add) {
  const found = new Map();
  const see = (name, open, from, to) => {
    const tag = (name || "").toLowerCase();
    if (!NOT_RECOMMENDED.test(tag) || found.has(tag)) return;
    if (/^<\w+\s+id\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)\s*\/?>$/i.test(open)) return;
    found.set(tag, [from, to]);
  };
  doc.descendants((node, pos) => {
    const { kind, raw } = node.attrs;
    if (kind === "tag" || kind === "gallery") see(raw.match(/^<([a-z][a-z0-9]*)/i)?.[1], raw.match(/^<[^>]*>/)?.[0], pos, pos + node.nodeSize);
    node.marks.forEach((mark) => mark.type.name === "html" && !apostrophesFor(mark) && see(mark.attrs.tag, mark.attrs.open, pos, pos + node.nodeSize));
  });
  if (!found.size) return;
  const names = [...found.keys()];
  const message = `${joinTags(names)} ${names.length > 1 ? "aren't" : "isn't"} on WikiTree's list of recommended tags. Plain text is easier for others to edit.`;
  add("tip", message, ...[...found.values()][0], null, { label: "See the list", page: "Help:Recommended_Tags" });
}

function checkSections(doc, sources, add) {
  let biography = false;
  let sourcesHeading = false;
  let list = null;
  let lastSource = -1;
  let hasText = false;
  doc.descendants((node, pos) => {
    if (node.isTextblock && node.type.name !== "heading" && node.textContent.trim()) hasText = true;
    if (node.type.name === "heading") {
      if (isBiographyHeading(node.textContent)) biography = true;
      if (isSourcesHeading(node.textContent)) sourcesHeading = true;
    }
    if (node.attrs.kind === "references" || (node.attrs.raw && /<references\b/i.test(node.attrs.raw))) list = list ?? pos;
    if (node.attrs.kind === "ref" && !readGroup(node.attrs.raw)) lastSource = pos;
  });
  if (!biography && (hasText || sources.list.length)) {
    add("error", "There's no Biography heading.", null, null, { label: "Add it", type: "biography" });
  }
  if (!sourcesHeading) add("error", "There's no Sources heading.", null, null, { label: "Add it", type: "sources" });
  else if (list === null) {
    add("error", "The list of sources is missing, so readers can't see them.", null, null, { label: "Add it", type: "references" });
  }
  if (list !== null && lastSource > list) {
    add("warning", "This source comes after the list of sources, so it won't be in the list.", lastSource, lastSource + 1);
  }
}

const readGroup = (raw) => /^<ref[^<>]*\sgroup\s*=/i.test(raw);

/** Everything to point out. `profiles` is a Map of WikiTree ID → {status, name}. */
export function findIssues(doc, { isProfile = false, profiles = new Map() } = {}) {
  const issues = [];
  const add = (level, message, from = null, to = null, fix = null, help = null) => {
    issues.push({ id: `${level}|${message}|${from}`, level, message, from, to, fix, help });
  };
  const sources = collectSources(doc);
  if (isProfile) checkSections(doc, sources, add);
  eachLinkEverywhere(doc, (mark, from, to, inSource, text) => {
    const issue = checkLink(mark.attrs, profiles, text);
    if (!issue) return;
    add(issue.level, inSource ? `In a source: ${issue.message}` : issue.message, from, to, inSource ? null : issue.fix);
  });
  checkSources(sources, add);
  checkTags(doc, add);
  checkApostrophes(doc, add);
  checkRecommended(doc, add);
  const order = { error: 0, warning: 1, tip: 2 };
  return issues.sort((a, b) => order[a.level] - order[b.level] || (a.from ?? -1) - (b.from ?? -1));
}
