"use client";

import { CircleCheck, Folder, Layers, NotebookText, Plus, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PAGE_COLORS, PaintedIcon } from "@/components/vault/colors";
import { goTo, viewKey } from "@/components/vault/use-place";
import { useVault } from "@/components/vault/vault-provider";
import { cn } from "@/lib/utils";
import { pageOf, type PageName, type View } from "@/lib/vault/model";

/** From one side of the round button to the other */
const CURVE = "C12 .5 17 4 20 13C25 29 38 39 56 39C74 39 87 29 92 13C95 4 100 .5 112 .5";

const tabStyle = (isCurrent: boolean) =>
  cn(
    "flex h-14 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 text-[11px] text-muted-foreground outline-none focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset",
    isCurrent && "font-medium text-foreground",
  );

/** Phones: the pages on both sides of the button for something new, within reach of the thumb. */
export function PhoneBar({ view, add, onGo }: { view: View; add: { label: string; run: () => void }; onGo: () => void }) {
  const { data } = useVault();
  const page = pageOf(data, view);
  const go = (target: View) => {
    onGo();
    if (viewKey(target) !== viewKey(view)) goTo(target);
  };
  const tab = (label: string, icon: LucideIcon, name: PageName) => (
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
          {tab("Tasks", CircleCheck, "tasks")}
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
          {tab("Folders", Folder, "folders")}
          {tab("Categories", Layers, "categories")}
        </div>
      </div>
      <div className="h-[env(safe-area-inset-bottom)] bg-background" />
    </nav>
  );
}
