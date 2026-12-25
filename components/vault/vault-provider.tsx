"use client";

import { createContext, use, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { useAutoLock } from "@/components/vault/auto-lock";
import { enterPrivate, leavePrivate, watchPrivateAddress } from "@/components/vault/use-place";
import { ApiError, call, OfflineError } from "@/lib/vault/api";
import {
  addPrivate,
  changePassword,
  createPin,
  createVault,
  isPrivate,
  lockRecord,
  passwordKeys,
  pinProof,
  recoveryProof,
  unlockPrivate,
  unlockRecord,
  unlockVault,
  unlockWithPin,
  WrongSecretError,
  type SpaceKeys,
  type VaultKey,
} from "@/lib/vault/crypto";
import { applyChange, expiredNotes, groupItems, type Change, type Note, type VaultData, type VaultItem } from "@/lib/vault/model";
import { MAX_SEALED, type SignedIn } from "@/lib/vault/protocol";
import type { Task } from "@/lib/vault/tasks";
import {
  clearAccount,
  exclusive,
  readAccount,
  readRecords,
  recordStore,
  startAccount,
  updateAccount,
  type Account,
} from "@/lib/vault/storage";
import { saveLocally, syncVault, type LocalRecord, type Update } from "@/lib/vault/sync";

/**
 * There are two spaces: the normal notes, open as long as the device is signed in, and the private
 * notes, open only after the PIN or password. `private` is there while they are open, and then
 * the whole app shows them instead. Its key and readable notes live only here, in memory: locking,
 * closing or reloading the page forgets them.
 */
type OpenState = {
  status: "open";
  account: Account;
  key: CryptoKey;
  data: VaultData;
  private: { key: CryptoKey; data: VaultData } | null;
  /** Shown once, after making the account */
  recoveryKey?: string;
};
type State =
  | { status: "loading" | "unavailable" | "signed-out" }
  /** The account is on this device, but not its key: the password is needed. */
  | { status: "locked"; account: Account; notice?: string }
  | OpenState;

export type SyncState =
  | { status: "first" | "syncing" | "synced" | "offline" }
  | { status: "problem"; message: string };

const SAVE_DELAY = 800;
const CHECK_EVERY = 20_000;

const StateContext = createContext<State>({ status: "loading" });
const SyncContext = createContext<SyncState>({ status: "synced" });
/** `checking` is true while someone waits for a sync they asked for. */
const SyncNowContext = createContext<{ checking: boolean; syncNow: () => void }>({ checking: false, syncNow: () => {} });
const ActionsContext = createContext<Actions | null>(null);
const OpenContext = createContext<OpenVault | null>(null);

type Actions = ReturnType<typeof makeActions> & {
  /** Shows the private notes. The key comes from the PIN or the password. */
  openPrivate: (key: CryptoKey) => Promise<void>;
  /** Back to the normal notes, in every tab. */
  lockPrivate: () => void;
};

/** The space on the screen */
type OpenVault = {
  data: VaultData;
  isPrivate: boolean;
  commit: (change: Partial<Change>) => void;
  /** To the other space. Moving into the private notes needs their key. */
  moveNotes: (notes: (Note | Task)[], privateKey?: CryptoKey) => void;
  /** Tells when another device or tab changed an item. */
  watch: (id: string, listener: (item: VaultItem) => void) => () => void;
};

type Message = { ids: string[] } | { account: true } | { lock: true };

const isSignedOut = (error: unknown) => error instanceof ApiError && error.status === 401;

/** What is in the records, as far as the keys can open them. */
async function readable(keys: SpaceKeys, records: Pick<LocalRecord, "id" | "sealed">[]): Promise<Update[]> {
  let unreadable = 0;
  const updates = await Promise.all(
    records.map(async ({ id, sealed }): Promise<Update | null> => {
      const secret = sealed !== null && isPrivate(sealed);
      const key = secret ? keys.private : keys.normal;
      if (!sealed || !key) return { id, private: secret, item: null };
      try {
        return { id, private: secret, item: await unlockRecord<VaultItem>(key, id, sealed) };
      } catch {
        unreadable += 1;
        return null;
      }
    }),
  );
  if (unreadable > 0) toast.error(`${unreadable} saved ${unreadable === 1 ? "item" : "items"} couldn't be read.`);
  return updates.filter((update) => update !== null);
}

/** Everything in one space. Call inside `exclusive`. */
async function readSpace(keys: SpaceKeys, secret: boolean): Promise<VaultData> {
  const records = (await readRecords()).filter(
    ({ sealed, waiting }) =>
      sealed !== null &&
      isPrivate(sealed) === secret &&
      // Moved to private on another device while it was changed here.
      (secret || !waiting || !isPrivate(waiting.sealed)),
  );
  return groupItems((await readable(keys, records)).flatMap((update) => update.item ?? []));
}

/** Shows new versions, each in its own space. */
function withUpdates(state: OpenState, updates: Update[]): OpenState {
  const next = (data: VaultData, secret: boolean) => {
    const save = updates.flatMap((update) => (update.private === secret && update.item ? [update.item] : []));
    const saved = new Set(save.map((item) => item.id));
    return applyChange(data, { save, remove: updates.flatMap(({ id }) => (saved.has(id) ? [] : [id])) });
  };
  return {
    ...state,
    data: next(state.data, false),
    private: state.private && { ...state.private, data: next(state.private.data, true) },
  };
}

type Set = React.Dispatch<React.SetStateAction<State>>;
type Tools = {
  set: Set;
  tell: (message: Message) => void;
  reauth: React.RefObject<string | null>;
  forgetDevice: () => Promise<void>;
};

async function openAccount(account: Account, set: Set, recoveryKey?: string) {
  const { key } = account;
  if (!key) return set({ status: "locked", account });
  // Waits for saves that are still going on.
  const data = await exclusive(() => readSpace({ normal: key, private: null }, false));
  set({ status: "open", account, key, data, private: null, recoveryKey });
}

/** Everything around the account. `account` is the one on this device, if any. */
function makeActions(account: Account | null, { set, tell, reauth, forgetDevice }: Tools) {
  const needAccount = () => {
    if (!account) throw new Error("Nobody is signed in.");
    return account;
  };
  const needKey = () => {
    const { key } = needAccount();
    if (!key) throw new Error("The notes are locked.");
    return key;
  };

  /** After signing in. Changes on this device that aren't online yet stay, if it's the same account. */
  const start = async (signedIn: SignedIn, key: CryptoKey, recoveryKey?: string) => {
    const next: Account = { ...signedIn, key };
    await exclusive(async () =>
      (await readAccount())?.userId === next.userId ? updateAccount(next) : startAccount(next),
    );
    tell({ account: true });
    // Asks the browser not to clear the notes when it runs low on space.
    void navigator.storage?.persist?.();
    await openAccount(next, set, recoveryKey);
  };

  const save = async (part: Partial<Account>) => {
    const { userId } = needAccount();
    const next = await exclusive(async () => {
      const now = await readAccount();
      if (now?.userId !== userId) throw new Error("Another account is signed in.");
      const changed = { ...now, ...part };
      await updateAccount(changed);
      return changed;
    });
    tell({ account: true });
    set((current) => ("account" in current ? { ...current, account: next } : current));
  };

  /** For requests that need to be signed in. */
  const online = async <T,>(request: Promise<T>) => {
    try {
      return await request;
    } catch (error) {
      if (isSignedOut(error)) await forgetDevice();
      throw error;
    }
  };

  /** Checks a password with the server. */
  const signInOnline = async (email: string, password: string) => {
    const keys = await passwordKeys(password, await call("prelogin", { email }));
    const signedIn = await call("sign-in", { email, authKey: keys.authKey });
    return { signedIn, vault: await unlockVault(signedIn.lock, keys) };
  };

  return {
    sendCode: (email: string) => call("send-code", { email }),

    async signUp(email: string, code: string, password: string) {
      const vault = await createVault(password);
      const { authKey, lock } = vault;
      const next = await call("sign-up", { email, code, authKey, recoveryProof: vault.recoveryProof, lock });
      await start(next, vault.key, vault.recoveryKey);
    },
    recoveryKeySaved: () => set((current) => (current.status === "open" ? { ...current, recoveryKey: undefined } : current)),

    async signIn(email: string, password: string) {
      const { signedIn, vault } = await signInOnline(email, password);
      await start(signedIn, vault.key);
    },

    /** Forgot the password: sets a new one and signs out every other device. */
    async recover(email: string, recoveryKey: string, newPassword: string) {
      const proof = await recoveryProof(recoveryKey);
      const { lock } = await call("recover-start", { email, recoveryProof: proof });
      const vault = await changePassword(lock, { recoveryKey }, newPassword);
      const next = await call("recover-finish", { email, recoveryProof: proof, authKey: vault.authKey, lock: vault.lock });
      await start(next, vault.key);
    },

    /** This device was signed out. Without internet, the password still opens what is on it. */
    async unlock(password: string) {
      const { userId, email, lock } = needAccount();
      try {
        const { signedIn, vault } = await signInOnline(email, password);
        return await start(signedIn, vault.key);
      } catch (error) {
        if (error instanceof ApiError && error.status === 400) throw new WrongSecretError();
        if (!(error instanceof OfflineError)) throw error;
      }
      const keys = await passwordKeys(password, lock);
      const vault = await unlockVault(lock, keys);
      // The first sync signs in again with this.
      reauth.current = keys.authKey;
      await start({ userId, email, lock, pin: null }, vault.key);
    },

    /** Another device can have changed the PIN or password. */
    refresh: async () => save(await online(call("account", {}))),

    /** The key of the private notes, or what to say when the PIN is wrong. Without a PIN, `account.pin` is gone too. */
    async tryPin(pin: string): Promise<{ key: CryptoKey } | { problem: string }> {
      const key = needKey();
      let lock = needAccount().pin;
      while (lock) {
        const reply = await online(call("check-pin", { id: lock.id, proof: await pinProof(key, lock, pin) }));
        if (reply.secret) return { key: (await unlockWithPin(key, lock, reply.secret)).key };
        if (reply.pin?.id === lock.id) {
          return { problem: `Wrong PIN. ${reply.triesLeft} ${reply.triesLeft === 1 ? "try" : "tries"} left.` };
        }
        // Another PIN was set on another device: these digits can be that one.
        await save({ pin: reply.pin });
        lock = reply.pin;
      }
      return { problem: "" };
    },

    /**
     * The key of the private notes. An account from before private notes first gets one, together
     * with a new recovery key; only `finish` saves that, so nothing changes until it was written down.
     */
    async privateByPassword(password: string): Promise<{ key: VaultKey; recovery?: { key: string; finish: () => Promise<void> } }> {
      const { lock } = needAccount();
      if (lock.private) return { key: await unlockPrivate(lock, { password }) };

      const now = await online(call("account", {}));
      const keys = await passwordKeys(password, now.lock);
      if (now.lock.private) {
        const key = await unlockPrivate(now.lock, keys);
        await save(now);
        return { key };
      }
      const made = await addPrivate(now.lock, keys);
      const finish = async () => {
        await online(call("add-private", { authKey: keys.authKey, recoveryProof: made.recoveryProof, lock: { ...made.lock, private: made.lock.private! } }));
        await save({ lock: made.lock });
      };
      return { key: made.key, recovery: { key: made.recoveryKey, finish } };
    },

    async setPin({ raw }: Pick<VaultKey, "raw">, pin: string) {
      const { lock, proof, secret } = await createPin(needKey(), raw, pin);
      await online(call("set-pin", { ...lock, proof, secret }));
      await save({ pin: lock });
    },

    async changePassword(password: string, newPassword: string) {
      const { lock } = await online(call("account", {}));
      const keys = await passwordKeys(password, lock);
      const next = await changePassword(lock, keys, newPassword);
      await online(call("change-password", { authKey: keys.authKey, newAuthKey: next.authKey, lock: next.lock }));
      await save({ lock: next.lock });
    },

    unsynced: async () => (await recordStore(needAccount().userId).dirty()).length,

    async signOut() {
      await call("sign-out", {});
      await exclusive(clearAccount);
      tell({ account: true });
      set({ status: "signed-out" });
    },

    async deleteAccount(password: string) {
      const { authKey } = await passwordKeys(password, needAccount().lock);
      await online(call("delete-account", { authKey }));
      await exclusive(clearAccount);
      tell({ account: true });
      set({ status: "signed-out" });
    },
  };
}

export function VaultProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<State>({ status: "loading" });
  const [sync, setSync] = useState<SyncState>({ status: "synced" });
  const waiting = useRef(0);
  const channel = useRef<BroadcastChannel>(undefined);
  const reauth = useRef<string | null>(null);
  /** The same as in the state, for work that is going on */
  const privateKey = useRef<CryptoKey | null>(null);
  const watchers = useRef(new Map<string, (item: VaultItem) => void>());
  const syncSoon = useRef<(delay?: number) => void>(() => {});
  const runSync = useRef<() => Promise<void>>(async () => {});
  const [checking, setChecking] = useState(false);

  const tell = useCallback((message: Message) => channel.current?.postMessage(message), []);

  const show = useCallback((updates: Update[]) => {
    setState((current) => (current.status === "open" ? withUpdates(current, updates) : current));
    const secret = privateKey.current !== null;
    for (const update of updates) if (update.item && update.private === secret) watchers.current.get(update.id)?.(update.item);
  }, []);

  /** The server signed this device out: from now on, only the password opens the notes here. */
  const forgetDevice = useCallback(async () => {
    const next = await exclusive(async () => {
      const account = await readAccount();
      if (!account?.key) return null;
      const locked: Account = { ...account, key: undefined };
      await updateAccount(locked);
      return locked;
    });
    if (!next) return;
    tell({ account: true });
    toast.dismiss();
    setState({ status: "locked", account: next, notice: "This device was signed out. Enter your password to open your notes." });
  }, [tell]);

  const isPrivateOpen = state.status === "open" && state.private !== null;
  const lockHere = useCallback(() => {
    if (!privateKey.current) return;
    privateKey.current = null;
    // They can name private notes and categories, and their Undo belongs to the private notes.
    toast.dismiss();
    setState((current) => (current.status === "open" ? { ...current, private: null } : current));
    leavePrivate();
  }, []);
  useAutoLock(isPrivateOpen, () => {
    lockHere();
    toast("Private notes locked");
  });
  // Before the screen is drawn, so the colors change together with the notes.
  useLayoutEffect(() => {
    document.documentElement.toggleAttribute("data-private", isPrivateOpen);
    return () => document.documentElement.removeAttribute("data-private");
  }, [isPrivateOpen]);
  useEffect(() => {
    // Signed out, or another account.
    if (!isPrivateOpen) privateKey.current = null;
    return watchPrivateAddress(isPrivateOpen, lockHere);
  }, [isPrivateOpen, lockHere]);

  useEffect(() => {
    if (!navigator.locks || !globalThis.crypto?.subtle) {
      queueMicrotask(() => setState({ status: "unavailable" }));
      return;
    }
    readAccount()
      .then((account) => (account ? openAccount(account, setState) : setState({ status: "signed-out" })))
      .catch(() => setState({ status: "unavailable" }));
    const warnWhileSaving = (event: BeforeUnloadEvent) => {
      if (waiting.current > 0) event.preventDefault();
    };
    window.addEventListener("beforeunload", warnWhileSaving);
    return () => window.removeEventListener("beforeunload", warnWhileSaving);
  }, []);

  const key = state.status === "open" ? state.key : null;
  const account = "account" in state ? state.account : null;
  const userId = account?.userId ?? null;

  // Other tabs of this browser.
  useEffect(() => {
    const listener = new BroadcastChannel("vault");
    channel.current = listener;
    listener.onmessage = async ({ data: message }: MessageEvent<Message>) => {
      if ("lock" in message) lockHere();
      else if ("account" in message) {
        const now = await readAccount();
        if (!now) setState({ status: "signed-out" });
        else if (!now.key) setState((current) => (current.status === "locked" ? current : { status: "locked", account: now }));
        else if (key && userId === now.userId) setState((current) => ("account" in current ? { ...current, account: now } : current));
        else await openAccount(now, setState);
      } else if (key && userId) {
        await exclusive(async () => {
          const records = await recordStore(userId).read(message.ids);
          const gone = message.ids.filter((id) => !records.has(id)).map((id) => ({ id, sealed: null }));
          show(await readable({ normal: key, private: privateKey.current }, [...records.values(), ...gone]));
        });
      }
    };
    return () => listener.close();
  }, [key, userId, show, lockHere]);

  // Keeps this device and the server the same while the vault is open.
  useEffect(() => {
    if (!key || !userId) return;
    const store = recordStore(userId);
    let stopped = false;
    let running = false;
    let again = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const send: Parameters<typeof syncVault>[0]["send"] = async (request) => {
      try {
        return await call("sync", request);
      } catch (error) {
        const authKey = reauth.current;
        reauth.current = null;
        if (!isSignedOut(error) || !authKey) throw error;
        await call("sign-in", { email: (await readAccount())!.email, authKey }).catch(() => {
          throw error;
        });
        return call("sync", request);
      }
    };

    const run = async () => {
      if (stopped) return;
      if (running) {
        again = true;
        return;
      }
      running = true;
      again = false;
      try {
        await navigator.locks.request("vault-sync", () =>
          syncVault({
            store,
            keys: () => ({ normal: key, private: privateKey.current }),
            send,
            exclusive,
            onChange: (updates, copies) => {
              tell({ ids: updates.map((update) => update.id) });
              if (stopped) return;
              show(updates);
              if (copies > 0) toast("Something was changed on two devices. Both versions are kept.");
            },
          }),
        );
        reauth.current = null;
        if (!stopped) setSync({ status: "synced" });
      } catch (error) {
        if (stopped) return;
        if (error instanceof OfflineError) setSync({ status: "offline" });
        else if (isSignedOut(error)) await forgetDevice();
        else {
          console.error("[sync]", error);
          const message = error instanceof ApiError ? error.message : "Your notes are safe here, but couldn't go online.";
          setSync({ status: "problem", message });
        }
      } finally {
        running = false;
        if (again) void run();
      }
    };

    syncSoon.current = (delay = 0) => {
      clearTimeout(timer);
      timer = setTimeout(run, delay);
    };
    runSync.current = run;
    const onShow = () => {
      if (document.visibilityState === "visible") void run();
    };
    const onOffline = () => setSync({ status: "offline" });

    void store.cursor().then((cursor) => {
      if (stopped) return;
      setSync({ status: cursor === 0 ? "first" : "syncing" });
      void run();
    });
    const interval = setInterval(onShow, CHECK_EVERY);
    document.addEventListener("visibilitychange", onShow);
    window.addEventListener("focus", onShow);
    window.addEventListener("online", onShow);
    window.addEventListener("offline", onOffline);
    return () => {
      // The last changes still go online.
      void run();
      stopped = true;
      syncSoon.current = () => {};
      runSync.current = async () => {};
      clearTimeout(timer);
      clearInterval(interval);
      document.removeEventListener("visibilitychange", onShow);
      window.removeEventListener("focus", onShow);
      window.removeEventListener("online", onShow);
      window.removeEventListener("offline", onOffline);
    };
  }, [key, userId, show, tell, forgetDevice]);

  /** Saves in one space. `moved` = the items may come from the other one. */
  const write = useCallback(
    (key: CryptoKey, secret: boolean, { save = [], remove = [] }: Partial<Change>, moved = false) => {
      if (!userId || (save.length === 0 && remove.length === 0)) return;
      const updates: Update[] = [
        ...save.map((item) => ({ id: item.id, private: secret, item })),
        ...remove.map((id) => ({ id, private: secret, item: null })),
      ];
      setState((current) => (current.status === "open" ? withUpdates(current, updates) : current));
      setSync((current) => (current.status === "synced" ? { status: "syncing" } : current));
      waiting.current += 1;
      exclusive(async () => {
        const sealed = await Promise.all(
          save.map(async (item) => ({ id: item.id, sealed: await lockRecord(key, item.id, item, secret) })),
        );
        if (sealed.some((record) => record.sealed.length > MAX_SEALED)) throw new TooLongError();
        await saveLocally(recordStore(userId), [...sealed, ...remove.map((id) => ({ id, sealed: null }))], moved);
      })
        .then(() => {
          tell({ ids: updates.map((update) => update.id) });
          syncSoon.current(SAVE_DELAY);
        })
        .catch((error) => {
          if (error instanceof TooLongError) {
            toast.error("This is too long to save. Move part of it to another note.");
            return;
          }
          console.error("[vault] Could not save.", error);
          toast.error("Your last change couldn't be saved. Copy it somewhere safe and reload the page.");
        })
        .finally(() => {
          waiting.current -= 1;
        });
    },
    [userId, tell],
  );

  const openSpace = state.status === "open" ? (state.private ?? state) : null;
  const data = openSpace?.data ?? null;
  const spaceKey = openSpace?.key ?? null;
  const commit = useCallback(
    (change: Partial<Change>) => {
      if (spaceKey) write(spaceKey, isPrivateOpen, change);
    },
    [spaceKey, isPrivateOpen, write],
  );

  const moveNotes = useCallback(
    (notes: (Note | Task)[], given?: CryptoKey) => {
      const secret = isPrivateOpen ? spaceKey : given;
      if (!key || !secret || notes.length === 0) return;
      const move = (list: (Note | Task)[], toPrivate: boolean) => write(toPrivate ? secret : key, toPrivate, { save: list }, true);
      // Each space has its own categories.
      move(notes.map((note) => ({ ...note, categoryId: null })), !isPrivateOpen);
      const what = notes.length > 1 ? `${notes.length} notes moved` : "Moved";
      toast(`${what} ${isPrivateOpen ? "to your normal notes" : "to your private notes"}`, {
        action: { label: "Undo", onClick: () => move(notes, isPrivateOpen) },
      });
    },
    [key, spaceKey, isPrivateOpen, write],
  );

  // Notes that were in the trash for 30 days.
  const upToDate = sync.status === "synced";
  useEffect(() => {
    if (!data || !upToDate) return;
    const expired = expiredNotes(data);
    if (expired.length > 0) commit({ remove: expired });
  }, [data, upToDate, commit]);

  const watch = useCallback((id: string, listener: (item: VaultItem) => void) => {
    watchers.current.set(id, listener);
    return () => void watchers.current.delete(id);
  }, []);

  const actions = useMemo<Actions>(
    () => ({
      ...makeActions(account, { set: setState, tell, reauth, forgetDevice }),
      openPrivate: async (secret) => {
        if (!key) return;
        // Inside `exclusive`, so no change can come in between reading and showing.
        await exclusive(async () => {
          const data = await readSpace({ normal: key, private: secret }, true);
          privateKey.current = secret;
          setState((current) => (current.status === "open" ? { ...current, private: { key: secret, data } } : current));
        });
        toast.dismiss();
        enterPrivate();
        // Combines what had to wait for the key.
        syncSoon.current();
      },
      lockPrivate: () => {
        lockHere();
        tell({ lock: true });
      },
    }),
    [account, key, tell, forgetDevice, lockHere],
  );
  const syncNow = useCallback(async () => {
    setChecking(true);
    // Long enough to see that something happened.
    await Promise.all([runSync.current(), new Promise((resolve) => setTimeout(resolve, 700))]);
    setChecking(false);
  }, []);
  const syncControl = useMemo(() => ({ checking, syncNow }), [checking, syncNow]);
  const open = useMemo(
    () => (data ? { data, isPrivate: isPrivateOpen, commit, moveNotes, watch } : null),
    [data, isPrivateOpen, commit, moveNotes, watch],
  );

  return (
    <StateContext value={state}>
      <ActionsContext value={actions}>
        <SyncContext value={sync}>
          <SyncNowContext value={syncControl}>
            <OpenContext value={open}>{children}</OpenContext>
          </SyncNowContext>
        </SyncContext>
      </ActionsContext>
    </StateContext>
  );
}

class TooLongError extends Error {}

export const useVaultState = () => use(StateContext);
export const useSyncState = () => use(SyncContext);
export const useSyncNow = () => use(SyncNowContext);

export function useVaultActions() {
  const actions = use(ActionsContext);
  if (!actions) throw new Error("useVaultActions needs a VaultProvider.");
  return actions;
}

/** The readable notes and how to change them. Only for screens shown while the vault is open. */
export function useVault(): OpenVault {
  const open = use(OpenContext);
  if (!open) throw new Error("useVault needs an open vault.");
  return open;
}
