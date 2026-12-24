/**
 * Brings in notes from Google Keep. Google Takeout gives a zip with one JSON file per note (next
 * to an HTML file and the pictures). Everything happens in the browser.
 */

import { findLink } from "./links.ts";
import { cleanName, isEmptyNote, newId, newNote, noteLink, noteText, type Category, type Change, type Note, type NoteColor, type VaultData } from "./model.ts";
import { MAX_SEALED } from "./protocol.ts";
import { zipEntries } from "./zip.ts";

export type KeepNote = { note: Note; labels: string[] };
export type KeepExport = {
  notes: KeepNote[];
  /** Left out: in Keep's trash, brought in before, or nothing but a picture */
  trashed: number;
  known: number;
  onlyPicture: number;
  /** Too long for one note here */
  tooLong: number;
  /** Come in, but without their pictures or recordings */
  withPictures: number;
};
/** Notes with one label, or with none (null). `category` is there already under that name. */
export type KeepGroup = { label: string | null; count: number; category: Category | null };
/** Which labels to bring in, and the folder for each new category */
export type KeepChoice = { on: boolean; folderId: string | null };

const COLORS: Record<string, NoteColor> = {
  RED: "red",
  PINK: "red",
  ORANGE: "orange",
  BROWN: "orange",
  YELLOW: "yellow",
  GREEN: "green",
  TEAL: "teal",
  BLUE: "blue",
  CERULEAN: "blue",
  PURPLE: "purple",
  GRAY: "gray",
};
/** A note is never this big; anything bigger is something else. */
const MAX_FILE = 5_000_000;
const AT_ONCE = 40;

type Raw = Record<string, unknown>;
const isRaw = (value: unknown): value is Raw => typeof value === "object" && value !== null && !Array.isArray(value);
const listOf = (value: unknown): Raw[] => (Array.isArray(value) ? value.filter(isRaw) : []);
const textOf = (value: unknown) => (typeof value === "string" ? value.replace(/\r\n?/g, "\n") : "");
/** Keep counts in millionths of a second. */
const timeOf = (value: unknown) => (Number(value) > 0 ? Math.floor(Number(value) / 1000) : null);

/** One JSON file of the export, or null if it isn't a note. */
export function readKeepNote(file: string, raw: unknown): (KeepNote & { trashed: boolean; pictures: boolean }) | null {
  if (!isRaw(raw) || !("isTrashed" in raw || "userEditedTimestampUsec" in raw)) return null;
  if (!("textContent" in raw || "listContent" in raw || "title" in raw || "attachments" in raw)) return null;

  const updated = timeOf(raw.userEditedTimestampUsec);
  const created = timeOf(raw.createdTimestampUsec) ?? updated ?? Date.now();
  const archived = raw.isArchived === true;
  const items = listOf(raw.listContent)
    .map((item) => ({ id: newId(), text: textOf(item.text).trim(), done: item.isChecked === true }))
    .filter((item) => item.text);
  const isList = items.length > 0;
  let note: Note = {
    ...newNote(null, created),
    title: textOf(raw.title).replace(/\s+/g, " ").trim(),
    kind: isList ? "list" : "text",
    body: isList ? "" : textOf(raw.textContent).trimEnd(),
    items,
    color: COLORS[String(raw.color)] ?? "none",
    pinned: raw.isPinned === true && !archived,
    archived,
    updatedAt: updated ?? created,
    source: `keep:${raw.createdTimestampUsec ?? raw.userEditedTimestampUsec ?? ""}:${raw.createdTimestampUsec ? "" : file.split("/").at(-1)}`,
  };

  // Links that Keep shows below a note, with the title Keep already knows.
  const links = listOf(raw.annotations).flatMap((item) => {
    const link = findLink(textOf(item.url));
    return link ? [{ url: link.url, title: textOf(item.title).trim() }] : [];
  });
  const written = `${note.title}\n${noteText(note)}`;
  const missing = links.filter(({ url }) => !written.includes(url) && !written.includes(url.replace(/\/$/, ""))).map(({ url }) => url);
  if (missing.length > 0 && isList) {
    note.items = [...items, ...missing.map((url) => ({ id: newId(), text: url, done: false }))];
  } else if (missing.length > 0) {
    note.body = [note.body, ...missing].filter(Boolean).join("\n");
  }
  const first = noteLink(note);
  const title = first && links.find(({ url }) => url === first.url)?.title;
  if (first && title) note = { ...note, preview: { url: first.url, title: title.slice(0, 200), image: null } };

  const labels = [...new Set(listOf(raw.labels).map((label) => cleanName(textOf(label.name))).filter(Boolean))];
  return { note, labels, trashed: raw.isTrashed === true, pictures: listOf(raw.attachments).length > 0 };
}

