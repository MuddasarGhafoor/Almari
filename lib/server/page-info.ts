/** Reads the title and picture address from a web page's HTML. */

const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

export const decodeHtml = (text: string) =>
  text.replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (all, decimal, hex, name) => {
    if (name) return NAMED[name.toLowerCase()] ?? all;
    const code = decimal ? parseInt(decimal, 10) : parseInt(hex, 16);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
  });

const clean = (text: string | undefined) => decodeHtml(text ?? "").replace(/\s+/g, " ").trim();

export function pageInfo(html: string, address: string): { title: string; image: string | null } {
  const meta = new Map<string, string>();
  for (const [tag] of html.matchAll(/<meta\s[^>]*>/gi)) {
    const attribute = (name: string) => {
      const match = tag.match(new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i"));
      return match ? (match[1] ?? match[2] ?? match[3]) : undefined;
    };
    const key = (attribute("property") ?? attribute("name"))?.toLowerCase();
    const value = clean(attribute("content"));
    if (key && value && !meta.has(key)) meta.set(key, value);
  }
  const title = meta.get("og:title") ?? meta.get("twitter:title") ?? clean(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]);
  const image = meta.get("og:image:secure_url") ?? meta.get("og:image") ?? meta.get("twitter:image");
  return {
    title: title.slice(0, 200),
    image: image && URL.canParse(image, address) ? new URL(image, address).href : null,
  };
}
