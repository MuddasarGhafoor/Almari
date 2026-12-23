import assert from "node:assert/strict";
import { test } from "node:test";
import {
  applyChange,
  categoriesIn,
  deleteCategory,
  deleteFolder,
  expiredNotes,
  firstLink,
  groupItems,
  isEmptyNote,
  newNote,
  notesIn,
  noteText,
  restoreNote,
  searchNotes,
  switchKind,
  trashDaysLeft,
  trashNote,
  type Category,
  type Folder,
  type Note,
  type VaultData,
} from "./model.ts";

const DAY = 24 * 60 * 60 * 1000;
const folder = (id: string, name: string): Folder => ({ type: "folder", id, name, createdAt: 0 });
const category = (id: string, name: string, folderId: string | null): Category => ({ type: "category", id, name, folderId, createdAt: 0 });
const note = (id: string, categoryId: string | null, extra: Partial<Note> = {}): Note => ({ ...newNote(categoryId, 0), id, title: id, ...extra });
const ids = (list: { id: string }[]) => list.map((item) => item.id);

const data: VaultData = groupItems([
  folder("links", "Links"),
  category("tech", "Tech", "links"),
  category("home", "Home", "links"),
  category("intro", "Introductions", null),
  note("github", "intro", { updatedAt: 1, body: "Software engineer" }),
  note("interview", "intro", { updatedAt: 2 }),
  note("css", "tech", { updatedAt: 3, body: "https://www.instagram.com/reel/abc." }),
  note("old", "intro", { archived: true, body: "engineer" }),
  note("binned", "intro", { trashedAt: 5, body: "engineer" }),
  note("loose", null, { updatedAt: 4 }),
  note("orphan", "gone", { updatedAt: 0 }),
]);

test("each view shows the right notes", () => {
  assert.deepEqual(ids(notesIn(data, { name: "all" })), ["loose", "css", "interview", "github", "orphan"]);
  assert.deepEqual(ids(notesIn(data, { name: "inbox" })), ["loose", "orphan"]);
  assert.deepEqual(ids(notesIn(data, { name: "category", id: "intro" })), ["interview", "github"]);
  assert.deepEqual(ids(notesIn(data, { name: "folder", id: "links" })), ["css"]);
  assert.deepEqual(ids(notesIn(data, { name: "archive" })), ["old"]);
  assert.deepEqual(ids(notesIn(data, { name: "trash" })), ["binned"]);
});

test("pinned notes come first", () => {
  const pinned = applyChange(data, { save: [note("github", "intro", { pinned: true, updatedAt: 1 })], remove: [] });
  assert.deepEqual(ids(notesIn(pinned, { name: "category", id: "intro" })), ["github", "interview"]);
});

test("categories are sorted by name, in their folder or on their own", () => {
  assert.deepEqual(ids(categoriesIn(data, "links")), ["home", "tech"]);
  assert.deepEqual(ids(categoriesIn(data, null)), ["intro"]);
});

test("search needs every word, looks in names too, and skips the trash", () => {
  assert.deepEqual(ids(searchNotes(data, "ENGINEER")).sort(), ["github", "old"]);
  assert.deepEqual(ids(searchNotes(data, "links css")), ["css"]);
  assert.deepEqual(ids(searchNotes(data, "engineer missing")), []);
  assert.deepEqual(ids(searchNotes(data, "  ")), []);
});

test("deleting a folder keeps its categories and notes", () => {
  const after = applyChange(data, deleteFolder(data, "links"));
  assert.equal(after.folders.length, 0);
  assert.deepEqual(ids(categoriesIn(after, null)), ["home", "intro", "tech"]);
  assert.deepEqual(ids(notesIn(after, { name: "category", id: "tech" })), ["css"]);
});

test("deleting a category bins its notes, also archived ones; restored notes land in the Inbox", () => {
  const after = applyChange(data, deleteCategory(data, "intro", 9));
  assert.deepEqual(ids(notesIn(after, { name: "trash" })).sort(), ["binned", "github", "interview", "old"]);
  assert.equal(after.notes.find((item) => item.id === "binned")?.trashedAt, 5);
  const restored = applyChange(after, { save: [restoreNote(after.notes.find((item) => item.id === "old")!)], remove: [] });
  assert.ok(ids(notesIn(restored, { name: "inbox" })).includes("old"));
});

test("the trash empties after 30 days, not earlier", () => {
  const binned = applyChange(data, { save: [trashNote(note("css", "tech"), 5 + DAY)], remove: [] });
  assert.deepEqual(expiredNotes(binned, 5 + 30 * DAY - 1), []);
  assert.deepEqual(expiredNotes(binned, 5 + 30 * DAY), ["binned"]);
  assert.equal(trashDaysLeft(note("x", null, { trashedAt: 0 }), DAY), 29);
});

test("text and checklist turn into each other without losing lines", () => {
  const list = switchKind(note("x", null, { body: "Milk\n\n  Bread \n" }));
  assert.deepEqual(list.items.map((item) => item.text), ["Milk", "Bread"]);
  assert.equal(noteText(list), "Milk\nBread");
  assert.equal(switchKind(list).body, "Milk\nBread");
});

test("links: only web addresses, without the full stop after them", () => {
  assert.deepEqual(firstLink(data.notes.find((item) => item.id === "css")!), {
    url: "https://www.instagram.com/reel/abc",
    site: "instagram.com",
  });
  assert.equal(firstLink(note("x", null, { body: "javascript:alert(1) file:///c:/x" })), null);
});

test("empty notes are recognised", () => {
  assert.ok(isEmptyNote(newNote(null)));
  assert.ok(isEmptyNote({ ...newNote(null), kind: "list", items: [{ id: "1", text: " ", done: false }] }));
  assert.ok(!isEmptyNote(note("x", null)));
});
