/**
 * What the vault holds, and the rules for it. Three levels only: folder > category > note.
 * A category can stand on its own; a note without a category is in the Inbox.
 */

export const NOTE_COLORS = ["none", "red", "orange", "yellow", "green", "teal", "blue", "purple", "gray"] as const;
export type NoteColor = (typeof NOTE_COLORS)[number];

export type Folder = { type: "folder"; id: string; name: string; createdAt: number };
export type Category = { type: "category"; id: string; name: string; folderId: string | null; createdAt: number };
export type ChecklistItem = { id: string; text: string; done: boolean };
export type Note = {
  type: "note";
  id: string;
  /** null = Inbox */
  categoryId: string | null;
  title: string;
  /** Text notes use `body`, checklists use `items` */
  kind: "text" | "list";
  body: string;
  items: ChecklistItem[];
  color: NoteColor;
  pinned: boolean;
  archived: boolean;
  /** When it was moved to the trash */
  trashedAt: number | null;
  createdAt: number;
  updatedAt: number;
};
export type VaultItem = Folder | Category | Note;

export type VaultData = { folders: Folder[]; categories: Category[]; notes: Note[] };
/** One change to the vault: what to save and what to remove for good. */
export type Change = { save: VaultItem[]; remove: string[] };

/** What the screen shows. `browse` is the phone's list of folders and categories. */
export type View =
  | { name: "all" | "inbox" | "archive" | "trash" | "browse" }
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
    items: [],
    color: "none",
    pinned: false,
    archived: false,
    trashedAt: null,
    createdAt: now,
    updatedAt: now,
  };
}

/** The note with new text or items, which moves it to the top of the list. */
export const editNote = (note: Note, part: Partial<Note>): Note => ({ ...note, ...part, updatedAt: Date.now() });

export const isEmptyNote = (note: Note) => !note.title.trim() && !noteText(note).trim();

/** The note's content as plain text (for copying, searching and previews). */
export function noteText(note: Note): string {
  return note.kind === "text" ? note.body : note.items.map((item) => item.text).join("\n");
}

/** Text to checklist: one item per line. Back again: one line per item. */
export function switchKind(note: Note): Note {
  if (note.kind === "list") return { ...note, kind: "text", body: noteText(note), items: [] };
  const items = note.body
    .split("\n")
    .filter((line) => line.trim())
    .map((line) => ({ id: newId(), text: line.trim(), done: false }));
  return { ...note, kind: "list", body: "", items };
}

/** The first web link in the note, for "Open link". Only http(s), so nothing else can be opened. */
export function firstLink(note: Note): { url: string; site: string } | null {
  for (const match of `${note.title}\n${noteText(note)}`.matchAll(/https?:\/\/[^\s<>"']+/gi)) {
    try {
      const url = new URL(match[0].replace(/[.,;:!?)\]]+$/, ""));
      return { url: url.href, site: url.hostname.replace(/^www\./, "") };
    } catch {
      // Not a real address; try the next one.
    }
  }
  return null;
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

/** The note's category, or null for the Inbox (also when the category is gone). */
export function categoryOf(data: VaultData, note: Note): Category | null {
  return data.categories.find((category) => category.id === note.categoryId) ?? null;
}

/** Notes for a view: pinned first, then the last changed. */
export function notesIn(data: VaultData, view: View): Note[] {
  const categories = new Map(data.categories.map((category) => [category.id, category]));
  const shows = (note: Note): boolean => {
    if (view.name === "trash") return note.trashedAt !== null;
    if (view.name === "archive") return note.archived && note.trashedAt === null;
    if (!isActive(note)) return false;
    const category = note.categoryId ? categories.get(note.categoryId) : undefined;
    if (view.name === "inbox") return !category;
    if (view.name === "category") return category?.id === view.id;
    if (view.name === "folder") return category?.folderId === view.id;
    return true;
  };
  return data.notes.filter(shows).sort(view.name === "trash" ? byTrashed : byPinnedThenNewest);
}

const byPinnedThenNewest = (a: Note, b: Note) => Number(b.pinned) - Number(a.pinned) || b.updatedAt - a.updatedAt;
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
      const text = [note.title, noteText(note), category?.name, folder].join("\n").toLocaleLowerCase();
      return words.every((word) => text.includes(word));
    })
    .sort(byPinnedThenNewest);
}

export const trashDaysLeft = (note: Note, now = Date.now()) =>
  Math.max(0, Math.ceil(((note.trashedAt ?? now) + TRASH_DAYS * DAY - now) / DAY));

// --- Changing -------------------------------------------------------------------------------

/** Deleting a folder keeps its categories; they stand on their own. */
export function deleteFolder(data: VaultData, id: string): Change {
  const categories = data.categories.filter((category) => category.folderId === id);
  return { save: categories.map((category) => ({ ...category, folderId: null })), remove: [id] };
}

/** Deleting a category moves its notes to the trash. Restored later, they are in the Inbox. */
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

/** Notes that have been in the trash for 30 days. */
export const expiredNotes = (data: VaultData, now = Date.now()) =>
  data.notes.filter((note) => note.trashedAt !== null && now - note.trashedAt >= TRASH_DAYS * DAY).map((note) => note.id);

// --- The same thing changed on two devices --------------------------------------------------

/** Fields that only make sense together: half of one text and half of another would be nonsense. */
const TEXT_FIELDS = ["title", "kind", "body", "items"];

const equal = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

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
): { item: VaultItem | null; copy?: Note } {
  if (!ours || !theirs) return { item: ours ?? theirs };

  const get = (item: VaultItem | null, field: string) => (item as Record<string, unknown> | null)?.[field];
  const changed = (item: VaultItem, field: string) => !equal(get(item, field), get(base, field));
  const merged: Record<string, unknown> = { ...theirs };
  for (const field of Object.keys(ours)) {
    if (!TEXT_FIELDS.includes(field) && changed(ours, field)) merged[field] = get(ours, field);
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
  return groupItems([...data.folders, ...data.categories, ...data.notes].filter((item) => !gone.has(item.id)).concat(change.save));
}

export function groupItems(items: VaultItem[]): VaultData {
  return {
    folders: items.filter((item) => item.type === "folder"),
    categories: items.filter((item) => item.type === "category"),
    notes: items.filter((item) => item.type === "note"),
  };
}
