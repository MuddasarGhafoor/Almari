"use client";

import { useState } from "react";
import { CircleUser, CloudOff, KeyRound, LogOut, Grid3x3, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { DeleteAccountDialog, PasswordDialog, PinDialog, SignInAgainDialog, SignOutDialog } from "@/components/vault/account-dialogs";
import { useSyncState, useVaultActions, useVaultState, type SyncState } from "@/components/vault/vault-provider";
import { ApiError, OfflineError } from "@/lib/vault/api";

const syncText = (sync: SyncState) =>
  sync.status === "problem"
    ? sync.message
    : {
        first: "Getting your notes",
        syncing: "Saving",
        synced: "Everything is saved online",
        offline: "Offline. Changes are saved on this device.",
        "signed-out": "Signed out. Changes are saved on this device.",
      }[sync.status];

export function SyncText({ className }: { className?: string }) {
  return (
    <p role="status" className={className}>
      {syncText(useSyncState())}
    </p>
  );
}

const dialogs = {
  pin: PinDialog,
  password: PasswordDialog,
  "sign-out": SignOutDialog,
  delete: DeleteAccountDialog,
};

export function AccountMenu() {
  const state = useVaultState();
  const { removePin } = useVaultActions();
  const [open, setOpen] = useState<keyof typeof dialogs | null>(null);
  if (state.status !== "open") return null;
  const { email, pin } = state.account;
  const Dialog = open && dialogs[open];

  const onRemovePin = () =>
    removePin().then(
      () => toast.success("PIN removed. Your password opens your notes."),
      (error) =>
        toast.error(error instanceof ApiError || error instanceof OfflineError ? error.message : "Couldn't remove the PIN. Try again."),
    );

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button variant="ghost" size="icon-lg" aria-label="Account" title="Account" />}>
          <CircleUser />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-64">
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
          <DropdownMenuItem onClick={() => setOpen("sign-out")}>
            <LogOut /> Sign out
          </DropdownMenuItem>
          <DropdownMenuItem variant="destructive" onClick={() => setOpen("delete")}>
            <Trash2 /> Delete account
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {Dialog && <Dialog onClose={() => setOpen(null)} />}
    </>
  );
}

/** Above the notes, only when something needs attention. */
export function SyncBanner() {
  const sync = useSyncState();
  const [signingIn, setSigningIn] = useState(false);
  const needsHelp = sync.status === "signed-out" || sync.status === "problem" || sync.status === "offline";

  return (
    <>
      {needsHelp && (
        <div className="flex min-h-12 items-center gap-3 border-b bg-muted px-4 py-2 text-sm sm:px-6">
          <CloudOff className="size-4 shrink-0 text-muted-foreground" />
          <SyncText className="min-w-0 flex-1" />
          {sync.status === "signed-out" && (
            <Button variant="outline" onClick={() => setSigningIn(true)}>
              Sign in again
            </Button>
          )}
        </div>
      )}
      {signingIn && <SignInAgainDialog onClose={() => setSigningIn(false)} />}
    </>
  );
}
