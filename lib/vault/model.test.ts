import assert from "node:assert/strict";
import { test } from "node:test";
import {
  applyChange,
  categoriesIn,
  deleteCategory,
  deleteFolder,
  expiredNotes,
  groupItems,
  isEmptyNote,
  mergeVersions,
  moveNote,
  newNote,
  noteLinks,
  notesIn,
  noteText,
  pageOf,
  restoreNote,
  searchNotes,
  setLinkTitle,
  switchKind,
  trashDaysLeft,
  trashNote,
  type Category,
  type Folder,
  type Note,
  type VaultData,
} from "./model.ts";
import { fromEditor, richToText, textToRich, type RichNode } from "./rich.ts";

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
  note("github", "intro", { order: 1, body: "Software engineer" }),
  note("interview", "intro", { order: 2 }),
  note("css", "tech", { order: 3, body: "https://www.instagram.com/reel/abc." }),
  note("old", "intro", { archived: true, body: "engineer" }),
  note("binned", "intro", { trashedAt: 5, body: "engineer" }),
  note("loose", null, { order: 4 }),
  note("orphan", "gone", { order: 0 }),
]);

test("each view shows the right notes", () => {
  assert.deepEqual(ids(notesIn(data, { name: "all" })), ["loose", "css", "interview", "github", "orphan"]);
  assert.deepEqual(ids(notesIn(data, { name: "category", id: "intro" })), ["interview", "github"]);
  assert.deepEqual(ids(notesIn(data, { name: "folder", id: "links" })), ["css"]);
  assert.deepEqual(ids(notesIn(data, { name: "archive" })), ["old"]);
  assert.deepEqual(ids(notesIn(data, { name: "trash" })), ["binned"]);
});

test("pinned notes come first", () => {
  const pinned = applyChange(data, { save: [note("github", "intro", { pinned: true, order: 1 })], remove: [] });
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

test("deleting a category bins its notes, also archived ones; restored notes have no category", () => {
  const after = applyChange(data, deleteCategory(data, "intro", 9));
  assert.deepEqual(ids(notesIn(after, { name: "trash" })).sort(), ["binned", "github", "interview", "old"]);
  assert.equal(after.notes.find((item) => item.id === "binned")?.trashedAt, 5);
  const restored = applyChange(after, { save: [restoreNote(after.notes.find((item) => item.id === "old")!)], remove: [] });
  assert.ok(ids(notesIn(restored, { name: "all" })).includes("old"));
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

test("every link has its own title", () => {
  const [a, b] = ["https://a.com/", "https://b.com/x"];
  const titles = (of: Note) => noteLinks(of).map((link) => link.title);
  let two = note("two", null, { body: "https://a.com and https://b.com/x" });
  assert.deepEqual(titles(two), [null, null]);
  two = setLinkTitle(setLinkTitle(two, b, "Second"), a, "First");
  assert.deepEqual(titles(two), ["First", "Second"]);
  assert.deepEqual(ids(searchNotes(applyChange(data, { save: [two], remove: [] }), "second")), ["two"]);
  assert.deepEqual(titles(setLinkTitle(two, a, null)), [null, "Second"]);
  // A link that is gone takes its title along with the next change.
  assert.deepEqual(setLinkTitle({ ...two, body: "https://a.com" }, a, "New").titles, { [a]: "New" });
  // The first version kept one title in another place.
  const old = note("old", null, { body: "https://a.com https://b.com/x", preview: { url: a, title: "Old" } });
  assert.deepEqual(titles(old), ["Old", null]);
  assert.deepEqual(titles(setLinkTitle(old, b, "Second")), ["Old", "Second"]);
});

test("empty notes are recognised", () => {
  assert.ok(isEmptyNote(newNote(null)));
  assert.ok(isEmptyNote({ ...newNote(null), kind: "list", items: [{ id: "1", text: " ", done: false }] }));
  assert.ok(!isEmptyNote(note("x", null)));
});

test("hidden folders and categories stay out of the Notes page, not out of search", () => {
  const all = (change: Folder | Category) => ids(notesIn(applyChange(data, { save: [change], remove: [] }), { name: "all" }));
  assert.ok(!all({ ...folder("links", "Links"), hidden: true }).includes("css"));
  assert.ok(!all({ ...category("tech", "Tech", "links"), hidden: true }).includes("css"));
  assert.ok(all({ ...category("tech", "Tech", "links"), hidden: false }).includes("css"));
  const hidden = applyChange(data, { save: [{ ...folder("links", "Links"), hidden: true }], remove: [] });
  assert.deepEqual(ids(notesIn(hidden, { name: "category", id: "tech" })), ["css"]);
  assert.deepEqual(ids(searchNotes(hidden, "css")), ["css"]);
});

test("a dragged note goes exactly where it was put", () => {
  const move = (list: Note[], id: string, to: number) => {
    const saved = moveNote(list, id, to);
    const after = applyChange(groupItems(list), { save: saved, remove: [] });
    return { order: ids(notesIn(after, { name: "all" })), saved: saved.length, notes: notesIn(after, { name: "all" }) };
  };
  const spread = ["a", "b", "c", "d"].map((id, index) => note(id, null, { order: 100 - index * 10 }));
  assert.deepEqual(move(spread, "d", 0).order, ["d", "a", "b", "c"]);
  assert.deepEqual(move(spread, "a", 3).order, ["b", "c", "d", "a"]);
  assert.deepEqual(move(spread, "a", 1), { ...move(spread, "a", 1), order: ["b", "a", "c", "d"], saved: 1 });

  // The same number for all (made in the same moment), and many moves into the same gap
  const same = ["a", "b", "c", "d"].map((id) => note(id, null, { order: 5 }));
  assert.deepEqual(move(same, "d", 1).order, ["a", "d", "b", "c"]);
  let list = spread;
  for (let turn = 0; turn < 60; turn++) {
    const id = list[3].id;
    const expected = ids(list).toSpliced(3, 1).toSpliced(1, 0, id);
    const result = move(list, id, 1);
    assert.deepEqual(result.order, expected, `turn ${turn}`);
    list = result.notes;
  }
});

const formatted: RichNode = {
  type: "doc",
  content: [
    { type: "heading", attrs: { level: 1 }, content: [{ type: "text", text: "Plan" }] },
    { type: "paragraph" },
    { type: "orderedList", content: ["One", "Two"].map((text) => ({ type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text }] }] })) },
    { type: "bulletList", content: [{ type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "Dot", marks: [{ type: "bold" }] }] }] }] },
  ],
};

