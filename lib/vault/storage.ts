import type { VaultLock } from "./crypto";

/**
 * Where the locked vault is kept. For now this is the browser's own database on this device.
 * The online database gets the same functions, so the rest of the app doesn't change.
 * Only locked text comes in here.
 */

export type StoredRecord = { id: string; sealed: string };

// Not the app's name: renaming the app must not lose the notes.
const DATABASE = "vault";
const LOCK = "lock";
const RECORDS = "records";

const done = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

let connection: Promise<IDBDatabase> | null = null;

function connect(): Promise<IDBDatabase> {
  connection ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(LOCK);
      request.result.createObjectStore(RECORDS, { keyPath: "id" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  }).catch((error) => {
    connection = null;
    throw error;
  });
  return connection;
}

/** Runs `work` in one transaction: everything is saved, or nothing. */
async function write(stores: string[], work: (transaction: IDBTransaction) => void): Promise<void> {
  const database = await connect();
  await new Promise<void>((resolve, reject) => {
    const transaction = database.transaction(stores, "readwrite");
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error);
    work(transaction);
  });
}

export async function readLock(): Promise<VaultLock | null> {
  const database = await connect();
  return (await done(database.transaction(LOCK).objectStore(LOCK).get("lock"))) ?? null;
}

/** Never replaces an existing vault by accident: `add` fails when there already is one. */
export const createLock = (lock: VaultLock) => write([LOCK], (tx) => void tx.objectStore(LOCK).add(lock, "lock"));
export const replaceLock = (lock: VaultLock) => write([LOCK], (tx) => void tx.objectStore(LOCK).put(lock, "lock"));

export async function readRecords(): Promise<StoredRecord[]> {
  const database = await connect();
  return done(database.transaction(RECORDS).objectStore(RECORDS).getAll());
}

export const writeRecords = (save: StoredRecord[], remove: string[]) =>
  write([RECORDS], (tx) => {
    const records = tx.objectStore(RECORDS);
    for (const record of save) records.put(record);
    for (const id of remove) records.delete(id);
  });
