/** Links in notes, and links that come in from the phone's share menu. */

export type Link = { url: string; site: string; path: string };
/** What a page says about itself, fetched only when asked. Belongs to one address. */
export type LinkPreview = { url: string; title: string; image: string | null };

const ADDRESS = /https?:\/\/[^\s<>"']+/gi;

/** The first web link in a text. Only http(s), so nothing else can be opened. */
export function findLink(text: string): (Link & { found: string }) | null {
  for (const [match] of text.matchAll(ADDRESS)) {
    const found = match.replace(/[.,;:!?)\]]+$/, "");
    if (!URL.canParse(found)) continue;
    const url = new URL(found);
    const path = decode(url.pathname + url.search).replace(/\/$/, "");
    return { url: url.href, site: url.hostname.replace(/^www\./, ""), path, found };
  }
  return null;
}

function decode(text: string) {
  try {
    return decodeURI(text);
  } catch {
    return text;
  }
}

/** What came in through the phone's share menu is in the address after the #, which no server ever sees. */
export const SHARE_MARK = "#share?";

/** Only a link and nothing else: the card shows the link's box instead of the bare address. */
export const isOnlyLink = (text: string) => findLink(text)?.found === text.trim();

/**
 * Apps share in their own ways: the address can be in any of the three, often with the title in
 * the same text. Gives the title and text for a new note, or null if there is nothing in it.
 */
export function sharedNote(shared: { title?: string | null; text?: string | null; url?: string | null }): { title: string; body: string } | null {
  const [title, text, url] = [shared.title, shared.text, shared.url].map((part) => (part ?? "").trim());
  const link = findLink(url) ?? findLink(text) ?? findLink(title);
  if (!link) return title || text ? { title: text ? title.slice(0, 200) : "", body: text || title } : null;
  const words = (part: string) => part.replace(link.found, "").replace(/\s+/g, " ").trim();
  const rest = words(text);
  const heading = words(title);
  // Many apps put the same words in the title and the text.
  const extra = rest && rest !== heading && heading ? text.replace(link.found, "").trim() : "";
  const short = heading || (rest.length <= 200 ? rest : "");
  const long = !heading && rest.length > 200 ? text.replace(link.found, "").trim() : extra;
  return { title: short.slice(0, 200), body: [long, link.found].filter(Boolean).join("\n\n") };
}
