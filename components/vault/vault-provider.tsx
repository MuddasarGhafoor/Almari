"use client";

import { createContext, use, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { ApiError, call, OfflineError } from "@/lib/vault/api";
import {
  changePassword,
  createPin,
  createVault,
  lockRecord,
  passwordKeys,
  pinProof,
  recoveryProof,
  unlockRecord,
  unlockVault,
  unlockWithPin,
  WrongSecretError,
  type VaultKey,
} from "@/lib/vault/crypto";
import { applyChange, expiredNotes, groupItems, type Change, type VaultData, type VaultItem } from "@/lib/vault/model";
import { MAX_SEALED } from "@/lib/vault/protocol";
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
import { saveLocally, syncVault } from "@/lib/vault/sync";

/** Shown once after signing in, before the notes. */
type Setup = { recoveryKey?: string; raw: VaultKey["raw"] };

/** The vault key and the readable notes live only here, in memory. Locking or closing the page forgets them. */
type State =
  | { status: "loading" | "unavailable" | "signed-out" }
  | { status: "locked"; account: Account; notice?: string }
  | { status: "open"; account: Account; key: CryptoKey; data: VaultData; setup?: Setup };

export type SyncState =
  | { status: "first" | "syncing" | "synced" | "offline" | "signed-out" }
  | { status: "problem"; message: string };

const SAVE_DELAY = 800;
const CHECK_EVERY = 20_000;

const StateContext = createContext<State>({ status: "loading" });
const SyncContext = createContext<SyncState>({ status: "synced" });
/** `checking` is true while someone waits for a sync they asked for. */
const SyncNowContext = createContext<{ checking: boolean; syncNow: () => void }>({ checking: false, syncNow: () => {} });
const ActionsContext = createContext<ReturnType<typeof makeActions> | null>(null);
const OpenContext = createContext<OpenVault | null>(null);

type OpenVault = {
  data: VaultData;
  commit: (change: Partial<Change>) => void;
  /** Tells when another device or tab changed an item. */
  watch: (id: string, listener: (item: VaultItem) => void) => () => void;
};

type Message = { ids: string[] } | { account: true };

async function readable(key: CryptoKey, records: { id: string; sealed: string | null }[]): Promise<VaultItem[]> {
  const results = await Promise.allSettled(
    records.flatMap((record) => (record.sealed ? [unlockRecord<VaultItem>(key, record.id, record.sealed)] : [])),
  );
  const items = results.flatMap((result) => (result.status === "fulfilled" ? [result.value] : []));
  const unreadable = results.length - items.length;
  if (unreadable > 0) toast.error(`${unreadable} saved ${unreadable === 1 ? "item" : "items"} couldn't be read.`);
  return items;
}

type Set = React.Dispatch<React.SetStateAction<State>>;
type Tools = { set: Set; tell: (message: Message) => void; reauth: React.RefObject<string | null> };

/** Everything around the account. `account` is the one on this device, if any. */
function makeActions(account: Account | null, { set, tell, reauth }: Tools) {
  const needAccount = () => {
    if (!account) throw new Error("Nobody is signed in.");
    return account;
  };

  const open = async (next: Account, key: CryptoKey, setup?: Setup) => {
    // Waits for saves that are still going on.
    const data = groupItems(await readable(key, await exclusive(readRecords)));
    set({ status: "open", account: next, key, data, setup });
  };

  /** After signing in. Changes on this device that aren't online yet stay, if it's the same account. */
  const start = async (next: Account, vault: VaultKey, recoveryKey?: string) => {
    await exclusive(async () =>
      (await readAccount())?.userId === next.userId ? updateAccount(next) : startAccount(next),
    );
    tell({ account: true });
    // Asks the browser not to clear the notes when it runs low on space.
    void navigator.storage?.persist?.();
    await open(next, vault.key, { raw: vault.raw, recoveryKey });
  };

  const save = async (next: Account) => {
    await exclusive(() => updateAccount(next));
    tell({ account: true });
    set((current) => ("account" in current ? { ...current, account: next } : current));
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
      await start(next, vault, vault.recoveryKey);
    },

    async signIn(email: string, password: string) {
      const { signedIn, vault } = await signInOnline(email, password);
      await start(signedIn, vault);
    },

    /** Forgot the password: sets a new one and signs out every other device. */
    async recover(email: string, recoveryKey: string, newPassword: string) {
      const proof = await recoveryProof(recoveryKey);
      const { lock } = await call("recover-start", { email, recoveryProof: proof });
      const vault = await changePassword(lock, { recoveryKey }, newPassword);
      const next = await call("recover-finish", { email, recoveryProof: proof, authKey: vault.authKey, lock: vault.lock });
      await start(next, vault);
    },

    async unlock(password: string) {
      const current = needAccount();
      const keys = await passwordKeys(password, current.lock);
      try {
        const vault = await unlockVault(current.lock, keys);
        // If this device was signed out in the meantime, the first sync signs in again with this.
        reauth.current = keys.authKey;
        return await open(current, vault.key);
      } catch (error) {
        if (!(error instanceof WrongSecretError)) throw error;
      }
      // Perhaps the password was changed on another device.
      const online = await signInOnline(current.email, password).catch((error) => {
        if (error instanceof OfflineError || (error instanceof ApiError && error.status === 400)) throw new WrongSecretError();
        throw error;
      });
      const next: Account = { ...online.signedIn, pin: undefined };
      await save(next);
      await open(next, online.vault.key);
    },

    /** Returns what to say when the PIN is wrong. */
    async unlockPin(pin: string): Promise<string | null> {
      const current = needAccount();
      if (!current.pin) return null;
      const forget = async (notice: string) => {
        const next = { ...current, pin: undefined };
        await save(next);
        set({ status: "locked", account: next, notice });
        return null;
      };
      try {
        const proof = await pinProof(current.pin.half, pin);
        const { secret, triesLeft } = await call("check-pin", { proof });
        if (!secret) {
          if (triesLeft <= 0) return await forget("Too many wrong PINs. Use your password, then you can set a new PIN.");
          return `Wrong PIN. ${triesLeft} ${triesLeft === 1 ? "try" : "tries"} left.`;
        }
        await open(current, (await unlockWithPin(current.pin, secret)).key);
        return null;
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) return forget("This device was signed out. Use your password.");
        if (error instanceof OfflineError) return "A PIN needs internet. Without it, use your password.";
        throw error;
      }
    },

    recoveryKeySaved: () =>
      set((current) =>
        current.status === "open" && current.setup ? { ...current, setup: { raw: current.setup.raw } } : current,
      ),
    finishSetup: () => set((current) => (current.status === "open" ? { ...current, setup: undefined } : current)),

    /** The key itself, needed to lock it with a PIN. */
    checkPassword: async (password: string) => (await unlockVault(needAccount().lock, { password })).raw,

    async setPin({ raw }: Pick<VaultKey, "raw">, pin: string) {
      const current = needAccount();
      const made = await createPin(raw, pin);
      await call("set-pin", { proof: made.proof, secret: made.secret });
      await save({ ...current, pin: made.lock });
    },

    async removePin() {
      const current = needAccount();
      await call("remove-pin", {});
      await save({ ...current, pin: undefined });
    },

    async changePassword(password: string, newPassword: string) {
      const current = needAccount();
      const { authKey } = await passwordKeys(password, current.lock);
      const next = await changePassword(current.lock, { password }, newPassword);
      await call("change-password", { authKey, newAuthKey: next.authKey, lock: next.lock });
      await save({ ...current, lock: next.lock });
    },

    /** This device was signed out (from another device, or after a long time). */
    async signInAgain(password: string) {
      const { signedIn } = await signInOnline(needAccount().email, password);
      await save({ ...signedIn, pin: undefined });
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
      await call("delete-account", { authKey });
      await exclusive(clearAccount);
      tell({ account: true });
      set({ status: "signed-out" });
    },

    lockNow: () => set((current) => (current.status === "open" ? { status: "locked", account: current.account } : current)),
  };
}

