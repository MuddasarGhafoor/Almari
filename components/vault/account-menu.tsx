"use client";

import { useState } from "react";
import { Archive, CircleUser, Grid3x3, Import, KeyRound, LogOut, Moon, Sun, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useTheme } from "@/components/theme-toggle";
import { DeleteAccountDialog, PasswordDialog, PinDialog, SignOutDialog } from "@/components/vault/account-dialogs";
import { PAGE_COLORS, PaintedIcon } from "@/components/vault/colors";
import { KeepDialog } from "@/components/vault/keep-dialog";
import { usePrivateLock } from "@/components/vault/private-door";
import { SyncText } from "@/components/vault/sync-status";
import { useVaultState } from "@/components/vault/vault-provider";

const dialogs = {
  pin: PinDialog,
  password: PasswordDialog,
  keep: KeepDialog,
  "sign-out": SignOutDialog,
  delete: DeleteAccountDialog,
};

/** In the top bar. On phones also the way to the archive and the trash, which have no place in the bottom bar. */
export function AccountMenu({ onGo }: { onGo: (page: "archive" | "trash") => void }) {
  const state = useVaultState();
  const lock = usePrivateLock();
  const { theme, toggle } = useTheme();
  const [open, setOpen] = useState<keyof typeof dialogs | null>(null);
  if (state.status !== "open") return null;
  const { email, pin } = state.account;
  const Dialog = open && dialogs[open];

  const items = (
    <>
      <div className="px-2 py-1.5">
        <p className="truncate text-sm font-medium">{email}</p>
        <SyncText className="text-xs text-muted-foreground" />
      </div>
      <DropdownMenuSeparator />
      <div className="md:hidden">
        <DropdownMenuItem onClick={() => onGo("archive")}>
          <PaintedIcon icon={Archive} color={PAGE_COLORS.archive} /> Archive
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => onGo("trash")}>
          <PaintedIcon icon={Trash2} color={PAGE_COLORS.trash} /> Trash
        </DropdownMenuItem>
        <DropdownMenuSeparator />
      </div>
      <DropdownMenuItem onClick={toggle}>
        {theme === "dark" ? <Sun /> : <Moon />} {theme === "dark" ? "Light mode" : "Dark mode"}
      </DropdownMenuItem>
      <DropdownMenuItem onClick={lock.run}>
        <lock.Icon /> {lock.label}
      </DropdownMenuItem>
      <DropdownMenuSeparator />
      {/* The first PIN is chosen when the private notes are opened. */}
      {pin && (
        <DropdownMenuItem onClick={() => setOpen("pin")}>
          <Grid3x3 /> Change PIN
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

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button variant="ghost" size="icon-lg" aria-label="Account" title="Account" />}>
          <CircleUser />
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="end"
          className="w-64 max-md:**:data-[slot=dropdown-menu-item]:h-11 max-md:**:data-[slot=dropdown-menu-item]:gap-3 max-md:**:data-[slot=dropdown-menu-item]:px-2.5"
        >
          {items}
        </DropdownMenuContent>
      </DropdownMenu>
      {Dialog && <Dialog onClose={() => setOpen(null)} />}
    </>
  );
}
