"use client";

import { useState } from "react";
import { Folder as FolderIcon, FolderInput, Layers, Palette, Pencil, Pipette, Plus, Trash2 } from "lucide-react";
import {
  DropdownMenuCheckboxItem,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
} from "@/components/ui/dropdown-menu";
import { colorName, PaintedIcon, Swatch } from "@/components/vault/colors";
import { ColorDialog, ConfirmDialog, NameDialog, type ColorRequest, type ConfirmRequest, type NameRequest } from "@/components/vault/dialogs";
import { goTo, listOf, viewKey } from "@/components/vault/use-place";
import { useVault } from "@/components/vault/vault-provider";
import { deleteCategory, deleteFolder, newId, NOTE_COLORS, sortedFolders, type Category, type Folder } from "@/lib/vault/model";
import type { View } from "@/lib/vault/model";

export type PlaceActions = ReturnType<typeof usePlaceActions>;

/** Making and changing folders and categories. `menu` gives the items for one of them; show `dialogs` once. */
export function usePlaceActions(current: View) {
  const { data, commit } = useVault();
  const [naming, setNaming] = useState<NameRequest | null>(null);
  const [coloring, setColoring] = useState<ColorRequest | null>(null);
  const [confirming, setConfirming] = useState<ConfirmRequest | null>(null);
  const folders = sortedFolders(data);

  const addFolder = () =>
    setNaming({
      title: "New folder",
      placeholder: "Links",
      action: "Create folder",
      onSave: (name, color) => {
        const folder: Folder = { type: "folder", id: newId(), name, color, hidden: false, createdAt: Date.now() };
        commit({ save: [folder] });
        goTo({ name: "folder", id: folder.id });
      },
    });

  const addCategory = (folder: Folder | null) =>
    setNaming({
      title: folder ? `New category in ${folder.name}` : "New category",
      placeholder: folder ? "Tech" : "Introductions",
      action: "Create category",
      onSave: (name, color) => {
        const category: Category = {
          type: "category",
          id: newId(),
          name,
          color,
          hidden: false,
          folderId: folder?.id ?? null,
          createdAt: Date.now(),
        };
        commit({ save: [category] });
        // In a folder you often make several, so stay there.
        if (viewKey(current) !== `folder:${folder?.id}`) goTo({ name: "category", id: category.id });
      },
    });

  const change = (place: Folder | Category, part: Partial<Omit<Category, "type">>) =>
    commit({ save: [{ ...place, ...part } as Folder | Category] });

  const rename = (place: Folder | Category) =>
    setNaming({
      title: `Rename ${place.type}`,
      placeholder: place.name,
      name: place.name,
      color: place.color,
      action: "Save",
      onSave: (name, color) => change(place, { name, color }),
    });

  const askDelete = (place: Folder | Category) => {
    const view: View = { name: place.type, id: place.id };
    const leave = () => {
      if (viewKey(current) === viewKey(view)) goTo(listOf(place.type));
    };
    setConfirming(
      place.type === "folder"
        ? {
            title: `Delete the folder ${place.name}?`,
            text: "Its categories and notes stay. The categories will stand on their own.",
            action: "Delete folder",
            onConfirm: () => {
              commit(deleteFolder(data, place.id));
              leave();
            },
          }
        : {
            title: `Delete the category ${place.name}?`,
            text: "Its notes move to the trash, including archived ones. You can restore them for 30 days.",
            action: "Delete category",
            onConfirm: () => {
              commit(deleteCategory(data, place.id));
              leave();
            },
          },
    );
  };

  const menu = (place: Folder | Category) => {
    const parent = place.type === "category" ? folders.find((folder) => folder.id === place.folderId) : undefined;
    const otherFolders = folders.filter((folder) => folder.id !== parent?.id);
    return (
      <>
        {place.type === "folder" && (
          <DropdownMenuItem onClick={() => addCategory(place)}>
            <Plus /> New category
          </DropdownMenuItem>
        )}
        <DropdownMenuItem onClick={() => rename(place)}>
          <Pencil /> Rename
        </DropdownMenuItem>
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>
            <Palette /> Color
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent className="grid grid-cols-3 gap-1 p-2">
            {NOTE_COLORS.map((color) => (
              <DropdownMenuItem
                key={color}
                aria-label={colorName(color)}
                title={colorName(color)}
                onClick={() => change(place, { color })}
                className="justify-center p-1.5"
              >
                <span className="size-7">
                  <Swatch color={color} look="dot" selected={(place.color ?? "none") === color} />
                </span>
              </DropdownMenuItem>
            ))}
            <DropdownMenuItem
              onClick={() => setColoring({ name: place.name, color: place.color ?? "none", onSave: (color) => change(place, { color }) })}
              className="col-span-3 mt-1"
            >
              <Pipette /> Any color
            </DropdownMenuItem>
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        {place.type === "category" && (otherFolders.length > 0 || parent) && (
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>
              <FolderInput /> Move to folder
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="max-w-56">
              {otherFolders.map((folder) => (
                <DropdownMenuItem key={folder.id} onClick={() => change(place, { folderId: folder.id })}>
                  <PaintedIcon icon={FolderIcon} color={folder.color} /> <span className="truncate">{folder.name}</span>
                </DropdownMenuItem>
              ))}
              {parent && (
                <DropdownMenuItem onClick={() => change(place, { folderId: null })}>
                  <Layers /> No folder
                </DropdownMenuItem>
              )}
            </DropdownMenuSubContent>
          </DropdownMenuSub>
        )}
        <DropdownMenuSeparator />
        {/* A category in a folder that isn't shown isn't shown either. */}
        <DropdownMenuCheckboxItem
          checked={!place.hidden && !parent?.hidden}
          disabled={parent?.hidden}
          onCheckedChange={(shown) => change(place, { hidden: !shown })}
        >
          Show in Notes
        </DropdownMenuCheckboxItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" onClick={() => askDelete(place)}>
          <Trash2 /> Delete
        </DropdownMenuItem>
      </>
    );
  };

  const dialogs = (
    <>
      {naming && <NameDialog request={naming} onClose={() => setNaming(null)} />}
      {coloring && <ColorDialog request={coloring} onClose={() => setColoring(null)} />}
      {confirming && <ConfirmDialog request={confirming} onClose={() => setConfirming(null)} />}
    </>
  );

  return { addFolder, addCategory, menu, dialogs };
}
