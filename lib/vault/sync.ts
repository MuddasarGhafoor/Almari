import { lockRecord, unlockRecord } from "./crypto.ts";
import { mergeVersions, type Change, type VaultItem } from "./model.ts";
import type { RequestOf, SyncReply } from "./protocol.ts";

/**
 * Keeps this device and the server the same. Changes are always saved on the device first and
 * marked `dirty` until the server has them, so nothing depends on the connection.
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
};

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

/** Saves changes on this device. Call inside `exclusive`. */
export async function saveLocally(store: RecordStore, changes: { id: string; sealed: string | null }[]) {
  const current = await store.read(changes.map((change) => change.id));
  const put = changes.map(({ id, sealed }): LocalRecord => {
    const old = current.get(id);
    return { id, sealed, revision: old?.revision ?? 0, dirty: 1, base: old?.dirty ? old.base : (old?.sealed ?? null) };
  });
  await store.write({ put });
}

type SyncOptions = {
  store: RecordStore;
  key: CryptoKey;
  send: (request: RequestOf<"sync">) => Promise<SyncReply>;
  /** Runs work on the store one at a time, together with saves and other tabs. */
  exclusive: <T>(work: () => Promise<T>) => Promise<T>;
  /** New versions for the screen. `copies` = notes that were changed on two devices. */
  onChange: (change: Change, copies: number) => void;
};

/** Sends what's new here and fetches what's new there, until both are the same. */
export async function syncVault({ store, key, send, exclusive, onChange }: SyncOptions): Promise<void> {
  for (let stuck = 0; stuck < 5; ) {
    const { since, sent } = await exclusive(async () => ({ since: await store.cursor(), sent: firstBatch(await store.dirty()) }));
    const reply = await send({
      since,
      changes: sent.map((record) => ({ id: record.id, sealed: record.sealed, base: record.revision })),
    });
    const left = await exclusive(async () => {
      const { change, copies } = await applyReply(store, key, sent, reply);
      if (change.save.length > 0 || change.remove.length > 0) onChange(change, copies);
      return (await store.dirty()).length;
    });
    if (!reply.more && left === 0) return;
    if (reply.accepted.length === 0 && reply.cursor === since) stuck += 1;
  }
  throw new Error("Syncing doesn't get any further.");
}

function firstBatch(records: LocalRecord[]): LocalRecord[] {
  let bytes = 0;
  const end = records.findIndex((record, index) => {
    bytes += record.sealed?.length ?? 0;
    return index > 0 && (index >= PUSH_COUNT || bytes > PUSH_BYTES);
  });
  return end === -1 ? records : records.slice(0, end);
}

async function applyReply(store: RecordStore, key: CryptoKey, sent: LocalRecord[], reply: SyncReply) {
  const local = await store.read([...reply.accepted, ...reply.records].map((record) => record.id));
  const sentById = new Map(sent.map((record) => [record.id, record]));
  const put: LocalRecord[] = [];
  const drop: string[] = [];
  const change: Change = { save: [], remove: [] };
  let copies = 0;

  const keep = (id: string, sealed: string | null, revision: number) => {
    if (sealed === null) drop.push(id);
    else put.push({ id, sealed, revision, dirty: 0 });
  };
  const read = async (id: string, sealed: string | null | undefined) =>
    sealed ? unlockRecord<VaultItem>(key, id, sealed) : null;

  for (const { id, revision } of reply.accepted) {
    const now = local.get(id);
    const saved = sentById.get(id);
    if (!now || !saved) continue;
    // Changed again while it was being sent? Then it stays dirty, based on what was just saved.
    if (now.sealed === saved.sealed) keep(id, now.sealed, revision);
    else put.push({ ...now, revision, base: saved.sealed });
  }

  for (const { id, sealed, revision } of reply.records) {
    const now = local.get(id);
    if (now && revision <= now.revision) continue;

    if (!now?.dirty) {
      keep(id, sealed, revision);
      if (sealed === null) {
        if (now) change.remove.push(id);
      } else {
        // One unreadable note must not stop the rest.
        const item = await read(id, sealed).catch(() => null);
        if (item) change.save.push(item);
      }
      continue;
    }

    const [base, ours, theirs] = await Promise.all([read(id, now.base), read(id, now.sealed), read(id, sealed)]);
    const { item, copy } = mergeVersions(base, ours, theirs);
    if (JSON.stringify(item) === JSON.stringify(theirs)) keep(id, sealed, revision);
    else put.push({ id, sealed: item && (await lockRecord(key, id, item)), revision, dirty: 1, base: sealed });
    if (item) change.save.push(item);
    else change.remove.push(id);
    if (copy) {
      copies += 1;
      put.push({ id: copy.id, sealed: await lockRecord(key, copy.id, copy), revision: 0, dirty: 1, base: null });
      change.save.push(copy);
    }
  }

  await store.write({ put, drop, cursor: reply.cursor });
  return { change, copies };
}