export function VaultProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<State>({ status: "loading" });
  const [sync, setSync] = useState<SyncState>({ status: "synced" });
  const waiting = useRef(0);
  const channel = useRef<BroadcastChannel>(undefined);
  const reauth = useRef<string | null>(null);
  const watchers = useRef(new Map<string, (item: VaultItem) => void>());
  const syncSoon = useRef<(delay?: number) => void>(() => {});
  const runSync = useRef<() => Promise<void>>(async () => {});
  const [checking, setChecking] = useState(false);

  const tell = useCallback((message: Message) => channel.current?.postMessage(message), []);

  const show = useCallback((change: Change) => {
    setState((current) => (current.status === "open" ? { ...current, data: applyChange(current.data, change) } : current));
    for (const item of change.save) watchers.current.get(item.id)?.(item);
  }, []);

  useEffect(() => {
    if (!navigator.locks || !globalThis.crypto?.subtle) {
      queueMicrotask(() => setState({ status: "unavailable" }));
      return;
    }
    readAccount().then(
      (account) => setState(account ? { status: "locked", account } : { status: "signed-out" }),
      () => setState({ status: "unavailable" }),
    );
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
      if ("account" in message) {
        const now = await readAccount();
        setState((current) => {
          if (!now) return { status: "signed-out" };
          if ("account" in current && current.account.userId === now.userId) return { ...current, account: now };
          return { status: "locked", account: now };
        });
      } else if (key && userId) {
        const records = await recordStore(userId).read(message.ids);
        const save = await readable(key, [...records.values()]);
        const saved = new Set(save.map((item) => item.id));
        show({ save, remove: message.ids.filter((id) => !saved.has(id)) });
      }
    };
    return () => listener.close();
  }, [key, userId, show]);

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
        if (!(error instanceof ApiError) || error.status !== 401 || !authKey) throw error;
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
            key,
            send,
            exclusive,
            onChange: (change, copies) => {
              tell({ ids: [...change.save.map((item) => item.id), ...change.remove] });
              if (stopped) return;
              show(change);
              if (copies > 0) toast("A note was changed on two devices. Both versions are kept.");
            },
          }),
        );
        reauth.current = null;
        if (!stopped) setSync({ status: "synced" });
      } catch (error) {
        if (stopped) return;
        if (error instanceof OfflineError) setSync({ status: "offline" });
        else if (error instanceof ApiError && error.status === 401) setSync({ status: "signed-out" });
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
      // What was changed just before locking still goes online.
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
  }, [key, userId, show, tell]);

  const commit = useCallback(
    ({ save = [], remove = [] }: Partial<Change>) => {
      if (!key || !userId || (save.length === 0 && remove.length === 0)) return;
      setState((current) =>
        current.status === "open" ? { ...current, data: applyChange(current.data, { save, remove }) } : current,
      );
      setSync((current) => (current.status === "synced" ? { status: "syncing" } : current));
      waiting.current += 1;
      exclusive(async () => {
        const sealed = await Promise.all(save.map(async (item) => ({ id: item.id, sealed: await lockRecord(key, item.id, item) })));
        if (sealed.some((record) => record.sealed.length > MAX_SEALED)) throw new TooLongError();
        await saveLocally(recordStore(userId), [...sealed, ...remove.map((id) => ({ id, sealed: null }))]);
      })
        .then(() => {
          tell({ ids: [...save.map((item) => item.id), ...remove] });
          syncSoon.current(SAVE_DELAY);
        })
        .catch((error) => {
          if (error instanceof TooLongError) {
            toast.error("This note is too long to save. Move part of it to another note.");
            return;
          }
          console.error("[vault] Could not save.", error);
          toast.error("Your last change couldn't be saved. Copy it somewhere safe and reload the page.");
        })
        .finally(() => {
          waiting.current -= 1;
        });
    },
    [key, userId, tell],
  );

  // Notes that were in the trash for 30 days.
  const data = state.status === "open" ? state.data : null;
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

  const actions = useMemo(() => {
    const made = makeActions(account, { set: setState, tell, reauth });
    return {
      ...made,
      signInAgain: async (password: string) => {
        await made.signInAgain(password);
        syncSoon.current();
      },
    };
  }, [account, tell]);
  const syncNow = useCallback(async () => {
    setChecking(true);
    // Long enough to see that something happened.
    await Promise.all([runSync.current(), new Promise((resolve) => setTimeout(resolve, 700))]);
    setChecking(false);
  }, []);
  const syncControl = useMemo(() => ({ checking, syncNow }), [checking, syncNow]);
  const open = useMemo(() => (data ? { data, commit, watch } : null), [data, commit, watch]);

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
