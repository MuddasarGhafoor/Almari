"use client";

import { useState } from "react";
import { CircleUser, Import, KeyRound, LogOut, Grid3x3, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { DeleteAccountDialog, PasswordDialog, PinDialog, SignOutDialog } from "@/components/vault/account-dialogs";
import { KeepDialog } from "@/components/vault/keep-dialog";
import { SyncText } from "@/components/vault/sync-status";
import { useVaultActions, useVaultState } from "@/components/vault/vault-provider";
import { ApiError, OfflineError } from "@/lib/vault/api";

const dialogs = {
  pin: PinDialog,
  password: PasswordDialog,
  keep: KeepDialog,
  "sign-out": SignOutDialog,
  delete: DeleteAccountDialog,
};

/** What you can do with your account, for inside a dropdown menu. Show `dialogs` outside the menu. */
export function useAccountMenu() {
  const state = useVaultState();
  const { removePin } = useVaultActions();
  const [open, setOpen] = useState<keyof typeof dialogs | null>(null);
  if (state.status !== "open") return { items: null, dialogs: null };
  const { email, pin } = state.account;
  const Dialog = open && dialogs[open];

  const onRemovePin = () =>
    removePin().then(
      () => toast.success("PIN removed. Your password opens your notes."),
      (error) =>
        toast.error(error instanceof ApiError || error instanceof OfflineError ? error.message : "Couldn't remove the PIN. Try again."),
    );

  const items = (
    <>
      <div className="px-2 py-1.5">
        <p className="truncate text-sm font-medium">{email}</p>
        <SyncText className="text-xs text-muted-foreground" />
      </div>
      <DropdownMenuSeparator />
      <DropdownMenuItem onClick={() => setOpen("pin")}>
        <Grid3x3 /> {pin ? "Change PIN" : "Set a PIN"}
      </DropdownMenuItem>
      {pin && (
        <DropdownMenuItem onClick={onRemovePin}>
          <Grid3x3 /> Remove PIN
        </DropdownMenuItem>
      )}
      <DropdownMenuItem onClick={() => setOpen("password")}>
        <KeyRound /> Change password
      </DropdownMenuItem>
      <DropdownMenuSeparator />
      <DropdownMenuItem onClick={() => setOpen("keep")}>
        <Import /> Import from Google Keep
      </DropdownMenuItem>
      <DropdownMenuSeparator />
      <DropdownMenuItem onClick={() => setOpen("sign-out")}>
        <LogOut /> Sign out
      </DropdownMenuItem>
      <DropdownMenuItem variant="destructive" onClick={() => setOpen("delete")}>
        <Trash2 /> Delete account
      </DropdownMenuItem>
    </>
  );
  return { items, dialogs: Dialog && <Dialog onClose={() => setOpen(null)} /> };
}

export function AccountMenu() {
  const account = useAccountMenu();
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button variant="ghost" size="icon-lg" aria-label="Account" title="Account" />}>
          <CircleUser />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-64">
          {account.items}
        </DropdownMenuContent>
      </DropdownMenu>
      {account.dialogs}
    </>
  );
}
