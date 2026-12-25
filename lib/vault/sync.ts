import { isPrivate, lockRecord, unlockRecord, type SpaceKeys } from "./crypto.ts";
import { mergeVersions, type VaultItem } from "./model.ts";
import type { RequestOf, SyncReply } from "./protocol.ts";

/**
 * Keeps this device and the server the same. Changes are always saved on the device first and
 * marked `dirty` until the server has them, so nothing depends on the connection.
 *
 * Normal and private items are together here. Private ones are stored and sent like any other,
 * also while they are locked. Only combining two versions needs their key: that waits then.
 */

export type LocalRecord = {
  id: string;
  /** null = deleted here, the server doesn't know yet */
  sealed: string | null;
  /** The server's revision this version is based on; 0 = the server never had it */
  revision: number;
  dirty: 0 | 1;
  /** While dirty: what it was at that revision, to combine it with changes from other devices */
  base?: string | null;
  /** While dirty: another version, to be combined with this one once the private notes are open */
  waiting?: { sealed: string; revision: number };
};

/** What an item is now and in which space, for the screen. null = gone, or private and locked. */
export type Update = { id: string; private: boolean; item: VaultItem | null };

const inPrivate = (sealed: string | null | undefined) => Boolean(sealed && isPrivate(sealed));
/** An item that went to the other space leaves nothing readable of its old version on the device. */
const baseOf = (base: string | null | undefined, sealed: string | null) =>
  base && sealed && inPrivate(base) !== inPrivate(sealed) ? null : base;

export type RecordStore = {
  read: (ids: string[]) => Promise<Map<string, LocalRecord>>;
  dirty: () => Promise<LocalRecord[]>;
  cursor: () => Promise<number>;
  /** Everything at once or nothing. */
  write: (change: { put: LocalRecord[]; drop?: string[]; cursor?: number }) => Promise<void>;
};

/** One request may not get too big. Loosely the limits in protocol.ts. */
const PUSH_COUNT = 200;
const PUSH_BYTES = 1_500_000;

/** Saves changes on this device. `moved` = they may go to the other space. Call inside `exclusive`. */
export async function saveLocally(store: RecordStore, changes: { id: string; sealed: string | null }[], moved = false) {
  const current = await store.read(changes.map((change) => change.id));
  const put = changes.map(({ id, sealed }): LocalRecord => {
    const old = current.get(id);
    const revision = old?.revision ?? 0;
    // Edited here just after another device or tab moved it: never put it back by accident.
    const waiting =
      old?.sealed && sealed && !moved && inPrivate(old.sealed) !== inPrivate(sealed)
        ? { sealed: old.sealed, revision }
        : old?.waiting;
    return { id, sealed, revision, dirty: 1, base: baseOf(old?.dirty ? old.base : (old?.sealed ?? null), sealed), waiting };
  });
  await store.write({ put });
}

type SyncOptions = {
  store: RecordStore;
  /** Asked every time, because the private notes can be locked or opened at any moment. */
  keys: () => SpaceKeys;
  send: (request: RequestOf<"sync">) => Promise<SyncReply>;
  /** Runs work on the store one at a time, together with saves and other tabs. */
  exclusive: <T>(work: () => Promise<T>) => Promise<T>;
  /** New versions for the screen. `copies` = notes that were changed on two devices. */
  onChange: (updates: Update[], copies: number) => void;
};

/** Sends what's new here and fetches what's new there, until both are the same. */
export async function syncVault({ store, keys, send, exclusive, onChange }: SyncOptions): Promise<void> {
  const apply = async (sent: LocalRecord[], reply: Pick<SyncReply, "accepted" | "records"> & { cursor?: number }) => {
    const { updates, copies } = await applyReply(store, keys(), sent, reply);
    if (updates.length > 0) onChange(updates, copies);
  };

  if (keys().private) {
    await exclusive(async () => {
      const records = (await store.dirty()).flatMap(({ id, waiting }) => (waiting ? [{ id, ...waiting }] : []));
      if (records.length > 0) await apply([], { accepted: [], records });
    });
  }
  for (let stuck = 0; stuck < 5; ) {
    const { since, sent } = await exclusive(async () => ({ since: await store.cursor(), sent: firstBatch(await ready(store)) }));
    const reply = await send({
      since,
      changes: sent.map((record) => ({ id: record.id, sealed: record.sealed, base: record.revision })),
    });
    const left = await exclusive(async () => {
      await apply(sent, reply);
      return (await ready(store)).length;
    });
    if (!reply.more && left === 0) return;
    if (reply.accepted.length === 0 && reply.cursor === since) stuck += 1;
  }
  throw new Error("Syncing doesn't get any further.");
}

