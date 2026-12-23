import type { VaultLock } from "./crypto";

/**
 * The first version of the app kept notes only in the browser, in a database called "vault".
 * This finds them, so they can be brought into an account. Can be removed once nobody has any.
 */

const DATABASE = "vault";

export type TestNotes = { lock: VaultLock; records: { id: string; sealed: string }[] };

const done = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

export async function findTestNotes(): Promise<TestNotes | null> {
  // Opening a database that isn't there would make it, so look first.
  if (!(await indexedDB.databases()).some((database) => database.name === DATABASE)) return null;
  const database = await done(indexedDB.open(DATABASE));
  try {
    if (!database.objectStoreNames.contains("lock")) return null;
    const lock = await done(database.transaction("lock").objectStore("lock").get("lock"));
    const records = await done(database.transaction("records").objectStore("records").getAll());
    return lock && records.length > 0 ? { lock, records } : null;
  } finally {
    database.close();
  }
}

export const deleteTestNotes = () => done(indexedDB.deleteDatabase(DATABASE));
