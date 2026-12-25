/**
 * What the vault holds, and the rules for it. Three levels only: folder > category > note.
 * A category can stand on its own, and so can a note.
 */

import { findLinks, type Link } from "./links.ts";
import { richToLines, richToText, type RichNode } from "./rich.ts";
import type { Task, TaskCategory } from "./tasks.ts";

export const NOTE_COLORS = ["none", "red", "orange", "yellow", "green", "teal", "blue", "purple", "gray"] as const;
export type NoteColor = (typeof NOTE_COLORS)[number];
/** Folders and categories can also have any other color, as a code such as #3b82f6. */
export type PlaceColor = NoteColor | `#${string}`;

/** Things a folder and a category both have. Older ones were saved without a color or `hidden`. */
type Place = {
  id: string;
  name: string;
  color?: PlaceColor;
  /** Its notes don't appear on the Notes page */
  hidden?: boolean;
  createdAt: number;
};
export type Folder = Place & { type: "folder" };
export type Category = Place & { type: "category"; folderId: string | null };
export type ChecklistItem = { id: string; text: string; done: boolean };
export type Note = {
  type: "note";
  id: string;
  /** null = no category */
  categoryId: string | null;
  title: string;
  /** Text notes use `body` or, with formatting, `rich`. Checklists use `items`. */
  kind: "text" | "list";
  body: string;
  rich?: RichNode | null;
  items: ChecklistItem[];
  /** Titles of its links by address, fetched only when asked. No pictures: they take 20 times the space. */
  titles?: Record<string, string>;
  /** Older notes: the title of the first link. `setLinkTitle` moves it to `titles`. */
  preview?: { url: string; title: string } | null;
  color: NoteColor;
  pinned: boolean;
  archived: boolean;
  /** When it was moved to the trash */
  trashedAt: number | null;
  /** Place in the list: higher is further up. Set by dragging; until then it's when the note was made. */
  order?: number;
  /** Where an imported note came from, so it is not brought in twice */
  source?: string;
  createdAt: number;
  updatedAt: number;
};
export type VaultItem = Folder | Category | Note | Task | TaskCategory;

export type VaultData = {
  folders: Folder[];
  categories: Category[];
  notes: Note[];
  /** Their rules are in tasks.ts */
  tasks: Task[];
  taskCategories: TaskCategory[];
};
/** One change to the vault: what to save and what to remove for good. */
export type Change = { save: VaultItem[]; remove: string[] };

export type PageName = "all" | "tasks" | "folders" | "categories" | "archive" | "trash";
/** What the screen shows */
export type View =
  | { name: PageName }
  | { name: "category" | "folder"; id: string };

export const TRASH_DAYS = 30;
const DAY = 24 * 60 * 60 * 1000;
export const MAX_NAME_LENGTH = 50;

export const newId = () => crypto.randomUUID();
export const cleanName = (name: string) => name.trim().replace(/\s+/g, " ").slice(0, MAX_NAME_LENGTH);

export function newNote(categoryId: string | null, now = Date.now()): Note {
  return {
    type: "note",
    id: newId(),
    categoryId,
    title: "",
    kind: "text",
    body: "",
    rich: null,
    items: [],
    color: "none",
    pinned: false,
    archived: false,
    trashedAt: null,
    createdAt: now,
    updatedAt: now,
  };
}

/** The note with new text or items. It keeps its place in the list. */
export const editNote = (note: Note, part: Partial<Note>): Note => ({ ...note, ...part, updatedAt: Date.now() });

export const isEmptyNote = (note: Note) => !note.title.trim() && !noteText(note).trim();

/** The note's content as plain text (for copying, searching and previews). */
export function noteText(note: Note): string {
  if (note.kind === "list") return note.items.map((item) => item.text).join("\n");
  return note.rich ? richToText(note.rich) : note.body;
}

/** Text to checklist: one item per line. Back again: one line per item. */
export function switchKind(note: Note): Note {
  if (note.kind === "list") return { ...note, kind: "text", body: noteText(note), rich: null, items: [] };
  const items = (note.rich ? richToLines(note.rich) : note.body.split("\n"))
    .filter((line) => line.trim())
    .map((line) => ({ id: newId(), text: line.trim(), done: false }));
  return { ...note, kind: "list", body: "", rich: null, items };
}

export type NoteLink = Link & { title: string | null };

/** Every link in the note, with its title if someone asked for it. */
export const noteLinks = (note: Note): NoteLink[] =>
  findLinks(`${note.title}\n${noteText(note)}`).map(({ url, site, path }) => ({ url, site, path, title: linkTitle(note, url) }));

const linkTitle = (note: Note, url: string): string | null =>
  note.titles?.[url] ?? (note.preview?.url === url ? note.preview.title : null);

