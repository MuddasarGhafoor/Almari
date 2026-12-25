"use client";

import { createContext, use, useCallback, useEffect, useState } from "react";
import { LoaderCircle, Lock, LockOpen } from "lucide-react";
import { toast } from "sonner";
import { BackButton, EntryScreen } from "@/components/entry-screen";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { useAutoLock } from "@/components/vault/auto-lock";
import { Intro, RecoverForm, SaveRecoveryKey, TextButton, UnlockForm } from "@/components/vault/entry-parts";
import { DigitsInput, useWork } from "@/components/vault/form";
import { NewPin } from "@/components/vault/new-pin";
import { useVault, useVaultActions, useVaultState } from "@/components/vault/vault-provider";
import { OfflineError } from "@/lib/vault/api";
import { PIN_LENGTH, type VaultKey } from "@/lib/vault/crypto";
import type { Note } from "@/lib/vault/model";
import type { Task } from "@/lib/vault/tasks";

type Movable = Note | Task;

const DoorContext = createContext<(notes?: Movable[]) => void>(() => {});

/** The lock button: asks for the PIN and opens the private notes, or goes back to the normal ones. */
export function usePrivateLock() {
  const knock = use(DoorContext);
  const { isPrivate } = useVault();
  const { lockPrivate } = useVaultActions();
  return isPrivate
    ? { label: "Lock the private notes", Icon: LockOpen, run: lockPrivate }
    : { label: "Private notes", Icon: Lock, run: () => knock() };
}

/** For the menus of a note: moves notes to the other space. Into the private notes, the PIN is needed. */
export function useMoveSpace() {
  const knock = use(DoorContext);
  const { isPrivate, moveNotes } = useVault();
  return isPrivate
    ? { label: "Move out of private", Icon: LockOpen, run: (notes: Movable[]) => moveNotes(notes) }
    : { label: "Move to private", Icon: Lock, run: (notes: Movable[]) => knock(notes) };
}

/** Shows the PIN screen over the notes, so they are as they were after going back. */
export function PrivateDoor({ children }: { children: React.ReactNode }) {
  const [asking, setAsking] = useState<{ notes?: Movable[] } | null>(null);
  const knock = useCallback((notes?: Movable[]) => setAsking({ notes }), []);
  const close = useCallback(() => setAsking(null), []);
  return (
    <DoorContext value={knock}>
      {children}
      {asking && (
        <Dialog open onOpenChange={(open) => !open && close()}>
          <DialogContent
            showCloseButton={false}
            className="inset-0 flex h-dvh max-w-none translate-x-0 translate-y-0 flex-col gap-0 overflow-y-auto rounded-none bg-background p-0 text-base ring-0 sm:max-w-none data-open:zoom-in-100 data-closed:zoom-out-100"
          >
            <DialogTitle className="sr-only">Private notes</DialogTitle>
            <EntryScreen>
              <DoorScreen notes={asking.notes} onClose={close} />
            </EntryScreen>
          </DialogContent>
        </Dialog>
      )}
    </DoorContext>
  );
}

type Opened = Awaited<ReturnType<ReturnType<typeof useVaultActions>["privateByPassword"]>>;

/**
 * PIN -> private notes. The first time, or when the PIN is gone or there is no internet: the
 * password. With `notes`, these are moved in and the normal notes stay on the screen.
 */
