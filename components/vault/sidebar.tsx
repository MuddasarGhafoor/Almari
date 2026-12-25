"use client";

import { useState } from "react";
import { Archive, CircleCheck, Folder as FolderIcon, Layers, NotebookText, PanelLeftClose, PanelLeftOpen, Trash2, type LucideIcon } from "lucide-react";
import { LogoMark } from "@/components/logo";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { PAGE_COLORS, PaintedIcon } from "@/components/vault/colors";
import { slideAlong } from "@/components/vault/slide";
import { goTo } from "@/components/vault/use-place";
import { useVault } from "@/components/vault/vault-provider";
import { appName } from "@/lib/site";
import { cn } from "@/lib/utils";
import { categoriesIn, notesIn, pageOf, type NoteColor, type View } from "@/lib/vault/model";
import { openTasks } from "@/lib/vault/tasks";

const STORAGE_KEY = "sidebar";

function savedCollapsed() {
  try {
    return localStorage.getItem(STORAGE_KEY) === "collapsed";
  } catch {
    return false;
  }
}

/** Laptops and tablets. Only shown once the notes are open, so it never renders on the server. */
export function Sidebar({ current }: { current: View }) {
  const { data } = useVault();
  const [collapsed, setCollapsed] = useState(savedCollapsed);

  const toggle = () => {
    slideAlong(() => setCollapsed(!collapsed));
    try {
      localStorage.setItem(STORAGE_KEY, collapsed ? "open" : "collapsed");
    } catch {
      // Storage blocked: it still works until the page is closed.
    }
  };

  // Inside a folder or category, the page it was opened from stays marked.
  const page = pageOf(data, current);
  const row = (label: string, icon: LucideIcon, name: typeof page, count: number) => (
    <Row icon={icon} color={PAGE_COLORS[name]} label={label} count={count} isCurrent={page === name} collapsed={collapsed} onClick={() => goTo({ name })} />
  );

  return (
    // Takes its new width at once; only the panel inside is animated.
    <aside className={cn("hidden shrink-0 md:block", collapsed ? "w-16" : "w-60")}>
      {/* Continues the top bar until the panel has opened */}
      <div className="sticky top-0 z-[5] h-16 border-b bg-background" />
      <div
        className={cn(
          "sticky top-0 z-20 -mt-16 flex h-dvh flex-col overflow-hidden border-r bg-sidebar transition-[width] duration-280 ease-[cubic-bezier(0.2,0,0,1)] motion-reduce:transition-none",
          collapsed ? "w-16" : "w-60",
        )}
      >
        <div className="flex h-16 shrink-0 items-center gap-3 border-b pl-[13.5px]">
          <LogoMark className="size-9" />
          <span className={cn("text-xl font-semibold tracking-tight", fade(collapsed))}>{appName}</span>
        </div>

        <nav aria-label="Places" className="flex min-h-0 flex-1 flex-col overflow-x-hidden overflow-y-auto">
          <div className="space-y-0.5 p-2">
            {row("Notes", NotebookText, "all", notesIn(data, { name: "all" }).length)}
            {row("Tasks", CircleCheck, "tasks", openTasks(data).length)}
            {row("Folders", FolderIcon, "folders", data.folders.length)}
            {row("Categories", Layers, "categories", categoriesIn(data, null).length)}
            {row("Archive", Archive, "archive", notesIn(data, { name: "archive" }).length)}
            {row("Trash", Trash2, "trash", notesIn(data, { name: "trash" }).length)}
          </div>
          <div className="mt-auto border-t p-2">
            <Row
              icon={collapsed ? PanelLeftOpen : PanelLeftClose}
              label="Collapse"
              collapsedLabel="Open the sidebar"
              collapsed={collapsed}
              onClick={toggle}
            />
          </div>
        </nav>
      </div>
    </aside>
  );
}

/** Text stays in its place and fades, so the icons never move. */
const fade = (collapsed: boolean) =>
  cn("whitespace-nowrap transition-opacity duration-200 motion-reduce:transition-none", collapsed && "opacity-0");

function Row({
  icon,
  color,
  label,
  collapsedLabel = label,
  count = 0,
  isCurrent = false,
  collapsed,
  onClick,
}: {
  icon: LucideIcon;
  color?: NoteColor;
  label: string;
  collapsedLabel?: string;
  count?: number;
  isCurrent?: boolean;
  collapsed: boolean;
  onClick: () => void;
}) {
  return (
    <Tooltip disabled={!collapsed}>
      <TooltipTrigger
        render={
          <button
            type="button"
            onClick={onClick}
            aria-label={collapsed ? collapsedLabel : undefined}
            aria-current={isCurrent ? "page" : undefined}
            className={cn(
              "flex h-10 w-full items-center gap-3 overflow-hidden rounded-lg pr-2.5 pl-[13.5px] text-sm outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50",
              isCurrent && "bg-accent font-medium hover:bg-accent",
            )}
          />
        }
      >
        <PaintedIcon icon={icon} color={color} className="size-5" />
        <span className={fade(collapsed)}>{label}</span>
        {count > 0 && (
          <span className={cn("ml-auto text-xs font-normal text-muted-foreground tabular-nums", fade(collapsed))}>{count}</span>
        )}
      </TooltipTrigger>
      <TooltipContent side="right">{collapsedLabel}</TooltipContent>
    </Tooltip>
  );
}
