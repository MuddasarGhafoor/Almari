"use client";

import { useState } from "react";
import { CloudAlert, CloudCheck, CloudOff, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SignInAgainDialog } from "@/components/vault/account-dialogs";
import { useSyncNow, useSyncState, type SyncState } from "@/components/vault/vault-provider";
import { cn } from "@/lib/utils";

const syncText = (sync: SyncState) =>
  sync.status === "problem"
    ? sync.message
    : {
        first: "Getting your notes",
        syncing: "Saving",
        synced: "Everything is saved online",
        offline: "No internet. Changes are saved on this device.",
        "signed-out": "Signed out. Changes are saved on this device.",
      }[sync.status];

export function SyncText({ className }: { className?: string }) {
  return <p className={className}>{syncText(useSyncState())}</p>;
}

const ICONS = {
  first: RefreshCw,
  syncing: RefreshCw,
  synced: CloudCheck,
  offline: CloudOff,
  "signed-out": CloudAlert,
  problem: CloudAlert,
};

/** In the top bar: shows if the notes are online. A click checks again right away. */
export function SyncButton() {
  const sync = useSyncState();
  const { checking, syncNow } = useSyncNow();
  const busy = checking || sync.status === "syncing" || sync.status === "first";
  const Icon = checking ? RefreshCw : ICONS[sync.status];
  const wrong = !busy && sync.status !== "synced";

  return (
    <>
      <Button
        variant="ghost"
        size="icon-lg"
        onClick={syncNow}
        aria-label={wrong ? "Try to sync again" : "Sync now"}
        title={`${busy ? "Syncing" : syncText(sync)}${wrong ? " Click to try again." : ""}`}
        className={cn(wrong && "text-destructive hover:text-destructive")}
      >
        <Icon className={cn(busy && "animate-spin motion-reduce:animate-none")} />
      </Button>
      <span role="status" className="sr-only">
        {syncText(sync)}
      </span>
    </>
  );
}

/** Above the notes, only when something needs attention. */
export function SyncBanner() {
  const sync = useSyncState();
  const { checking, syncNow } = useSyncNow();
  const [signingIn, setSigningIn] = useState(false);
  const needsHelp = sync.status === "signed-out" || sync.status === "problem" || sync.status === "offline";

  return (
    <>
      {needsHelp && (
        <div className="flex min-h-12 items-center gap-3 border-b bg-muted px-4 py-2 text-sm sm:px-6">
          <CloudOff className="size-4 shrink-0 text-destructive" />
          <SyncText className="min-w-0 flex-1" />
          {sync.status === "signed-out" ? (
            <Button variant="outline" onClick={() => setSigningIn(true)}>
              Sign in again
            </Button>
          ) : (
            <Button variant="outline" onClick={syncNow} disabled={checking}>
              <RefreshCw className={cn(checking && "animate-spin motion-reduce:animate-none")} /> Retry
            </Button>
          )}
        </div>
      )}
      {signingIn && <SignInAgainDialog onClose={() => setSigningIn(false)} />}
    </>
  );
}
