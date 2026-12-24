import "server-only";
import { lookup, type LookupAddress } from "node:dns";
import { request as httpRequest, type IncomingMessage } from "node:http";
import { request as httpsRequest } from "node:https";
import { isIP, type LookupFunction } from "node:net";
import type { Transform } from "node:stream";
import { createBrotliDecompress, createGunzip, createInflate } from "node:zlib";
import sharp from "sharp";
import { requireSession } from "@/lib/server/auth";
import { PublicError } from "@/lib/server/errors";
import { enforceLimits, limits } from "@/lib/server/limits";
import { pageInfo } from "@/lib/server/page-info";
import { isPublicAddress } from "@/lib/server/public-address";
import type { Replies, RequestOf } from "@/lib/vault/protocol";

/**
 * The title and picture of a web page, for a link in a note. A browser can't read other websites,
 * so the server does, and only when someone asks for it. The address is not saved or logged.
 */

const PAGE_BYTES = 1_500_000;
const IMAGE_BYTES = 6_000_000;
const MAX_REDIRECTS = 5;
const TIME = 8000;
/** Kept in the locked note, so it has to be small. */
const IMAGE = { width: 400, height: 225 };

/** Sites that give the title in their own way */
const OEMBED: { site: RegExp; address: string }[] = [
  { site: /^(www\.|m\.|music\.)?youtube\.com$|^youtu\.be$/, address: "https://www.youtube.com/oembed?format=json&url=" },
  { site: /^(www\.|m\.|vm\.|vt\.)?tiktok\.com$/, address: "https://www.tiktok.com/oembed?url=" },
];

export async function linkInfo({ url }: RequestOf<"link-info">): Promise<Replies["link-info"]> {
  const { user } = await requireSession();
  await enforceLimits(limits.linkInfo(user.id));
  const info = await readInfo(url).catch(() => null);
  if (!info?.title) throw new PublicError(422, "This page doesn't share its title.");
  const image = info.image ? await smallImage(info.image).catch(() => null) : null;
  return { title: info.title, image };
}

async function readInfo(url: string) {
  const known = OEMBED.find(({ site }) => site.test(new URL(url).hostname));
  if (known) {
    const answer = await get(known.address + encodeURIComponent(url), PAGE_BYTES).catch(() => null);
    const data = answer && JSON.parse(answer.body.toString("utf8"));
    if (typeof data?.title === "string" && data.title) {
      return { title: data.title.slice(0, 200) as string, image: typeof data.thumbnail_url === "string" ? (data.thumbnail_url as string) : null };
    }
  }
  const page = await get(url, PAGE_BYTES, "text/html,application/xhtml+xml");
  if (!/html/i.test(page.type)) return null;
  const charset = page.type.match(/charset=["']?([\w-]+)/i)?.[1] ?? page.body.toString("latin1", 0, 2000).match(/<meta[^>]+charset=["']?([\w-]+)/i)?.[1];
  return pageInfo(decoder(charset).decode(page.body), page.url);
}

function decoder(charset = "utf-8") {
  try {
    return new TextDecoder(charset);
  } catch {
    return new TextDecoder();
  }
}

async function smallImage(url: string) {
  const { body } = await get(url, IMAGE_BYTES, "image/*");
  const small = await sharp(body, { limitInputPixels: 40_000_000 }).resize({ ...IMAGE, fit: "cover" }).webp({ quality: 55 }).toBuffer();
  return `data:image/webp;base64,${small.toString("base64")}`;
}

/** Checks the address the name really leads to, at the moment of connecting. */
const publicLookup: LookupFunction = (host, options, done) =>
  lookup(host, { ...options, all: true }, (error, found) => {
    const addresses = found as LookupAddress[] | undefined;
    if (error || !addresses?.length) return done(error ?? new Error("No address."), "", 0);
    if (!addresses.every(({ address }) => isPublicAddress(address))) return done(new Error("Not a public address."), "", 0);
    if (options.all) return done(null, addresses);
    done(null, addresses[0].address, addresses[0].family);
  });

type Answer = { url: string; type: string; body: Buffer };

async function get(address: string, maxBytes: number, accept = "*/*"): Promise<Answer> {
  const signal = AbortSignal.timeout(TIME);
  let url = new URL(address);
  for (let step = 0; step <= MAX_REDIRECTS; step++) {
    const response = await open(url, accept, signal);
    const status = response.statusCode ?? 0;
    if (status >= 300 && status < 400 && response.headers.location) {
      response.destroy();
      url = new URL(response.headers.location, url);
      continue;
    }
    if (status !== 200) {
      response.destroy();
      throw new Error(`The page answered ${status}.`);
    }
    return { url: url.href, type: response.headers["content-type"] ?? "", body: await readBody(response, maxBytes) };
  }
  throw new Error("Too many redirects.");
}

function open(url: URL, accept: string, signal: AbortSignal): Promise<IncomingMessage> {
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (!/^https?:$/.test(url.protocol) || url.port || url.username) throw new Error("Not a normal web address.");
  // An address written as numbers is never looked up, so it's checked here.
  if (isIP(host) && !isPublicAddress(host)) throw new Error("Not a public address.");
  const send = url.protocol === "https:" ? httpsRequest : httpRequest;
  return new Promise((resolve, reject) => {
    send(url, {
      lookup: publicLookup,
      signal,
      headers: {
        accept,
        "accept-encoding": "gzip, deflate, br",
        "accept-language": "en",
        "user-agent": "Mozilla/5.0 (compatible; LinkPreview/1.0)",
      },
    })
      .on("response", resolve)
      .on("error", reject)
      .end();
  });
}

/** Stops at the limit. For a page that's fine: the title is near the top. */
async function readBody(response: IncomingMessage, maxBytes: number): Promise<Buffer> {
  const packed: Record<string, () => Transform> = { gzip: createGunzip, deflate: createInflate, br: createBrotliDecompress };
  const unpack = packed[response.headers["content-encoding"]?.toLowerCase() ?? ""]?.();
  // Errors reach the loop below through the unpacker.
  const stream = unpack ? response.on("error", (error) => unpack.destroy(error)).pipe(unpack) : response;
  const parts: Buffer[] = [];
  let size = 0;
  for await (const part of stream as AsyncIterable<Buffer>) {
    parts.push(part);
    size += part.length;
    if (size >= maxBytes) break;
  }
  response.destroy();
  return Buffer.concat(parts).subarray(0, maxBytes);
}
