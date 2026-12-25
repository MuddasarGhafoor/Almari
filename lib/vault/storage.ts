import type { SealedPin, VaultLock } from "./crypto";
import type { LocalRecord, RecordStore } from "./sync";

/**
 * The copy of the locked notes on this device, in the browser's own database. The app opens from
 * this copy and works without a connection. Only locked text comes in here.
 */

/**
 * The account that is signed in on this device. `key` is the vault key, which opens the normal
 * notes. The browser can use it but not read it out, and it goes away when the device is signed
 * out. The private key is never stored.
 */
export type Account = { userId: string; email: string; lock: VaultLock; pin: SealedPin | null; key?: CryptoKey };

// Not the app's name: renaming the app must not lose anything.
const DATABASE = "vault-account";
const INFO = "info";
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
      request.result.createObjectStore(INFO);
      request.result.createObjectStore(RECORDS, { keyPath: "id" }).createIndex("dirty", "dirty");
    };
    request.onsuccess = () => {
      request.result.onclose = () => (connection = null);
      resolve(request.result);
    };
    request.onerror = () => reject(request.error);
  }).catch((error) => {
    connection = null;
    throw error;
  });
  return connection;
}

/** Runs `work` in one transaction: everything is saved, or nothing. */
async function write(work: (info: IDBObjectStore, records: IDBObjectStore) => void): Promise<void> {
  const database = await connect();
  await new Promise<void>((resolve, reject) => {
    const transaction = database.transaction([INFO, RECORDS], "readwrite");
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error ?? new Error("Not saved."));
    work(transaction.objectStore(INFO), transaction.objectStore(RECORDS));
  });
}

const info = async <T>(key: string): Promise<T | undefined> =>
  done((await connect()).transaction(INFO).objectStore(INFO).get(key));

/** One at a time, in the order asked for, across all open tabs. */
export const exclusive = <T>(work: () => Promise<T>): Promise<T> => navigator.locks.request("vault-store", work) as Promise<T>;

export const readAccount = async () => (await info<Account>("account")) ?? null;
export const updateAccount = (account: Account) => write((store) => void store.put(account, "account"));

/** Signing in: starts with an empty copy. */
export const startAccount = (account: Account) =>
  write((store, records) => {
    records.clear();
    store.clear();
    store.put(account, "account");
  });

/** Signing out: nothing stays on the device. */
export const clearAccount = () =>
  write((store, records) => {
    records.clear();
    store.clear();
  });

export async function readRecords(): Promise<LocalRecord[]> {
  return done((await connect()).transaction(RECORDS).objectStore(RECORDS).getAll());
}

/** The records of one account. Refuses to save once that account was signed out, also by another tab. */
export function recordStore(userId: string): RecordStore {
  return {
    async read(ids) {
      const records = (await connect()).transaction(RECORDS).objectStore(RECORDS);
      const found = await Promise.all(ids.map((id) => done<LocalRecord | undefined>(records.get(id))));
      return new Map(found.flatMap((record) => (record ? [[record.id, record] as const] : [])));
    },
    dirty: async () => done((await connect()).transaction(RECORDS).objectStore(RECORDS).index("dirty").getAll(1)),
    cursor: async () => (await info<number>("cursor")) ?? 0,
    write: ({ put, drop = [], cursor }) =>
      write((store, records) => {
        const account = store.get("account");
        account.onsuccess = () => {
          if (account.result?.userId !== userId) return store.transaction.abort();
          for (const record of put) records.put(record);
          for (const id of drop) records.delete(id);
          if (cursor !== undefined) store.put(cursor, "cursor");
        };
      }),
  };
}
