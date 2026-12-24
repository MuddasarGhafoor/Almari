import assert from "node:assert/strict";
import { test } from "node:test";
import { crc32, deflateRawSync } from "node:zlib";
import { keepGroups, keepImport, readKeepFiles, readKeepNote, type KeepChoice } from "./keep.ts";
import { applyChange, type Category, type VaultData } from "./model.ts";
import { NotAZipError, zipEntries } from "./zip.ts";

const empty: VaultData = { folders: [], categories: [], notes: [] };
const raw = (part: object) => ({
  color: "DEFAULT",
  isTrashed: false,
  isPinned: false,
  isArchived: false,
  title: "",
  userEditedTimestampUsec: 1700000005000000,
  createdTimestampUsec: 1700000000000000,
  ...part,
});

/** Makes a zip the way Takeout does: packed files, with the sizes only in the list at the end. */
function zip(files: Record<string, string>): Uint8Array<ArrayBuffer> {
  const parts: Buffer[] = [];
  const list: Buffer[] = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const data = Buffer.from(text);
    const packed = deflateRawSync(data);
    const title = Buffer.from(name);
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0);
    head.writeUInt16LE(8, 6);
    head.writeUInt16LE(8, 8);
    head.writeUInt16LE(title.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(8, 10);
    entry.writeUInt32LE(crc32(data), 16);
    entry.writeUInt32LE(packed.length, 20);
    entry.writeUInt32LE(data.length, 24);
    entry.writeUInt16LE(title.length, 28);
    entry.writeUInt32LE(offset, 42);
    parts.push(head, title, packed);
    list.push(entry, title);
    offset += 30 + title.length + packed.length;
  }
  const directory = Buffer.concat(list);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...parts, directory, end]));
}

test("reads files from a zip, and refuses other files", async () => {
  const entries = await zipEntries(new Blob([zip({ "Keep/اردو.json": "سلام ".repeat(500), "b.txt": "" })]));
  assert.deepEqual(entries.map((entry) => entry.name), ["Keep/اردو.json", "b.txt"]);
  assert.equal(await entries[0].read(), "سلام ".repeat(500));
  assert.equal(await entries[1].read(), "");
  await assert.rejects(zipEntries(new Blob(["not a zip at all, only some text"])), NotAZipError);
});

test("a Keep note keeps its text, color, dates and place", () => {
  const read = readKeepNote("a.json", raw({ title: "Hello", textContent: "One\nTwo", color: "CERULEAN", isPinned: true, labels: [{ name: "Tech" }] }))!;
  assert.deepEqual(read.labels, ["Tech"]);
  const { title, body, kind, color, pinned, archived, createdAt, updatedAt } = read.note;
  assert.deepEqual(
    { title, body, kind, color, pinned, archived, createdAt, updatedAt },
    { title: "Hello", body: "One\nTwo", kind: "text", color: "blue", pinned: true, archived: false, createdAt: 1700000000000, updatedAt: 1700000005000 },
  );
  const list = readKeepNote("b.json", raw({ listContent: [{ text: "Milk", isChecked: true }, { text: "", isChecked: false }], isArchived: true, isPinned: true }))!;
  assert.deepEqual(list.note.items.map(({ text, done }) => ({ text, done })), [{ text: "Milk", done: true }]);
  assert.ok(list.note.archived && !list.note.pinned);
  for (const other of [null, [], "x", {}, { title: "Contact" }]) assert.equal(readKeepNote("c.json", other), null);
});

test("links under a Keep note come along with their title", () => {
  const annotations = [{ source: "WEBLINK", title: "A page", url: "https://example.com/a" }];
  const inText = readKeepNote("a.json", raw({ textContent: "See https://example.com/a", annotations }))!.note;
  assert.equal(inText.body, "See https://example.com/a");
  assert.deepEqual(inText.preview, { url: "https://example.com/a", title: "A page", image: null });
  assert.equal(readKeepNote("a.json", raw({ title: "Only title", annotations }))!.note.body, "https://example.com/a");
});

test("imports the ticked labels, once", async () => {
  const files = {
    "Takeout/Keep/1.json": JSON.stringify(raw({ textContent: "one", labels: [{ name: "Tech" }, { name: "Funny" }], createdTimestampUsec: 1 * 1e15 })),
    "Takeout/Keep/2.json": JSON.stringify(raw({ textContent: "two", labels: [{ name: "Funny" }], createdTimestampUsec: 2 * 1e15 })),
    "Takeout/Keep/3.json": JSON.stringify(raw({ textContent: "three", createdTimestampUsec: 3 * 1e15 })),
    "Takeout/Keep/4.json": JSON.stringify(raw({ textContent: "gone", isTrashed: true, createdTimestampUsec: 4 * 1e15 })),
    "Takeout/Keep/5.json": JSON.stringify(raw({ attachments: [{ filePath: "x.jpg" }], createdTimestampUsec: 5 * 1e15 })),
    "Takeout/Keep/6.json": "{ broken",
    "Takeout/Keep/1.html": "<p>one</p>",
    "Takeout/archive_browser.html": "",
  };
  const file = new File([zip(files)], "takeout.zip");
  const tech: Category = { type: "category", id: "tech", name: "tech", folderId: null, createdAt: 0 };
  const data = { ...empty, categories: [tech] };
  const found = await readKeepFiles([file], data);
  assert.deepEqual([found.notes.length, found.trashed, found.onlyPicture, found.known], [3, 1, 1, 0]);

  const groups = keepGroups(found.notes, data);
  assert.deepEqual(groups.map(({ label, count, category }) => [label, count, category?.id]), [["Funny", 2, undefined], ["Tech", 1, "tech"], [null, 1, undefined]]);

  const pick = (on: (string | null)[]) => new Map<string | null, KeepChoice>(groups.map(({ label }) => [label, { on: on.includes(label), folderId: "links" }]));
  const all = keepImport(found.notes, groups, pick(["Tech", "Funny", null]));
  assert.equal(all.notes, 3);
  const saved = applyChange(data, all);
  assert.deepEqual(saved.categories.map(({ name, folderId }) => [name, folderId]), [["tech", null], ["Funny", "links"]]);
  assert.equal(saved.notes.find((note) => note.body === "one")!.categoryId, "tech");
  assert.equal(saved.notes.find((note) => note.body === "three")!.categoryId, null);

  // Without Tech, its note comes in through its other label. Nothing ticked, nothing made.
  const funny = applyChange(empty, keepImport(found.notes, groups, pick(["Funny"])));
  assert.deepEqual(funny.notes.map((note) => note.body).sort(), ["one", "two"]);
  assert.deepEqual(keepImport(found.notes, groups, pick([])).save, []);

  const again = await readKeepFiles([file], saved);
  assert.deepEqual([again.notes.length, again.known], [0, 3]);
});
