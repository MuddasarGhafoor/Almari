"use client";

import { useState } from "react";
import {
  Archive,
  ChevronRight,
  Ellipsis,
  Folder as FolderIcon,
  FolderInput,
  FolderOpen,
  Inbox,
  Layers,
  type LucideIcon,
  NotebookText,
  Pencil,
  Plus,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ConfirmDialog, NameDialog, type ConfirmRequest, type NameRequest } from "@/components/vault/dialogs";
import { goTo, viewKey } from "@/components/vault/use-place";
import { useVault } from "@/components/vault/vault-provider";
import { cn } from "@/lib/utils";
import {
  categoriesIn,
  deleteCategory,
  deleteFolder,
  newId,
  notesIn,
  sortedFolders,
  type Category,
  type Folder,
  type View,
} from "@/lib/vault/model";

/** All places: Inbox, folders with their categories, archive and trash. The sidebar, and a screen on phones. */
export function PlaceList({ current }: { current: View }) {
  const { data, commit } = useVault();
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set());
  const [naming, setNaming] = useState<NameRequest | null>(null);
  const [confirming, setConfirming] = useState<ConfirmRequest | null>(null);

  const folders = sortedFolders(data);
  const single = categoriesIn(data, null);
  const count = (view: View) => notesIn(data, view).length;

  const addFolder = () =>
    setNaming({
      title: "New folder",
      placeholder: "Links",
      action: "Create folder",
      onSave: (name) => commit({ save: [{ type: "folder", id: newId(), name, createdAt: Date.now() }] }),
    });

  const addCategory = (folder: Folder | null) =>
    setNaming({
      title: folder ? `New category in ${folder.name}` : "New category",
      placeholder: folder ? "Tech" : "Introductions",
      action: "Create category",
      onSave: (name) => {
        const category: Category = { type: "category", id: newId(), name, folderId: folder?.id ?? null, createdAt: Date.now() };
        commit({ save: [category] });
        goTo({ name: "category", id: category.id });
      },
    });

  const rename = (place: Folder | Category) =>
    setNaming({
      title: `Rename ${place.type}`,
      placeholder: place.name,
      name: place.name,
      action: "Rename",
      onSave: (name) => commit({ save: [{ ...place, name }] }),
    });

  const leave = (view: View) => {
    if (viewKey(current) === viewKey(view)) goTo({ name: "all" });
  };

  const askDeleteFolder = (folder: Folder) =>
    setConfirming({
      title: `Delete the folder ${folder.name}?`,
      text: "Its categories and notes stay. The categories will stand on their own.",
      action: "Delete folder",
      onConfirm: () => {
        commit(deleteFolder(data, folder.id));
        leave({ name: "folder", id: folder.id });
      },
    });

  const askDeleteCategory = (category: Category) =>
    setConfirming({
      title: `Delete the category ${category.name}?`,
      text: "Its notes move to the trash, including archived ones. You can restore them for 30 days.",
      action: "Delete category",
      onConfirm: () => {
        commit(deleteCategory(data, category.id));
        leave({ name: "category", id: category.id });
      },
    });

  const categoryRow = (category: Category, inFolder: boolean) => (
    <PlaceRow
      key={category.id}
      icon={Layers}
      label={category.name}
      view={{ name: "category", id: category.id }}
      current={current}
      count={count({ name: "category", id: category.id })}
      className={cn(inFolder && "ml-5")}
      menu={
        <>
          <DropdownMenuItem onClick={() => rename(category)}>
            <Pencil /> Rename
          </DropdownMenuItem>
          {(folders.length > 0 || inFolder) && (
            <DropdownMenuSub>
              <DropdownMenuSubTrigger>
                <FolderInput /> Move to folder
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent>
                {folders
                  .filter((folder) => folder.id !== category.folderId)
                  .map((folder) => (
                    <DropdownMenuItem key={folder.id} onClick={() => commit({ save: [{ ...category, folderId: folder.id }] })}>
                      <FolderIcon /> {folder.name}
                    </DropdownMenuItem>
                  ))}
                {inFolder && (
                  <DropdownMenuItem onClick={() => commit({ save: [{ ...category, folderId: null }] })}>
                    <Layers /> No folder
                  </DropdownMenuItem>
                )}
              </DropdownMenuSubContent>
            </DropdownMenuSub>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onClick={() => askDeleteCategory(category)}>
            <Trash2 /> Delete
          </DropdownMenuItem>
        </>
      }
    />
  );

  return (
    <nav aria-label="Folders and categories" className="space-y-6">
      <div className="space-y-0.5">
        <PlaceRow icon={NotebookText} label="All notes" view={{ name: "all" }} current={current} count={count({ name: "all" })} />
        <PlaceRow icon={Inbox} label="Inbox" view={{ name: "inbox" }} current={current} count={count({ name: "inbox" })} />
      </div>

      <div>
        <div className="mb-1 flex items-center justify-between pl-2.5">
          <h2 className="text-xs font-medium text-muted-foreground">Folders and categories</h2>
          <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label="Add a folder or category" />}>
              <Plus />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-44">
              <DropdownMenuItem onClick={addFolder}>
                <FolderIcon /> New folder
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => addCategory(null)}>
                <Layers /> New category
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        <div className="space-y-0.5">
          {single.map((category) => categoryRow(category, false))}
          {folders.map((folder) => {
            const isOpen = !closed.has(folder.id);
            return (
              <div key={folder.id} className="space-y-0.5">
                <PlaceRow
                  icon={isOpen ? FolderOpen : FolderIcon}
                  label={folder.name}
                  view={{ name: "folder", id: folder.id }}
                  current={current}
                  count={count({ name: "folder", id: folder.id })}
                  toggle={{
                    isOpen,
                    onToggle: () =>
                      setClosed((before) => {
                        const after = new Set(before);
                        if (!after.delete(folder.id)) after.add(folder.id);
                        return after;
                      }),
                  }}
                  menu={
                    <>
                      <DropdownMenuItem onClick={() => addCategory(folder)}>
                        <Plus /> New category
                      </DropdownMenuItem>
                      <DropdownMenuItem onClick={() => rename(folder)}>
                        <Pencil /> Rename
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem variant="destructive" onClick={() => askDeleteFolder(folder)}>
                        <Trash2 /> Delete
                      </DropdownMenuItem>
                    </>
                  }
                />
                {isOpen && categoriesIn(data, folder.id).map((category) => categoryRow(category, true))}
              </div>
            );
          })}
          {folders.length === 0 && single.length === 0 && (
            <p className="px-2.5 py-1 text-sm text-pretty text-muted-foreground">
              Use the plus to add a category, such as Introductions, or a folder, such as Links.
            </p>
          )}
        </div>
      </div>

      <div className="space-y-0.5">
        <PlaceRow icon={Archive} label="Archive" view={{ name: "archive" }} current={current} count={count({ name: "archive" })} />
        <PlaceRow icon={Trash2} label="Trash" view={{ name: "trash" }} current={current} count={count({ name: "trash" })} />
      </div>

      {naming && <NameDialog request={naming} onClose={() => setNaming(null)} />}
      {confirming && <ConfirmDialog request={confirming} onClose={() => setConfirming(null)} />}
    </nav>
  );
}

