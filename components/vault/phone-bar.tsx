"use client";

import { useState } from "react";
import { Archive, ChevronLeft, ChevronRight, CircleUser, Folder, Layers, Menu, Moon, NotebookText, Plus, Sun, Trash2, type LucideIcon } from "lucide-react";
import { useTheme } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useAccountMenu } from "@/components/vault/account-menu";
import { PAGE_COLORS, PaintedIcon } from "@/components/vault/colors";
import { usePrivateLock } from "@/components/vault/private-door";
import { goTo, viewKey } from "@/components/vault/use-place";
import { useVault } from "@/components/vault/vault-provider";
import { cn } from "@/lib/utils";
import { pageOf, type View } from "@/lib/vault/model";

/** From one side of the round button to the other */
const CURVE = "C12 .5 17 4 20 13C25 29 38 39 56 39C74 39 87 29 92 13C95 4 100 .5 112 .5";

const tabStyle = (isCurrent: boolean) =>
  cn(
    "flex h-14 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 text-[11px] text-muted-foreground outline-none focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset",
    isCurrent && "font-medium text-foreground",
  );

/** Phones: the pages on both sides of the button for a new note, within reach of the thumb. */
export function PhoneBar({ view, add, onGo }: { view: View; add: { label: string; run: () => void }; onGo: () => void }) {
  const { data } = useVault();
  const page = pageOf(data, view);
  const go = (target: View) => {
    onGo();
    if (viewKey(target) !== viewKey(view)) goTo(target);
  };
  const tab = (label: string, icon: LucideIcon, name: "all" | "folders" | "categories") => (
    <button type="button" aria-current={page === name ? "page" : undefined} onClick={() => go({ name })} className={tabStyle(page === name)}>
      <PaintedIcon icon={icon} color={PAGE_COLORS[name]} className="size-5" />
      {label}
    </button>
  );

  return (
    <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-20 md:hidden">
      <div className="flex">
        <div className="flex min-w-0 flex-1 border-t bg-background">
          {tab("Notes", NotebookText, "all")}
          {tab("Folders", Folder, "folders")}
        </div>
        <div className="relative w-28 shrink-0">
          {/* The bar curves around the button. */}
          <svg viewBox="0 0 112 56" className="block h-14 w-28" aria-hidden>
            <path d={`M0 .5${CURVE}V56H0Z`} className="fill-background" />
            <path d={`M0 .5${CURVE}`} className="fill-none stroke-border" />
          </svg>
          <Button
            onClick={add.run}
            aria-label={add.label}
            className="absolute -top-7 left-1/2 size-15 bg-brand text-white hover:bg-brand hover:brightness-110 -translate-x-1/2 rounded-full shadow-lg transition-transform active:translate-y-0! active:scale-92 motion-reduce:transition-none"
          >
            <Plus className="size-7" strokeWidth={2.25} />
          </Button>
        </div>
        <div className="flex min-w-0 flex-1 border-t bg-background">
          {tab("Categories", Layers, "categories")}
          <PhoneMenu page={page} go={go} />
        </div>
      </div>
      <div className="h-[env(safe-area-inset-bottom)] bg-background" />
    </nav>
  );
}

/** Everything you need less often. The account has its own page inside the menu. */
function PhoneMenu({ page, go }: { page: View["name"]; go: (view: View) => void }) {
  const lock = usePrivateLock();
  const { theme, toggle } = useTheme();
  const account = useAccountMenu();
  const [open, setOpen] = useState(false);
  const [inAccount, setInAccount] = useState(false);

  return (
    <>
      <DropdownMenu
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (next) setInAccount(false);
        }}
      >
        <DropdownMenuTrigger className={tabStyle(open || page === "archive" || page === "trash")}>
          <Menu className="size-5" />
          Menu
        </DropdownMenuTrigger>
        <DropdownMenuContent side="top" align="end" sideOffset={36} className="mr-2 w-60 **:data-[slot=dropdown-menu-item]:h-11 **:data-[slot=dropdown-menu-item]:gap-3 **:data-[slot=dropdown-menu-item]:px-2.5">
          {inAccount ? (
            <>
              <DropdownMenuItem closeOnClick={false} onClick={() => setInAccount(false)}>
                <ChevronLeft /> Account
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              {account.items}
            </>
          ) : (
            <>
              <DropdownMenuItem onClick={() => go({ name: "archive" })} className={cn(page === "archive" && "bg-accent font-medium")}>
                <PaintedIcon icon={Archive} color={PAGE_COLORS.archive} /> Archive
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => go({ name: "trash" })} className={cn(page === "trash" && "bg-accent font-medium")}>
                <PaintedIcon icon={Trash2} color={PAGE_COLORS.trash} /> Trash
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={toggle}>
                {theme === "dark" ? <Sun /> : <Moon />} {theme === "dark" ? "Light mode" : "Dark mode"}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={lock.run}>
                <lock.Icon /> {lock.label}
              </DropdownMenuItem>
              <DropdownMenuItem closeOnClick={false} onClick={() => setInAccount(true)}>
                <CircleUser /> Account <ChevronRight className="ml-auto text-muted-foreground" />
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      {account.dialogs}
    </>
  );
}
