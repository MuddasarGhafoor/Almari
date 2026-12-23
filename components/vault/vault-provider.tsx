"use client";

import { createContext, use, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import {
  changePassword,
  createVault,
  lockRecord,
  unlockRecord,
  unlockVault,
  type Secret,
  type VaultLock,
} from "@/lib/vault/crypto";
import { applyChange, expiredNotes, groupItems, type Change, type VaultData, type VaultItem } from "@/lib/vault/model";
import { createLock, readLock, readRecords, replaceLock, writeRecords } from "@/lib/vault/storage";

/** The vault key and the readable notes live only here, in memory. Locking or closing the page forgets them. */
type State =
  | { status: "loading" | "unavailable" | "new" }
  | { status: "locked"; lock: VaultLock }
  | { status: "open"; lock: VaultLock; key: CryptoKey; data: VaultData; newRecoveryKey?: string };

type VaultActions = {
  create: (password: string) => Promise<void>;
  unlock: (secret: Secret) => Promise<void>;
  /** Forgot the password: sets a new one with the recovery key and opens the vault. */
  recover: (recoveryKey: string, newPassword: string) => Promise<void>;
  recoveryKeySaved: () => void;
  lockNow: () => void;
};

type OpenVault = { data: VaultData; commit: (change: Partial<Change>) => void };

const StateContext = createContext<State>({ status: "loading" });
const ActionsContext = createContext<VaultActions | null>(null);
const OpenContext = createContext<OpenVault | null>(null);

async function readVault(key: CryptoKey): Promise<VaultData> {
  const records = await readRecords();
  const results = await Promise.allSettled(records.map((record) => unlockRecord<VaultItem>(key, record.id, record.sealed)));
  const items = results.flatMap((result) => (result.status === "fulfilled" ? [result.value] : []));
  const unreadable = results.length - items.length;
  if (unreadable > 0) toast.error(`${unreadable} saved ${unreadable === 1 ? "item" : "items"} couldn't be read.`);

  const data = groupItems(items);
  const expired = expiredNotes(data);
  if (expired.length === 0) return data;
  await writeRecords([], expired);
  return applyChange(data, { save: [], remove: expired });
}

export function VaultProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<State>({ status: "loading" });
  // Saves run one after another, so an older version of a note can never land last.
  const queue = useRef<Promise<void>>(Promise.resolve());
  const waiting = useRef(0);

  useEffect(() => {
    readLock().then(
      (lock) => setState(lock ? { status: "locked", lock } : { status: "new" }),
      () => setState({ status: "unavailable" }),
    );
    const warnWhileSaving = (event: BeforeUnloadEvent) => {
      if (waiting.current > 0) event.preventDefault();
    };
    window.addEventListener("beforeunload", warnWhileSaving);
    return () => window.removeEventListener("beforeunload", warnWhileSaving);
  }, []);

  const lock = state.status === "locked" || state.status === "open" ? state.lock : null;
  const actions = useMemo<VaultActions>(
    () => ({
      async create(password) {
        const vault = await createVault(password);
        await createLock(vault.lock);
        // Asks the browser not to clear the notes when it runs low on space.
        void navigator.storage?.persist?.();
        setState({
          status: "open",
          lock: vault.lock,
          key: vault.key,
          data: groupItems([]),
          newRecoveryKey: vault.recoveryKey,
        });
      },
      async unlock(secret) {
        if (!lock) return;
        const key = await unlockVault(lock, secret);
        await queue.current;
        setState({ status: "open", lock, key, data: await readVault(key) });
      },
      async recover(recoveryKey, newPassword) {
        if (!lock) return;
        const newLock = await changePassword(lock, { recoveryKey }, newPassword);
        const key = await unlockVault(newLock, { password: newPassword });
        await replaceLock(newLock);
        setState({ status: "open", lock: newLock, key, data: await readVault(key) });
      },
      recoveryKeySaved: () =>
        setState((current) => (current.status === "open" ? { ...current, newRecoveryKey: undefined } : current)),
      lockNow: () => setState((current) => (current.status === "open" ? { status: "locked", lock: current.lock } : current)),
    }),
    [lock],
  );

  const key = state.status === "open" ? state.key : null;
  const commit = useCallback(
    ({ save = [], remove = [] }: Partial<Change>) => {
      if (!key || (save.length === 0 && remove.length === 0)) return;
      setState((current) =>
        current.status === "open" ? { ...current, data: applyChange(current.data, { save, remove }) } : current,
      );
      waiting.current += 1;
      queue.current = queue.current
        .then(async () => {
          const sealed = await Promise.all(save.map(async (item) => ({ id: item.id, sealed: await lockRecord(key, item.id, item) })));
          await writeRecords(sealed, remove);
        })
        .catch((error) => {
          console.error("[vault] Could not save.", error);
          toast.error("Your last change couldn't be saved. Copy it somewhere safe and reload the page.");
        })
        .finally(() => {
          waiting.current -= 1;
        });
    },
    [key],
  );

  const data = state.status === "open" ? state.data : null;
  const open = useMemo(() => (data ? { data, commit } : null), [data, commit]);

  return (
    <StateContext value={state}>
      <ActionsContext value={actions}>
        <OpenContext value={open}>{children}</OpenContext>
      </ActionsContext>
    </StateContext>
  );
}

export const useVaultState = () => use(StateContext);

export function useVaultActions(): VaultActions {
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