function PlaceRow({
  icon: Icon,
  label,
  view,
  current,
  count,
  className,
  toggle,
  menu,
}: {
  icon: LucideIcon;
  label: string;
  view: View;
  current: View;
  count: number;
  className?: string;
  toggle?: { isOpen: boolean; onToggle: () => void };
  menu?: React.ReactNode;
}) {
  const isCurrent = viewKey(view) === viewKey(current);
  return (
    <div
      className={cn(
        "group/row flex h-10 items-center rounded-lg pr-1 text-sm transition-colors hover:bg-muted md:h-8",
        isCurrent && "bg-accent font-medium hover:bg-accent",
        className,
      )}
    >
      <button
        type="button"
        onClick={() => goTo(view)}
        aria-current={isCurrent ? "page" : undefined}
        className="flex h-full min-w-0 flex-1 items-center gap-2.5 rounded-lg pl-2.5 text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        <Icon className="size-4 shrink-0 text-muted-foreground" />
        <span className="truncate">{label}</span>
        <span className="ml-auto pr-1.5 text-xs font-normal text-muted-foreground tabular-nums">
          {count > 0 && count}
          {count > 0 && <span className="sr-only"> notes</span>}
        </span>
      </button>
      {toggle && (
        <Button
          variant="ghost"
          size="icon-xs"
          onClick={toggle.onToggle}
          aria-expanded={toggle.isOpen}
          aria-label={toggle.isOpen ? `Close ${label}` : `Open ${label}`}
          className="text-muted-foreground aria-expanded:bg-transparent"
        >
          <ChevronRight className={cn("transition-transform", toggle.isOpen && "rotate-90")} />
        </Button>
      )}
      {menu && (
        <DropdownMenu>
          <DropdownMenuTrigger
            render={<Button variant="ghost" size="icon-xs" aria-label={`Options for ${label}`} className="text-muted-foreground" />}
          >
            <Ellipsis />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-44">
            {menu}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  );
}
