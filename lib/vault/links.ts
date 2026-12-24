/** Links in notes, and links that come in from the phone's share menu. */

export type Link = { url: string; site: string; path: string };
/** The link, and how it's written in the text */
type FoundLink = Link & { found: string };

const ADDRESS = /https?:\/\/[^\s<>"']+/gi;

function readLink(match: string): FoundLink | null {
  const found = match.replace(/[.,;:!?)\]]+$/, "");
  if (!URL.canParse(found)) return null;
  const url = new URL(found);
  const path = decode(url.pathname + url.search).replace(/\/$/, "");
  return { url: url.href, site: url.hostname.replace(/^www\./, ""), path, found };
}

/** The web links in a text, each one once. Only http(s), so nothing else can be opened. */
export function findLinks(text: string): FoundLink[] {
  const links = new Map<string, FoundLink>();
  for (const [match] of text.matchAll(ADDRESS)) {
    const link = readLink(match);
    if (link && !links.has(link.url)) links.set(link.url, link);
  }
  return [...links.values()];
}

export const findLink = (text: string): FoundLink | null => findLinks(text)[0] ?? null;

function decode(text: string) {
  try {
    return decodeURI(text);
  } catch {
    return text;
  }
}

/** What came in through the phone's share menu is in the address after the #, which no server ever sees. */
export const SHARE_MARK = "#share?";

/** Only links and nothing else, one or a list: the card shows their boxes instead of the bare addresses. */
export const isOnlyLinks = (text: string) =>
  findLink(text) !== null && !/[^\s,;•-]/.test(text.replace(ADDRESS, (match) => match.slice(readLink(match)?.found.length ?? 0)));

/**
 * Apps share in their own ways: the address can be in any of the three, often with the title in
 * the same text. Gives the title and text for a new note, or null if there is nothing in it.
 */
export function sharedNote(shared: { title?: string | null; text?: string | null; url?: string | null }): { title: string; body: string } | null {
  const [title, text, url] = [shared.title, shared.text, shared.url].map((part) => (part ?? "").trim());
  const link = findLink(url) ?? findLink(text) ?? findLink(title);
  if (!link) return title || text ? { title: text ? title.slice(0, 200) : "", body: text || title } : null;
  if (!title && !url && isOnlyLinks(text)) return { title: "", body: text };
  const words = (part: string) => part.replace(link.found, "").replace(/\s+/g, " ").trim();
  const rest = words(text);
  const heading = words(title);
  // Many apps put the same words in the title and the text.
  const extra = rest && rest !== heading && heading ? text.replace(link.found, "").trim() : "";
  const short = heading || (rest.length <= 200 ? rest : "");
  const long = !heading && rest.length > 200 ? text.replace(link.found, "").trim() : extra;
  return { title: short.slice(0, 200), body: [long, link.found].filter(Boolean).join("\n\n") };
}