/** Sets or removes (null) the title of one link. Titles of links that are gone from the note go too. */
export function setLinkTitle(note: Note, url: string, title: string | null): Note {
  const titles = noteLinks(note).flatMap((link) => {
    const kept = link.url === url ? title : link.title;
    return kept ? [[link.url, kept]] : [];
  });
  return { ...note, titles: Object.fromEntries(titles), preview: null };
}

// --- Reading --------------------------------------------------------------------------------

const byName = (a: { name: string }, b: { name: string }) =>
  a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" });

export const sortedFolders = (data: VaultData) => [...data.folders].sort(byName);

/** Categories in a folder, or the ones on their own (null, also when their folder is gone). */
export function categoriesIn(data: VaultData, folderId: string | null): Category[] {
  const folders = new Set(data.folders.map((folder) => folder.id));
  return data.categories
    .filter((category) => (category.folderId && folders.has(category.folderId) ? category.folderId : null) === folderId)
    .sort(byName);
}

const isActive = (note: Note) => !note.archived && note.trashedAt === null;

/** The note's category, or null if it has none (also when the category is gone). */
export function categoryOf(data: VaultData, note: Note): Category | null {
  return data.categories.find((category) => category.id === note.categoryId) ?? null;
}

/** Which page of the menu you are on: a folder or category belongs to the page that lists it. */
export function pageOf(data: VaultData, view: View): PageName {
  if (view.name === "folder") return "folders";
  if (view.name !== "category") return view.name;
  return data.categories.find((category) => category.id === view.id)?.folderId ? "folders" : "categories";
}

/** Notes for a view: pinned first, then in their own order. */
export function notesIn(data: VaultData, view: View): Note[] {
  const categories = new Map(data.categories.map((category) => [category.id, category]));
  const hiddenFolders = new Set(data.folders.filter((folder) => folder.hidden).map((folder) => folder.id));
  const shows = (note: Note): boolean => {
    if (view.name === "trash") return note.trashedAt !== null;
    if (view.name === "archive") return note.archived && note.trashedAt === null;
    if (!isActive(note)) return false;
    const category = note.categoryId ? categories.get(note.categoryId) : undefined;
    if (view.name === "category") return category?.id === view.id;
    if (view.name === "folder") return category?.folderId === view.id;
    return !category || !(category.hidden || hiddenFolders.has(category.folderId ?? ""));
  };
  return data.notes.filter(shows).sort(view.name === "trash" ? byTrashed : byPinnedThenOrder);
}

const orderOf = (note: Note) => note.order ?? note.createdAt;
/** The id decides between equals, so every device shows the same order. */
const byPinnedThenOrder = (a: Note, b: Note) =>
  Number(b.pinned) - Number(a.pinned) || orderOf(b) - orderOf(a) || (a.id < b.id ? -1 : 1);
const byTrashed = (a: Note, b: Note) => (b.trashedAt ?? 0) - (a.trashedAt ?? 0);

/** Finds notes that contain every word, also by category or folder name. Includes the archive, not the trash. */
export function searchNotes(data: VaultData, query: string): Note[] {
  const words = query.toLocaleLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const folders = new Map(data.folders.map((folder) => [folder.id, folder.name]));
  return data.notes
    .filter((note) => {
      if (note.trashedAt !== null) return false;
      const category = categoryOf(data, note);
      const folder = category?.folderId ? folders.get(category.folderId) : "";
      const text = [note.title, noteText(note), ...noteLinks(note).map((link) => link.title), category?.name, folder].join("\n").toLocaleLowerCase();
      return words.every((word) => text.includes(word));
    })
    .sort(byPinnedThenOrder);
}

export const trashDaysLeft = (note: Note, now = Date.now()) =>
  Math.max(0, Math.ceil(((note.trashedAt ?? now) + TRASH_DAYS * DAY - now) / DAY));

// --- Changing -------------------------------------------------------------------------------

/** Deleting a folder keeps its categories; they stand on their own. */
export function deleteFolder(data: VaultData, id: string): Change {
  const categories = data.categories.filter((category) => category.folderId === id);
  return { save: categories.map((category) => ({ ...category, folderId: null })), remove: [id] };
}

/** Deleting a category moves its notes to the trash. Restored later, they have no category. */
export function deleteCategory(data: VaultData, id: string, now = Date.now()): Change {
  const notes = data.notes.filter((note) => note.categoryId === id);
  return {
    save: notes.map((note) => ({ ...note, categoryId: null, pinned: false, trashedAt: note.trashedAt ?? now })),
    remove: [id],
  };
}

export const trashNote = (note: Note, now = Date.now()): Note => ({ ...note, pinned: false, trashedAt: now });
/** Back to where it was, out of the archive too. */
export const restoreNote = (note: Note): Note => ({ ...note, archived: false, trashedAt: null });

