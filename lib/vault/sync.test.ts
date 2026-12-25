import assert from "node:assert/strict";
import { before, test } from "node:test";
import { createVault, isPrivate, lockRecord, unlockRecord } from "./crypto.ts";
import { applyChange, groupItems, mergeVersions, newNote, type Note, type VaultData, type VaultItem } from "./model.ts";
import type { SyncReply } from "./protocol.ts";
import { saveLocally, syncVault, type LocalRecord, type RecordStore, type Update } from "./sync.ts";

let key: CryptoKey;
let privateKey: CryptoKey;
before(async () => {
  key = (await createVault("correct horse battery")).key;
  privateKey = (await createVault("another horse battery")).key;
});

/** The same rules as lib/server/sync.ts, in memory. */
function fakeServer(pageSize = 1000) {
  const rows = new Map<string, { sealed: string | null; revision: number }>();
  let latest = 0;
  const send = async ({ since, changes }: { since: number; changes: { id: string; sealed: string | null; base: number }[] }) => {
    const accepted: SyncReply["accepted"] = [];
    for (const { id, sealed, base } of changes) {
      const row = rows.get(id);
      if (row && row.sealed !== null && row.revision !== base) continue;
      rows.set(id, { sealed, revision: ++latest });
      accepted.push({ id, revision: latest });
    }
    const page = [...rows]
      .map(([id, row]) => ({ id, ...row }))
      .filter((row) => row.revision > since)
      .sort((a, b) => a.revision - b.revision)
      .slice(0, pageSize);
    const cursor = page.at(-1)?.revision ?? latest;
    const own = new Set(accepted.map((record) => record.id));
    return { accepted, records: page.filter((row) => !own.has(row.id)), cursor, more: cursor < latest };
  };
  return { rows, send };
}

function device(server: ReturnType<typeof fakeServer>) {
  const records = new Map<string, LocalRecord>();
  let cursor = 0;
  const store: RecordStore = {
    read: async (ids) => new Map(ids.flatMap((id) => (records.has(id) ? [[id, { ...records.get(id)! }] as const] : []))),
    dirty: async () => [...records.values()].filter((record) => record.dirty).map((record) => ({ ...record })),
    cursor: async () => cursor,
    write: async (change) => {
      for (const record of change.put) records.set(record.id, record);
      for (const id of change.drop ?? []) records.delete(id);
      cursor = change.cursor ?? cursor;
    },
  };
  let queue: Promise<unknown> = Promise.resolve();
  const exclusive = <T>(work: () => Promise<T>): Promise<T> => {
    const next = queue.then(work);
    queue = next.catch(() => {});
    return next;
  };
  const show = (updates: Update[]) => {
    for (const secret of [false, true]) {
      const here = updates.filter((update) => update.private === secret && update.item);
      const change = {
        save: here.map((update) => update.item!),
        remove: updates.filter((update) => !here.includes(update)).map((update) => update.id),
      };
      if (secret) self.hidden = applyChange(self.hidden, change);
      else self.data = applyChange(self.data, change);
    }
  };
  const self = {
    records,
    /** The private notes are open */
    open: false,
    data: groupItems([]) as VaultData,
    hidden: groupItems([]) as VaultData,
    copies: 0,
    note: (id: string) => self.data.notes.find((note) => note.id === id),
    titles: () => self.data.notes.map((note) => note.title).sort(),
    save: async (...items: VaultItem[]) => {
      self.data = applyChange(self.data, { save: items, remove: [] });
      const sealed = await Promise.all(items.map(async (item) => ({ id: item.id, sealed: await lockRecord(key, item.id, item) })));
      await exclusive(() => saveLocally(store, sealed));
    },
    /** Saves in the private space, or moves there and back. */
    put: async (item: Note, secret: boolean, moved = false) => {
      show([{ id: item.id, private: secret, item }]);
      const sealed = await lockRecord(secret ? privateKey : key, item.id, item, secret);
      await exclusive(() => saveLocally(store, [{ id: item.id, sealed }], moved));
    },
    remove: async (id: string) => {
      self.data = applyChange(self.data, { save: [], remove: [id] });
      await exclusive(() => saveLocally(store, [{ id, sealed: null }]));
    },
    sync: (send = server.send) =>
      syncVault({
        store,
        keys: () => ({ normal: key, private: self.open ? privateKey : null }),
        send,
        exclusive,
        onChange: (updates, copies) => {
          show(updates);
          self.copies += copies;
        },
      }),
  };
  return self;
}

const note = (title: string, part: Partial<Note> = {}): Note => ({ ...newNote(null, 1), title, ...part });

async function twoDevices(first: Note, pageSize?: number) {
  const server = fakeServer(pageSize);
  const [phone, laptop] = [device(server), device(server)];
  await phone.save(first);
  await phone.sync();
  await laptop.sync();
  return { server, phone, laptop };
}

test("a note made on one device appears on the other, and only locked text is sent", async () => {
  const { server, laptop } = await twoDevices(note("Hello"));
  assert.deepEqual(laptop.titles(), ["Hello"]);
  assert.ok(!JSON.stringify([...server.rows.values()]).includes("Hello"));
});