/** What can be sent now */
const ready = async (store: RecordStore) => (await store.dirty()).filter((record) => !record.waiting);

function firstBatch(records: LocalRecord[]): LocalRecord[] {
  let bytes = 0;
  const end = records.findIndex((record, index) => {
    bytes += record.sealed?.length ?? 0;
    return index > 0 && (index >= PUSH_COUNT || bytes > PUSH_BYTES);
  });
  return end === -1 ? records : records.slice(0, end);
}

async function applyReply(
  store: RecordStore,
  keys: SpaceKeys,
  sent: LocalRecord[],
  reply: Pick<SyncReply, "accepted" | "records"> & { cursor?: number },
) {
  const local = await store.read([...reply.accepted, ...reply.records].map((record) => record.id));
  const sentById = new Map(sent.map((record) => [record.id, record]));
  const put: LocalRecord[] = [];
  const drop: string[] = [];
  const updates: Update[] = [];
  let copies = 0;

  const keep = (id: string, sealed: string | null, revision: number) => {
    if (sealed === null) drop.push(id);
    else put.push({ id, sealed, revision, dirty: 0 });
  };
  const keyFor = (secret: boolean) => {
    const key = secret ? keys.private : keys.normal;
    if (!key) throw new Error("The private notes are locked.");
    return key;
  };
  const read = async (id: string, sealed: string | null | undefined) =>
    sealed ? unlockRecord<VaultItem>(keyFor(isPrivate(sealed)), id, sealed) : null;
  /** Tells the screen about the server's version. One unreadable note must not stop the rest. */
  const show = async (id: string, sealed: string | null) => {
    const locked = inPrivate(sealed) && !keys.private;
    const item = locked ? null : await read(id, sealed).catch(() => undefined);
    if (item !== undefined) updates.push({ id, private: inPrivate(sealed), item });
  };

  for (const { id, revision } of reply.accepted) {
    const now = local.get(id);
    const saved = sentById.get(id);
    if (!now || !saved) continue;
    // Changed again while it was being sent? Then it stays dirty, based on what was just saved.
    if (now.sealed === saved.sealed) keep(id, now.sealed, revision);
    else put.push({ ...now, revision, base: baseOf(saved.sealed, now.sealed) });
  }

  for (const { id, sealed, revision } of reply.records) {
    const now = local.get(id);
    const isWaiting = now?.waiting?.sealed === sealed;
    if (now && !isWaiting && revision <= now.revision) continue;

    // Nothing changed here, or deleted here: an edit is stronger than a deletion.
    if (!now?.dirty || now.sealed === null) {
      keep(id, sealed, revision);
      if (now || sealed) await show(id, sealed);
      continue;
    }
    if (sealed === null) {
      put.push({ id, sealed: now.sealed, revision, dirty: 1, base: null });
      continue;
    }
    // In different spaces, it stays private.
    const secret = inPrivate(now.sealed) || inPrivate(sealed);
    if ((secret || inPrivate(now.base)) && !keys.private) {
      put.push({ ...now, waiting: { sealed, revision } });
      // Moved to private somewhere else, so it goes from this screen already.
      if (inPrivate(sealed)) updates.push({ id, private: true, item: null });
      continue;
    }

    const [base, ours, theirs] = await Promise.all([read(id, now.base), read(id, now.sealed), read(id, sealed)]);
    const { item, copy } = mergeVersions(base, ours, theirs);
    if (!item) continue;
    const key = keyFor(secret);
    if (inPrivate(sealed) === secret && JSON.stringify(item) === JSON.stringify(theirs)) keep(id, sealed, revision);
    else {
      const merged = await lockRecord(key, id, item, secret);
      put.push({ id, sealed: merged, revision, dirty: 1, base: baseOf(sealed, merged) });
    }
    updates.push({ id, private: secret, item });
    if (copy) {
      copies += 1;
      put.push({ id: copy.id, sealed: await lockRecord(key, copy.id, copy, secret), revision: 0, dirty: 1, base: null });
      updates.push({ id: copy.id, private: secret, item: copy });
    }
  }

  await store.write({ put, drop, cursor: reply.cursor });
  return { updates, copies };
}