test("formatted text: readable when copied, and plain text stays plain", () => {
  assert.equal(richToText(formatted), "Plan\n\n1. One\n2. Two\n• Dot");
  assert.equal(fromEditor(formatted).rich, formatted);
  assert.deepEqual(fromEditor(textToRich("a\n\n b")), { body: "a\n\n b", rich: null });
  const rich = note("x", null, { rich: formatted });
  assert.deepEqual(switchKind(rich).items.map((item) => item.text), ["Plan", "One", "Two", "Dot"]);
  assert.equal(switchKind(rich).rich, null);
  assert.deepEqual(ids(searchNotes(groupItems([rich]), "two dot")), ["x"]);
});

test("notes saved before formatting existed don't count as changed", () => {
  const old = note("x", null, { body: "hello" });
  delete old.rich;
  const { item, copy } = mergeVersions(old, { ...old, rich: null, pinned: true }, { ...old, body: "hello there" });
  assert.equal(copy, undefined);
  assert.equal((item as Note).body, "hello there");
  assert.equal((item as Note).pinned, true);
});

test("a folder or category belongs to the page that lists it", () => {
  const base = { createdAt: 1, type: "category" as const };
  const data = {
    folders: [{ type: "folder" as const, id: "links", name: "Links", createdAt: 1 }],
    categories: [
      { ...base, id: "tech", name: "Tech", folderId: "links" },
      { ...base, id: "hooks", name: "Hooks", folderId: null },
    ],
    notes: [],
  };
  assert.equal(pageOf(data, { name: "folder", id: "links" }), "folders");
  assert.equal(pageOf(data, { name: "category", id: "tech" }), "folders");
  assert.equal(pageOf(data, { name: "category", id: "hooks" }), "categories");
  assert.equal(pageOf(data, { name: "trash" }), "trash");
});