test("changes and deletions travel both ways", async () => {
  const hello = note("Hello");
  const { phone, laptop } = await twoDevices(hello);
  await laptop.save({ ...hello, title: "Hi" }, note("Second"));
  await laptop.sync();
  await phone.sync();
  assert.deepEqual(phone.titles(), ["Hi", "Second"]);
  await phone.remove(hello.id);
  await phone.sync();
  await laptop.sync();
  assert.deepEqual(laptop.titles(), ["Second"]);
  assert.equal(laptop.records.has(hello.id), false);
});

test("different changes to one note are combined", async () => {
  const hello = note("Hello");
  const { phone, laptop } = await twoDevices(hello);
  await phone.save({ ...hello, archived: true });
  await laptop.save({ ...hello, body: "More text", updatedAt: 9 });
  await phone.sync();
  await laptop.sync();
  await phone.sync();
  for (const side of [phone, laptop]) {
    const now = side.note(hello.id)!;
    assert.deepEqual([now.archived, now.body, now.updatedAt, side.copies], [true, "More text", 9, 0]);
  }
});

test("two different texts are both kept, on both devices", async () => {
  const hello = note("Hello", { body: "start" });
  const { phone, laptop } = await twoDevices(hello);
  await phone.save({ ...hello, body: "from the phone" });
  await laptop.save({ ...hello, body: "from the laptop" });
  await phone.sync();
  await laptop.sync();
  await phone.sync();
  for (const side of [phone, laptop]) {
    assert.deepEqual(side.data.notes.map((item) => item.body).sort(), ["from the laptop", "from the phone"]);
    assert.deepEqual(side.titles(), ["Hello", "Hello (other version)"]);
  }
  assert.equal(laptop.copies, 1);
});

test("editing wins from deleting, whoever is first", async () => {
  for (const deleteFirst of [true, false]) {
    const hello = note("Hello");
    const { phone, laptop } = await twoDevices(hello);
    await phone.remove(hello.id);
    await laptop.save({ ...hello, title: "Still needed" });
    const order = deleteFirst ? [phone, laptop, phone] : [laptop, phone, laptop];
    for (const side of order) await side.sync();
    assert.deepEqual(phone.titles(), ["Still needed"]);
    assert.deepEqual(laptop.titles(), ["Still needed"]);
  }
});

test("a deletion that was already sent can be undone, and deleted again", async () => {
  const hello = note("Hello");
  const { phone, laptop } = await twoDevices(hello);
  await phone.remove(hello.id);
  await phone.sync();
  await phone.save(hello);
  await phone.sync();
  await laptop.sync();
  assert.deepEqual([phone.titles(), laptop.titles()], [["Hello"], ["Hello"]]);

  await phone.remove(hello.id);
  await phone.sync();
  await phone.save(hello);
  await phone.remove(hello.id);
  await phone.sync();
  await laptop.sync();
  assert.deepEqual([phone.titles(), laptop.titles()], [[], []]);
});

test("typing while a save is on its way loses nothing", async () => {
  const hello = note("Hello");
  const { server, phone, laptop } = await twoDevices(hello);
  await phone.save({ ...hello, body: "one" });
  let first = true;
  await phone.sync(async (request) => {
    const reply = await server.send(request);
    if (first) await phone.save({ ...hello, body: "one two" });
    first = false;
    return reply;
  });
  await laptop.sync();
  assert.equal(laptop.note(hello.id)?.body, "one two");
  assert.equal(phone.copies + laptop.copies, 0);
});

test("a lost answer doesn't make copies or lose the note", async () => {
  const hello = note("Hello");
  const { server, phone } = await twoDevices(hello);
  await phone.save({ ...hello, body: "saved, but the answer got lost" });
  await assert.rejects(
    phone.sync(async (request) => {
      await server.send(request);
      throw new Error("offline");
    }),
  );
  assert.equal([...phone.records.values()].filter((record) => record.dirty).length, 1);
  await phone.sync();
  assert.deepEqual(phone.data.notes.map((item) => item.body), ["saved, but the answer got lost"]);
  assert.equal([...phone.records.values()].filter((record) => record.dirty).length, 0);
});

test("many notes arrive in pages and leave in batches", async () => {
  const { phone, laptop } = await twoDevices(note("First"), 7);
  await phone.save(...Array.from({ length: 450 }, (_, index) => note(`Note ${index}`)));
  await phone.sync();
  await laptop.sync();
  assert.equal(laptop.data.notes.length, 451);
});

test("an unreadable note doesn't stop the others", async () => {
  const { server, laptop } = await twoDevices(note("Hello"));
  server.rows.set("broken", { sealed: "v1.AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA", revision: 2 });
  await laptop.sync();
  assert.deepEqual(laptop.titles(), ["Hello"]);
});

test("a folder renamed here and moved there keeps both", async () => {
  const base = { type: "category" as const, id: "c", name: "Tech", folderId: null, createdAt: 1 };
  const { item } = mergeVersions(base, { ...base, name: "Code" }, { ...base, folderId: "links" });
  assert.deepEqual(item, { ...base, name: "Code", folderId: "links" });
  assert.deepEqual(await unlockRecord(key, "c", await lockRecord(key, "c", item)), item);
});