/** Reads the chosen files: the zip as it was downloaded, or the JSON files from it. */
export async function readKeepFiles(files: File[], data: VaultData): Promise<KeepExport> {
  const sources = (
    await Promise.all(
      files.map(async (file) =>
        /\.json$/i.test(file.name) ? [{ name: file.name, size: file.size, read: () => file.text() }] : await zipEntries(file),
      ),
    )
  )
    .flat()
    .filter((file) => /\.json$/i.test(file.name) && file.size <= MAX_FILE);

  const known = new Set(data.notes.map((note) => note.source).filter(Boolean));
  const result: KeepExport = { notes: [], trashed: 0, known: 0, onlyPicture: 0, tooLong: 0, withPictures: 0 };
  for (let start = 0; start < sources.length; start += AT_ONCE) {
    const batch = sources.slice(start, start + AT_ONCE);
    const read = await Promise.all(batch.map(async (file) => readKeepNote(file.name, parse(await file.read()))));
    for (const item of read) {
      if (!item) continue;
      if (item.trashed) result.trashed++;
      else if (known.has(item.note.source)) result.known++;
      else if (isEmptyNote(item.note)) result.onlyPicture += Number(item.pictures);
      else if (sealedSize(item.note) > MAX_SEALED) result.tooLong++;
      else {
        result.notes.push({ note: item.note, labels: item.labels });
        result.withPictures += Number(item.pictures);
      }
    }
  }
  return result;
}

function parse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** How much space something takes once it is locked, a little on the high side. */
export const sealedSize = (item: unknown) => Math.ceil((new TextEncoder().encode(JSON.stringify(item)).length * 4) / 3) + 100;

const sameName = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: "accent" }) === 0;

/** The labels, most used first, then the notes without one. */
export function keepGroups(notes: KeepNote[], data: VaultData): KeepGroup[] {
  const counts = new Map<string | null, number>();
  for (const { labels } of notes) for (const label of labels.length > 0 ? labels : [null]) counts.set(label, (counts.get(label) ?? 0) + 1);
  const none = counts.get(null);
  counts.delete(null);
  const groups: KeepGroup[] = [...counts]
    .sort(([a, countA], [b, countB]) => countB - countA || a!.localeCompare(b!))
    .map(([label, count]) => ({ label, count, category: data.categories.find((category) => sameName(category.name, label!)) ?? null }));
  return none ? [...groups, { label: null, count: none, category: null }] : groups;
}

/**
 * What to save. A note comes in if at least one of its labels does, and goes into the category of
 * the first one: here a note has one place.
 */
export function keepImport(notes: KeepNote[], groups: KeepGroup[], choices: Map<string | null, KeepChoice>): Change & { notes: number } {
  const categories = new Map<string, Category>();
  const made: Category[] = [];
  const categoryFor = (label: string) => {
    const known = categories.get(label) ?? groups.find((group) => group.label === label)?.category;
    if (known) return known;
    const folderId = choices.get(label)?.folderId ?? null;
    const category: Category = { type: "category", id: newId(), name: label, color: "none", hidden: false, folderId, createdAt: Date.now() };
    categories.set(label, category);
    made.push(category);
    return category;
  };

  const saved = notes.flatMap(({ note, labels }) => {
    if (labels.length === 0) return choices.get(null)?.on ? [note] : [];
    const label = labels.find((name) => choices.get(name)?.on);
    return label === undefined ? [] : [{ ...note, categoryId: categoryFor(label).id }];
  });
  return { save: [...made, ...saved], remove: [], notes: saved.length };
}
