"use client";

import { useEffect, useState } from "react";
import { LoaderCircle } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { FormMessage, NewPasswordFields, PasswordField, readNewPassword, readText, useForm, useWork } from "@/components/vault/form";
import { NewPin } from "@/components/vault/new-pin";
import { useVaultActions } from "@/components/vault/vault-provider";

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

/** The password first (it's needed to lock the notes with the PIN), then the PIN. */
export function PinDialog({ onClose }: DialogProps) {
  const { checkPassword, setPin } = useVaultActions();
  const [raw, setRaw] = useState<Uint8Array<ArrayBuffer> | null>(null);
  const { busy, error, onSubmit } = useForm(async (form) => setRaw(await checkPassword(readText(form, "password"))));

  return (
    <AccountDialog
      title="Set a PIN"
      text="Opens your notes on this device. After five wrong tries it stops working and your password is needed."
      onClose={onClose}
    >
      {raw ? (
        <NewPin
          onSave={async (pin) => {
            await setPin({ raw }, pin);
            toast.success("PIN saved");
            onClose();
          }}
        />
      ) : (
        <form onSubmit={onSubmit} className="grid gap-4">
          <PasswordField label="Your password" autoFocus />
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
    <AccountDialog title="Change password" text="Your other devices are signed out. Your recovery key stays the same." onClose={onClose}>
      <form onSubmit={onSubmit} className="grid gap-4">
        <PasswordField label="Current password" autoFocus />
        <NewPasswordFields />
        <FormMessage error={error} />
        <Buttons busy={busy} action="Change password" onClose={onClose} />
      </form>
    </AccountDialog>
  );
}

export function SignInAgainDialog({ onClose }: DialogProps) {
  const { signInAgain } = useVaultActions();
  const { busy, error, onSubmit } = useForm(async (form) => {
    await signInAgain(readText(form, "password"));
    onClose();
  });
  return (
    <AccountDialog title="Sign in again" text="Then your notes go online again. Everything on this device stays." onClose={onClose}>
      <form onSubmit={onSubmit} className="grid gap-4">
        <PasswordField autoFocus />
        <FormMessage error={error} />
        <Buttons busy={busy} action="Sign in" onClose={onClose} />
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
      text="Every folder, category and note is deleted on all your devices, right away. This can't be undone."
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
