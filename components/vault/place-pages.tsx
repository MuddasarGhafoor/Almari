"use client";

import { ArrowLeft, Ellipsis, EyeOff, Folder as FolderIcon, Layers } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { PaintedIcon } from "@/components/vault/colors";
import type { PlaceActions } from "@/components/vault/place-actions";
import { goTo, goUp, listOf } from "@/components/vault/use-place";
import { useVault } from "@/components/vault/vault-provider";
import { categoriesIn, notesIn, sortedFolders, type Category, type Folder } from "@/lib/vault/model";

const count = (number: number, one: string, many: string) => `${number} ${number === 1 ? one : many}`;

/** Folder and category pages: the way back, and where you are. */
export function PlaceHeader({ place, places }: { place: Folder | Category; places: PlaceActions }) {
  const { data } = useVault();
  const parent = place.type === "category" ? data.folders.find((folder) => folder.id === place.folderId) : undefined;
  return (
    <div data-slide className="mb-4 -ml-2 flex min-w-0 items-center gap-1">
      <Button
        variant="ghost"
        size="icon-lg"
        onClick={() => goUp(parent ? { name: "folder", id: parent.id } : listOf(place.type))}
        aria-label="Back"
        title="Back"
      >
        <ArrowLeft className="size-5" />
      </Button>
      <p aria-hidden className="flex min-w-0 items-center gap-2 text-sm font-medium">
        <PaintedIcon icon={place.type === "folder" ? FolderIcon : Layers} color={place.color} className="size-4" />
        <span className="truncate">{place.name}</span>
      </p>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={<Button variant="ghost" size="icon-sm" aria-label={`Options for ${place.name}`} className="text-muted-foreground" />}
        >
          <Ellipsis />
        </DropdownMenuTrigger>
        <DropdownMenuContent className="w-44">{places.menu(place)}</DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

export function FoldersPage({ places }: { places: PlaceActions }) {
  const { data } = useVault();
  return <PlaceCards list={sortedFolders(data)} places={places} empty="No folders yet. Use the plus button to add one, such as Links." />;
}

/** The categories of one folder, or the ones without a folder. */
export function CategoriesPage({ folder, places }: { folder: Folder | null; places: PlaceActions }) {
  const { data } = useVault();
  return (
    <PlaceCards
      list={categoriesIn(data, folder?.id ?? null)}
      places={places}
      empty={folder ? "No categories yet. Use the plus button to add one." : "No categories yet. Use the plus button to add one, such as Introductions."}
    />
  );
}

function PlaceCards({ list, places, empty }: { list: (Folder | Category)[]; places: PlaceActions; empty: string }) {
  const { data } = useVault();
  if (list.length === 0) return <Message>{empty}</Message>;
  return (
    <ul className="grid grid-cols-2 gap-3 max-[22rem]:grid-cols-1 sm:grid-cols-[repeat(auto-fill,minmax(14rem,1fr))] sm:gap-4">
      {list.map((place) => (
        <li key={place.id} data-slide className="relative flex min-w-0 items-center rounded-xl border bg-card transition-shadow hover:shadow-sm">
          <button
            type="button"
            onClick={() => goTo({ name: place.type, id: place.id })}
            className="flex min-w-0 flex-1 items-center gap-3 rounded-xl py-4 pl-4 text-left outline-none after:absolute after:inset-0 after:rounded-xl focus-visible:after:ring-3 focus-visible:after:ring-ring/50"
          >
            <PaintedIcon icon={place.type === "folder" ? FolderIcon : Layers} color={place.color} className="size-5" />
            <span className="min-w-0">
              <span className="flex items-center gap-1.5 font-medium">
                <span className="truncate">{place.name}</span>
                {place.hidden && <EyeOff aria-label="Not shown in Notes" className="size-3.5 shrink-0 text-muted-foreground" />}
              </span>
              <span className="block truncate text-sm text-muted-foreground">
                {place.type === "folder"
                  ? count(categoriesIn(data, place.id).length, "category", "categories")
                  : count(notesIn(data, { name: "category", id: place.id }).length, "note", "notes")}
              </span>
            </span>
          </button>
          <DropdownMenu>
            <DropdownMenuTrigger
              render={<Button variant="ghost" size="icon-sm" aria-label={`Options for ${place.name}`} className="relative z-[1] mr-2 text-muted-foreground" />}
            >
              <Ellipsis />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-44">
              {places.menu(place)}
            </DropdownMenuContent>
          </DropdownMenu>
        </li>
      ))}
    </ul>
  );
}

export const Message = ({ children }: { children: string }) => (
  <p data-slide className="rounded-xl border border-dashed px-4 py-14 text-center text-sm text-pretty text-muted-foreground">{children}</p>
);