/**
 * Puts a note at another place in the list it is shown in. Returns the notes to save: usually
 * only that one, because it gets a number between its new neighbours.
 */
export function moveNote(list: Note[], id: string, to: number): Note[] {
  const note = list.find((item) => item.id === id);
  if (!note) return [];
  const others = list.filter((item) => item.id !== id);
  const above = others[to - 1];
  const below = others[to];
  if (!above && !below) return [];
  if (!above) return [{ ...note, order: orderOf(below) + 1 }];
  if (!below) return [{ ...note, order: orderOf(above) - 1 }];
  if (orderOf(above) - orderOf(below) > 0.01) return [{ ...note, order: (orderOf(above) + orderOf(below)) / 2 }];

  // No room between the two: push the ones above up a little.
  let last = orderOf(below) + 1;
  const saved = [{ ...note, order: last }];
  for (let index = to - 1; index >= 0 && orderOf(others[index]) <= last; index--) {
    last += 1;
    saved.push({ ...others[index], order: last });
  }
  return saved;
}

/** Notes that have been in the trash for 30 days. */
export const expiredNotes = (data: VaultData, now = Date.now()) =>
  data.notes.filter((note) => note.trashedAt !== null && now - note.trashedAt >= TRASH_DAYS * DAY).map((note) => note.id);

// --- The same thing changed on two devices --------------------------------------------------

/** Fields that only make sense together: half of one text and half of another would be nonsense. */
const TEXT_FIELDS = ["title", "kind", "body", "rich", "items"];
const WHEN_FIELDS = ["date", "time", "repeat", "repeatFrom"];

/** Things older versions of the app didn't save yet count as null. */
const equal = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/**
 * Combines two versions of one item. `base` is the version both started from. Changes to
 * different things are all kept: archived on the phone and edited on the laptop gives an edited,
 * archived note. If both changed the text, `copy` holds our text as a new note, so nothing is lost.
 * null = deleted; an edit is stronger than a deletion.
 */
export function mergeVersions(
  base: VaultItem | null,
  ours: VaultItem | null,
  theirs: VaultItem | null,
): { item: VaultItem | null; copy?: Note | Task } {
  if (!ours || !theirs) return { item: ours ?? theirs };

  const get = (item: VaultItem | null, field: string) => (item as Record<string, unknown> | null)?.[field];
  const changed = (item: VaultItem, field: string) => !equal(get(item, field), get(base, field));
  const merged: Record<string, unknown> = { ...theirs };
  for (const field of Object.keys(ours)) {
    if (!TEXT_FIELDS.includes(field) && changed(ours, field)) merged[field] = get(ours, field);
  }
  if (ours.type === "task" && theirs.type === "task") {
    if (WHEN_FIELDS.some((field) => changed(ours, field))) for (const field of WHEN_FIELDS) merged[field] = get(ours, field);
    const conflict = ["title", "details"].some((field) => changed(ours, field) && changed(theirs, field) && !equal(get(ours, field), get(theirs, field)));
    if (!conflict) return { item: merged as Task };
    // The task keeps their words; ours become a task of their own.
    const { title, details } = theirs;
    return { item: { ...(merged as Task), title, details }, copy: { ...ours, id: newId(), title: `${ours.title} (other version)`.trim() } };
  }
  if (ours.type !== "note" || theirs.type !== "note") return { item: merged as VaultItem };

  merged.updatedAt = Math.max(ours.updatedAt, theirs.updatedAt);
  const ourText = TEXT_FIELDS.some((field) => changed(ours, field));
  const theirText = TEXT_FIELDS.some((field) => changed(theirs, field));
  if (ourText && !theirText) for (const field of TEXT_FIELDS) merged[field] = get(ours, field);
  const item = merged as Note;
  const conflict = ourText && theirText && TEXT_FIELDS.some((field) => !equal(get(ours, field), get(theirs, field)));
  if (!conflict || isEmptyNote(ours)) return { item };
  return { item, copy: { ...ours, id: newId(), title: `${ours.title} (other version)`.trim(), pinned: false } };
}

export function applyChange(data: VaultData, change: Change): VaultData {
  const gone = new Set([...change.remove, ...change.save.map((item) => item.id)]);
  return groupItems(allItems(data).filter((item) => !gone.has(item.id)).concat(change.save));
}

export const allItems = (data: VaultData): VaultItem[] => [
  ...data.folders,
  ...data.categories,
  ...data.notes,
  ...data.tasks,
  ...data.taskCategories,
];

export function groupItems(items: VaultItem[]): VaultData {
  return {
    folders: items.filter((item) => item.type === "folder"),
    categories: items.filter((item) => item.type === "category"),
    notes: items.filter((item) => item.type === "note"),
    tasks: items.filter((item) => item.type === "task"),
    taskCategories: items.filter((item) => item.type === "task-category"),
  };
}
