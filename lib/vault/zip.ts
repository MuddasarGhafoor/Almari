/**
 * Reads single files out of a zip in the browser. Only the parts that are needed are loaded, so a
 * big zip full of pictures is no problem.
 */

export type ZipEntry = { name: string; size: number; read: () => Promise<string> };

export class NotAZipError extends Error {}

const END = 0x06054b50;
const END64 = 0x06064b50;
const END64_POINTER = 0x07064b50;
const ENTRY = 0x02014b50;
const FULL_16 = 0xffff;
const FULL_32 = 0xffffffff;

const viewOf = async (blob: Blob, from: number, to: number) => new DataView(await blob.slice(from, to).arrayBuffer());

export async function zipEntries(blob: Blob): Promise<ZipEntry[]> {
  // The list of files is at the end, followed by a comment of at most 64 KB.
  const tailStart = Math.max(0, blob.size - 22 - FULL_16);
  const tail = await viewOf(blob, tailStart, blob.size);
  let end = tail.byteLength - 22;
  while (end >= 0 && tail.getUint32(end, true) !== END) end--;
  if (end < 0) throw new NotAZipError();

  let count = tail.getUint16(end + 10, true);
  let size = tail.getUint32(end + 12, true);
  let start = tail.getUint32(end + 16, true);
  // Very big zips keep these numbers in a second place.
  if (end >= 20 && tail.getUint32(end - 20, true) === END64_POINTER) {
    const at = Number(tail.getBigUint64(end - 12, true));
    const big = await viewOf(blob, at, at + 56);
    if (big.byteLength < 56 || big.getUint32(0, true) !== END64) throw new NotAZipError();
    count = Number(big.getBigUint64(32, true));
    size = Number(big.getBigUint64(40, true));
    start = Number(big.getBigUint64(48, true));
  }

  const list = await viewOf(blob, start, start + size);
  const entries: ZipEntry[] = [];
  for (let at = 0, index = 0; index < count; index++) {
    if (at + 46 > list.byteLength || list.getUint32(at, true) !== ENTRY) throw new NotAZipError();
    const method = list.getUint16(at + 10, true);
    const nameLength = list.getUint16(at + 28, true);
    const extraLength = list.getUint16(at + 30, true);
    const nameStart = at + 46;
    const [full, packed, offset] = sizes(list, at, nameStart + nameLength, extraLength);
    entries.push({
      name: new TextDecoder().decode(new Uint8Array(list.buffer, nameStart, nameLength)),
      size: full,
      read: () => readEntry(blob, offset, packed, method),
    });
    at = nameStart + nameLength + extraLength + list.getUint16(at + 32, true);
  }
  return entries;
}

/** Size, packed size and place of a file. Numbers that don't fit are in the extra part, in this order. */
function sizes(list: DataView, at: number, extraStart: number, extraLength: number) {
  const values = [list.getUint32(at + 24, true), list.getUint32(at + 20, true), list.getUint32(at + 42, true)];
  if (!values.includes(FULL_32)) return values;
  for (let part = extraStart; part + 4 <= extraStart + extraLength; part += 4 + list.getUint16(part + 2, true)) {
    if (list.getUint16(part, true) !== 1) continue;
    let next = part + 4;
    return values.map((value) => {
      if (value !== FULL_32) return value;
      next += 8;
      return Number(list.getBigUint64(next - 8, true));
    });
  }
  throw new NotAZipError();
}

async function readEntry(blob: Blob, offset: number, packed: number, method: number): Promise<string> {
  const head = await viewOf(blob, offset, offset + 30);
  const start = offset + 30 + head.getUint16(26, true) + head.getUint16(28, true);
  const data = blob.slice(start, start + packed);
  if (method === 0) return data.text();
  if (method !== 8) throw new NotAZipError();
  return new Response(data.stream().pipeThrough(new DecompressionStream("deflate-raw"))).text();
}
