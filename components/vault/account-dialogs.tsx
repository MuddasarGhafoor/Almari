"use client";

import { useEffect, useState } from "react";
import { LoaderCircle } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useAutoLock } from "@/components/vault/auto-lock";
import { FormMessage, NewPasswordFields, PasswordField, readNewPassword, readText, useForm, useWork } from "@/components/vault/form";
import { NewPin } from "@/components/vault/new-pin";
import { useVaultActions } from "@/components/vault/vault-provider";
import type { VaultKey } from "@/lib/vault/crypto";

type DialogProps = { onClose: () => void };

function AccountDialog({ title, text, onClose, children }: DialogProps & { title: string; text: string; children: React.ReactNode }) {
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{text}</DialogDescription>
        </DialogHeader>
        {children}
      </DialogContent>
    </Dialog>
  );
}

function Buttons({ busy, action, destructive, onClose, onClick }: DialogProps & {
  busy: boolean;
  action: string;
  destructive?: boolean;
  onClick?: () => void;
}) {
  return (
    <DialogFooter>
      <Button type="button" variant="outline" onClick={onClose}>
        Cancel
      </Button>
      <Button type={onClick ? "button" : "submit"} variant={destructive ? "destructive" : "default"} disabled={busy} onClick={onClick}>
        {busy && <LoaderCircle className="animate-spin" />}
        {action}
      </Button>
    </DialogFooter>
  );
}

/** The password first (it's needed to lock the private notes with the new PIN), then the PIN. */
export function PinDialog({ onClose }: DialogProps) {
  const { privateByPassword, setPin } = useVaultActions();
  const [key, setKey] = useState<VaultKey | null>(null);
  const { busy, error, onSubmit } = useForm(async (form) => setKey((await privateByPassword(readText(form, "password"))).key));
  // With the password typed, nobody else may choose the PIN.
  useAutoLock(true, onClose);

  return (
    <AccountDialog
      title="Change PIN"
      text="It opens your private notes on all your devices. After five wrong tries, your password is needed."
      onClose={onClose}
    >
      {key ? (
        <NewPin
          onSave={async (pin) => {
            await setPin(key, pin);
            toast.success("PIN saved");
            onClose();
          }}
        />
      ) : (
        <form onSubmit={onSubmit} className="grid gap-4">
          <PasswordField label="Your password" autoFocus noAutofill />
          <FormMessage error={error} />
          <Buttons busy={busy} action="Next" onClose={onClose} />
        </form>
      )}
    </AccountDialog>
  );
}

export function PasswordDialog({ onClose }: DialogProps) {
  const { changePassword } = useVaultActions();
  const { busy, error, onSubmit } = useForm(async (form) => {
    await changePassword(readText(form, "password"), readNewPassword(form));
    toast.success("Password changed");
    onClose();
  }, "Your current password isn't right.");
  return (
    <AccountDialog title="Change password" text="Your other devices are signed out. Your PIN and recovery key stay the same." onClose={onClose}>
      <form onSubmit={onSubmit} className="grid gap-4">
        <PasswordField label="Current password" autoFocus />
        <NewPasswordFields />
        <FormMessage error={error} />
        <Buttons busy={busy} action="Change password" onClose={onClose} />
      </form>
    </AccountDialog>
  );
}

export function SignOutDialog({ onClose }: DialogProps) {
  const { signOut, unsynced } = useVaultActions();
  const [waiting, setWaiting] = useState<number | null>(null);
  const { busy, error, run } = useWork();

  useEffect(() => {
    let current = true;
    void unsynced().then((count) => current && setWaiting(count));
    return () => {
      current = false;
    };
  }, [unsynced]);

  const text = waiting
    ? `${waiting} ${waiting === 1 ? "change isn't" : "changes aren't"} online yet and will be lost. Open your notes with internet first to save them.`
    : "Your notes are removed from this device and stay in your account.";
  return (
    <AccountDialog title="Sign out?" text={waiting === null ? "Checking your notes." : text} onClose={onClose}>
      <FormMessage error={error} />
      <Buttons
        busy={busy || waiting === null}
        action={waiting ? "Sign out and lose them" : "Sign out"}
        destructive={Boolean(waiting)}
        onClose={onClose}
        onClick={() => run(signOut)}
      />
    </AccountDialog>
  );
}

export function DeleteAccountDialog({ onClose }: DialogProps) {
  const { deleteAccount } = useVaultActions();
  const { busy, error, onSubmit } = useForm((form) => deleteAccount(readText(form, "password")));
  return (
    <AccountDialog
      title="Delete your account?"
      text="Every note, task, folder and category is deleted on all your devices, right away. This can't be undone."
      onClose={onClose}
    >
      <form onSubmit={onSubmit} className="grid gap-4">
        <PasswordField label="Your password" autoFocus />
        <FormMessage error={error} />
        <Buttons busy={busy} action="Delete everything" destructive onClose={onClose} />
      </form>
    </AccountDialog>
  );
}