// --- Private notes ----------------------------------------------------------------------------

const hiddenTitles = (side: ReturnType<typeof device>) => side.hidden.notes.map((item) => item.title).sort();
const dirtyCount = (side: ReturnType<typeof device>) => [...side.records.values()].filter((record) => record.dirty).length;

test("a private note goes to the other device while it's locked there, and shows nothing", async () => {
  const { phone, laptop } = await twoDevices(note("Hello"));
  phone.open = true;
  await phone.put(note("Secret"), true);
  await phone.sync();
  await laptop.sync();
  assert.deepEqual(laptop.titles(), ["Hello"]);
  assert.deepEqual(hiddenTitles(laptop), []);
  assert.equal([...laptop.records.values()].filter((record) => record.sealed && isPrivate(record.sealed)).length, 1);
});

test("a note moved to private leaves the other device's normal notes, and nothing readable stays", async () => {
  const hello = note("Hello");
  const { server, phone, laptop } = await twoDevices(hello);
  await phone.put(hello, true, true);
  assert.equal(phone.records.get(hello.id)!.base, null);
  // It is sent although the private notes are locked again.
  await phone.sync();
  await laptop.sync();
  for (const side of [phone, laptop]) {
    assert.deepEqual(side.titles(), []);
    assert.ok(isPrivate(side.records.get(hello.id)!.sealed!));
  }
  assert.ok(isPrivate(server.rows.get(hello.id)!.sealed!));
  assert.equal(server.rows.size, 1);

  await phone.put(hello, false, true);
  await phone.sync();
  await laptop.sync();
  assert.deepEqual(laptop.titles(), ["Hello"]);
});

test("edited offline here, moved to private there: it stays private and no text is lost", async () => {
  const hello = note("Hello", { body: "start" });
  const { server, phone, laptop } = await twoDevices(hello);
  await laptop.put(hello, true, true);
  await laptop.sync();
  await phone.save({ ...hello, body: "edited on the phone" });
  await phone.sync();
  // Gone from the phone's normal notes, and waiting instead of overwriting the private one.
  assert.deepEqual(phone.titles(), []);
  assert.ok(isPrivate(server.rows.get(hello.id)!.sealed!));
  assert.equal(phone.records.get(hello.id)!.dirty, 1);
  await phone.sync();

  phone.open = laptop.open = true;
  await phone.sync();
  await laptop.sync();
  assert.deepEqual(phone.titles(), []);
  assert.deepEqual(phone.hidden.notes.map((item) => item.body), ["edited on the phone"]);
  assert.deepEqual(laptop.hidden.notes.map((item) => item.body), ["edited on the phone"]);
  assert.equal(dirtyCount(phone), 0);
  assert.ok([...server.rows.values()].every((row) => isPrivate(row.sealed!)));
});

test("a late save from an open note can't put a private note back", async () => {
  const hello = note("Hello");
  const { server, phone, laptop } = await twoDevices(hello);
  await laptop.put(hello, true, true);
  await laptop.sync();
  await phone.sync();
  await phone.save({ ...hello, title: "Hello again" });
  await phone.sync();
  assert.ok(isPrivate(server.rows.get(hello.id)!.sealed!));
  phone.open = true;
  await phone.sync();
  assert.ok(hiddenTitles(phone).some((title) => title.startsWith("Hello again")));
  assert.ok([...server.rows.values()].every((row) => isPrivate(row.sealed!)));
  assert.equal(dirtyCount(phone), 0);
});

test("private notes changed on two devices wait for the key, without stopping the rest", async () => {
  const secret = note("Secret", { body: "start" });
  const { phone, laptop } = await twoDevices(note("Hello"));
  phone.open = laptop.open = true;
  await phone.put(secret, true);
  await phone.sync();
  await laptop.sync();
  await phone.put({ ...secret, body: "phone" }, true);
  await laptop.put({ ...secret, body: "laptop" }, true);
  phone.open = false;
  await laptop.sync();
  await phone.save(note("Second"));
  await phone.sync();
  await laptop.sync();
  assert.deepEqual(laptop.titles(), ["Hello", "Second"]);
  assert.equal(dirtyCount(phone), 1);

  phone.open = true;
  await phone.sync();
  await laptop.sync();
  for (const side of [phone, laptop]) {
    assert.deepEqual(side.hidden.notes.map((item) => item.body).sort(), ["laptop", "phone"]);
    assert.equal(dirtyCount(side), 0);
  }
});

test("a private note deleted on one device goes from the other, also while locked", async () => {
  const { phone, laptop } = await twoDevices(note("Hello"));
  phone.open = true;
  const secret = note("Secret");
  await phone.put(secret, true);
  await phone.sync();
  await laptop.sync();
  await phone.remove(secret.id);
  await phone.sync();
  await laptop.sync();
  assert.equal(laptop.records.has(secret.id), false);
  assert.deepEqual(laptop.titles(), ["Hello"]);
});
