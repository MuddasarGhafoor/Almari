"use client";

import { useState } from "react";
import { Check, CircleDashed, Folder as FolderIcon, Layers, Plus } from "lucide-react";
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
import { PAGE_COLORS, PaintedIcon } from "@/components/vault/colors";
import { NameDialog, type NameRequest } from "@/components/vault/dialogs";
import { useVault } from "@/components/vault/vault-provider";
import { categoriesIn, newId, sortedFolders, type Category, type Folder } from "@/lib/vault/model";

/**
 * A button that opens the places a note can go: none, Category lists the categories without a folder,
 * Folder lists the folders, and each folder its categories. New ones can be made on the way.
 */
export function PlaceMenu({
  current,
  onPick,
  boundary,
  align = "start",
  trigger,
  children,
}: {
  /** Undefined when several notes are in different places */
  current: string | null | undefined;
  onPick: (category: Category | null) => void;
  /** Keeps the menus inside this element */
  boundary?: Element | null;
  align?: "start" | "end";
  /** The button; `children` is what it shows */
  trigger: React.ReactElement;
  children: React.ReactNode;
}) {
  const { data, commit } = useVault();
  const [naming, setNaming] = useState<NameRequest | null>(null);
  const folders = sortedFolders(data);
  const currentFolder = data.categories.find((category) => category.id === current)?.folderId ?? null;

  const addCategory = (folder: Folder | null) =>
    setNaming({
      title: folder ? `New category in ${folder.name}` : "New category",
      placeholder: folder ? "Tech" : "Introductions",
      action: "Create and move",
      onSave: (name, color) => {
        const category: Category = { type: "category", id: newId(), name, color, hidden: false, folderId: folder?.id ?? null, createdAt: Date.now() };
        commit({ save: [category] });
        onPick(category);
      },
    });

  const addFolder = () =>
    setNaming({
      title: "New folder",
      placeholder: "Links",
      action: "Next",
      onSave: (name, color) => {
        const folder: Folder = { type: "folder", id: newId(), name, color, hidden: false, createdAt: Date.now() };
        commit({ save: [folder] });
        // Notes are kept in categories, so the new folder needs one. Asked once this dialog has closed.
        setTimeout(() => addCategory(folder));
      },
    });

  const list = (folder: Folder | null, categories = categoriesIn(data, folder?.id ?? null)) => (
    <>
      {categories.map((category) => (
        <DropdownMenuItem key={category.id} onClick={() => onPick(category)} className="gap-2 py-1.5">
          <PaintedIcon icon={Layers} color={category.color} />
          <span className="truncate">{category.name}</span>
          {category.id === current && <Check className="ml-auto" />}
        </DropdownMenuItem>
      ))}
      {categories.length > 0 && <DropdownMenuSeparator />}
      <DropdownMenuItem onClick={() => addCategory(folder)} className="gap-2 py-1.5">
        <Plus className="text-muted-foreground" /> New category
      </DropdownMenuItem>
    </>
  );
  const box = { collisionBoundary: boundary ?? undefined, className: "max-w-56 min-w-40" };

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger render={trigger}>{children}</DropdownMenuTrigger>
        <DropdownMenuContent align={align} collisionBoundary={box.collisionBoundary} className="w-40">
          <DropdownMenuItem onClick={() => onPick(null)} className="gap-2 py-1.5">
            <CircleDashed className="text-muted-foreground" /> No category
            {current === null && <Check className="ml-auto" />}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuSub>
            <DropdownMenuSubTrigger className="gap-2 py-1.5">
              <PaintedIcon icon={Layers} color={PAGE_COLORS.categories} /> Category
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent {...box}>
              {list(null)}
            </DropdownMenuSubContent>
          </DropdownMenuSub>
          <DropdownMenuSub>
            <DropdownMenuSubTrigger className="gap-2 py-1.5">
              <PaintedIcon icon={FolderIcon} color={PAGE_COLORS.folders} /> Folder
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent {...box}>
              {folders.map((folder) => (
                <DropdownMenuSub key={folder.id}>
                  <DropdownMenuSubTrigger className="gap-2 py-1.5">
                    <PaintedIcon icon={FolderIcon} color={folder.color} />
                    <span className="truncate">{folder.name}</span>
                    {folder.id === currentFolder && <Check className="ml-auto" />}
                  </DropdownMenuSubTrigger>
                  <DropdownMenuSubContent {...box}>{list(folder)}</DropdownMenuSubContent>
                </DropdownMenuSub>
              ))}
              {folders.length > 0 && <DropdownMenuSeparator />}
              <DropdownMenuItem onClick={addFolder} className="gap-2 py-1.5">
                <Plus className="text-muted-foreground" /> New folder
              </DropdownMenuItem>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
        </DropdownMenuContent>
      </DropdownMenu>
      {naming && <NameDialog key={naming.title} request={naming} onClose={() => setNaming(null)} />}
    </>
  );
}