function DoorScreen({ notes, onClose }: { notes?: Movable[]; onClose: () => void }) {
  const state = useVaultState();
  const { moveNotes } = useVault();
  const { refresh, privateByPassword, openPrivate, setPin } = useVaultActions();
  const [checked, setChecked] = useState(false);
  const [offline, setOffline] = useState(false);
  const [choice, setChoice] = useState<"password" | "recover" | null>(null);
  const [opened, setOpened] = useState<Opened | null>(null);
  const account = state.status === "open" ? state.account : null;
  const pin = account?.pin ?? null;
  const [hadPin] = useState(pin !== null);

  // Someone who finds this screen half done must not be able to choose the PIN.
  useAutoLock(true, onClose);

  // The PIN can be set, changed or used up on another device.
  useEffect(() => {
    let current = true;
    const check = () =>
      refresh()
        .then(
          () => current && setOffline(false),
          (error) => current && setOffline(error instanceof OfflineError),
        )
        .finally(() => current && setChecked(true));
    const onOffline = () => setOffline(true);
    void check();
    window.addEventListener("online", check);
    window.addEventListener("offline", onOffline);
    return () => {
      current = false;
      window.removeEventListener("online", check);
      window.removeEventListener("offline", onOffline);
    };
    // Once: `refresh` is new after every change of the account.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!account) return null;

  const enter = async (key: CryptoKey) => {
    if (notes) moveNotes(notes, key);
    else await openPrivate(key);
    onClose();
  };

  if (opened?.recovery) {
    const { finish, key } = opened.recovery;
    return (
      <>
        <BackButton onClick={onClose} />
        <SaveRecoveryKey
          recoveryKey={key}
          title="Save your new recovery key"
          text="Private notes need a new one. It opens all your notes if you forget your password. The old recovery key stops working."
          onSaved={async () => {
            await finish();
            setOpened({ key: opened.key });
          }}
        />
      </>
    );
  }

  if (opened) {
    return (
      <>
        <BackButton onClick={onClose} />
        <Intro title="Choose a PIN">
          It opens your private notes on all your devices. After five wrong tries, your password is needed.
        </Intro>
        <div className="space-y-4">
          <NewPin
            onSave={async (value) => {
              await setPin(opened.key, value);
              toast.success("PIN saved");
              await enter(opened.key.key);
            }}
          />
          <TextButton onClick={() => enter(opened.key.key)}>Not now</TextButton>
        </div>
      </>
    );
  }

  if (choice === "recover") return <RecoverForm email={account.email} onBack={() => setChoice("password")} onDone={onClose} />;

  if (!pin && !checked) {
    return (
      <>
        <BackButton onClick={onClose} />
        <Intro title="Private notes" />
        <LoaderCircle aria-label="One moment" className="mx-auto size-6 animate-spin text-muted-foreground motion-reduce:animate-none" />
      </>
    );
  }

  const usesPin = pin !== null && !offline && choice === null;
  const text = pin
    ? offline
      ? "The PIN needs internet. Without it, your password opens your private notes."
      : "Enter your password"
    : hadPin
      ? "That PIN doesn't work anymore. Enter your password, then choose a new one."
      : offline
        ? "Enter your password. You can choose a PIN once you have internet."
        : "Enter your password first, then choose a PIN. Only these two open your private notes.";

  const onPassword = async (password: string) => {
    const result = await privateByPassword(password);
    if (result.recovery || (!pin && !offline)) return setOpened(result);
    await enter(result.key.key);
  };

  return (
    <>
      <BackButton onClick={pin && !offline && choice ? () => setChoice(null) : onClose} />
      {usesPin ? (
        <PinForm title={notes ? "Move to private" : "Private notes"} onKey={enter} onPassword={() => setChoice("password")} />
      ) : (
        <UnlockForm title={notes ? "Move to private" : "Private notes"} text={text} action={pin ? "Unlock" : "Continue"} noAutofill onPassword={onPassword}>
          <TextButton onClick={() => setChoice("recover")}>Forgot your password?</TextButton>
        </UnlockForm>
      )}
    </>
  );
}

function PinForm({ title, onKey, onPassword }: { title: string; onKey: (key: VaultKey["key"]) => Promise<void>; onPassword: () => void }) {
  const { tryPin } = useVaultActions();
  const [pin, setPin] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const { busy, error, run, setError } = useWork();

  const check = (value: string) =>
    run(async () => {
      try {
        const result = await tryPin(value);
        if ("key" in result) await onKey(result.key);
        else setProblem(result.problem);
      } finally {
        setPin("");
      }
    });

  return (
    <>
      <Intro title={title} error={problem ?? error}>
        Enter your PIN
      </Intro>
      <div className="space-y-4">
        <DigitsInput
          length={PIN_LENGTH}
          label="PIN"
          masked
          value={pin}
          onChange={(value) => {
            setPin(value);
            if (value) {
              setProblem(null);
              setError(null);
            }
          }}
          onDone={check}
          disabled={busy}
        />
        <TextButton onClick={onPassword}>Use your password</TextButton>
      </div>
    </>
  );
}
