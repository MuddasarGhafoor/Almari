"use client";

import { memo } from "react";
import {
  Archive,
  ArchiveRestore,
  ArrowDownToLine,
  ArrowUpToLine,
  Check,
  ChevronDown,
  Copy,
  Ellipsis,
  Layers,
  Pin,
  PinOff,
  Square,
  SquareCheck,
  Trash2,
  Undo2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { PaintedIcon } from "@/components/vault/colors";
import { LinkBox } from "@/components/vault/link-box";
import { noteActions } from "@/components/vault/note-actions";
import { PlaceMenu } from "@/components/vault/place-menu";
import { useMoveSpace } from "@/components/vault/private-door";
import { RichText } from "@/components/vault/rich-text";
import { openNote } from "@/components/vault/use-place";
import { useVault } from "@/components/vault/vault-provider";
import { cn } from "@/lib/utils";
import { isOnlyLinks } from "@/lib/vault/links";
import { categoryOf, noteLinks, noteText, setLinkTitle, trashDaysLeft, type Note } from "@/lib/vault/model";

const SHOWN_ITEMS = 10;
const SHOWN_LINKS = 3;

type Props = {
  note: Note;
  selected: boolean;
  /** Some notes are selected: a click selects instead of opening */
  selecting: boolean;
  onToggle: (id: string) => void;
  onDeleteForever: (ids: string[]) => void;
  /** Not in lists with a fixed order */
  onMoveToEnd?: (id: string, end: "top" | "bottom") => void;
};

/** Memoized, because the grid draws often while a card is dragged. */
export const NoteCard = memo(function NoteCard({ note, selected, selecting, onToggle, onDeleteForever, onMoveToEnd }: Props) {
  const { data, commit } = useVault();
  const actions = noteActions([note], commit);
  const moveSpace = useMoveSpace();
  const links = noteLinks(note);
  const inTrash = note.trashedAt !== null;
  const items = note.items.filter((item) => item.text.trim());
  const category = categoryOf(data, note);
  const folder = category && data.folders.find((item) => item.id === category.folderId);
  const name = note.title || "note without a title";
  // Only links: their boxes say enough.
  const hasText = note.kind === "list" ? items.length > 0 : Boolean(note.rich ?? note.body) && !isOnlyLinks(noteText(note));

  return (
    <article
      data-note-color={note.color}
      className={cn(
        "group relative min-w-0 rounded-xl border bg-note transition-shadow hover:shadow-sm",
        selected && "border-ring ring-2 ring-ring",
      )}
    >
      {/* Covers the card, so a click anywhere opens the note. The buttons sit above it. */}
      <button
        type="button"
        onClick={(event) => (selecting || event.ctrlKey || event.metaKey ? onToggle(note.id) : openNote(note.id))}
        aria-label={selecting ? `Select ${name}` : `Open ${name}`}
        aria-pressed={selecting ? selected : undefined}
        className="absolute inset-0 rounded-xl outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
      />
      <button
        type="button"
        data-no-drag
        onClick={() => onToggle(note.id)}
        aria-label={`Select ${name}`}
        aria-pressed={selected}
        title="Select"
        className={cn(
          "absolute -top-2.5 -left-2.5 z-[1] flex size-6 items-center justify-center rounded-full border border-foreground/20 bg-popover text-popover-foreground opacity-0 outline-none group-hover:opacity-100 focus-visible:opacity-100 focus-visible:ring-3 focus-visible:ring-ring/50 pointer-coarse:hidden",
          selected && "border-transparent bg-foreground text-background opacity-100 pointer-coarse:flex",
        )}
      >
        <Check className="size-4" />
      </button>

      <div className="p-3.5 sm:p-4">
        {note.pinned && <Pin aria-label="Pinned" className="float-right mt-0.5 ml-2 size-3.5 fill-current text-muted-foreground" />}
        {note.title && <h3 className={cn("line-clamp-3 font-medium wrap-anywhere", hasText && "mb-1.5")}>{note.title}</h3>}
        {note.kind === "list" ? (
          <ul className="space-y-1 text-sm">
            {items.slice(0, SHOWN_ITEMS).map((item) => (
              <li key={item.id} className={cn("flex gap-2", item.done && "text-muted-foreground line-through")}>
                {item.done ? <SquareCheck className="mt-0.5 size-4 shrink-0" /> : <Square className="mt-0.5 size-4 shrink-0" />}
                <span className="line-clamp-2 min-w-0 wrap-anywhere">{item.text}</span>
              </li>
            ))}
            {items.length > SHOWN_ITEMS && <li className="text-muted-foreground">{items.length - SHOWN_ITEMS} more</li>}
          </ul>
        ) : !hasText ? null : note.rich ? (
          <div className="rich-text line-clamp-12 text-sm">
            <RichText node={note.rich} />
          </div>
        ) : (
          <p className="line-clamp-12 text-sm whitespace-pre-wrap wrap-anywhere">{note.body}</p>
        )}
        {links.length > 0 && (
          // The free space below belongs to the note: a click there opens the note, not a link.
          <div className={cn("mb-7", (hasText || note.title) && "mt-2.5")}>
            <div data-no-drag className={cn("grid gap-1.5", selecting && "pointer-events-none")}>
              {links.slice(0, SHOWN_LINKS).map((link) => (
                <LinkBox
                  key={link.url}
                  link={link}
                  onTitle={inTrash ? undefined : (title) => commit({ save: [setLinkTitle(note, link.url, title)] })}
                />
              ))}
            </div>
            {links.length > SHOWN_LINKS && <p className="mt-2 text-sm text-muted-foreground">{links.length - SHOWN_LINKS} more</p>}
          </div>
        )}
      </div>

      <div data-no-drag className="relative flex items-center gap-0.5 border-t border-foreground/10 px-1.5 py-1 sm:px-2">
        {inTrash ? (
          <>
            <span className="mr-auto truncate pl-1.5 text-xs text-muted-foreground">{trashDaysLeft(note)} days left</span>
            <Button variant="ghost" size="icon-sm" aria-label="Restore" title="Restore" onClick={actions.restore}>
              <Undo2 />
            </Button>
            <Button variant="ghost" size="icon-sm" aria-label="Delete forever" title="Delete forever" onClick={() => onDeleteForever([note.id])}>
              <Trash2 />
            </Button>
          </>
        ) : (
          <>
            <div className="mr-auto flex min-w-0">
              <PlaceMenu
                current={category?.id ?? null}
                onPick={(next) => next?.id !== category?.id && actions.moveTo(next)}
                trigger={
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={`Category: ${category?.name ?? "none"}`}
                    title={category ? [folder?.name, category.name].filter(Boolean).join(" / ") : "Add to a category"}
                    className="min-w-0 shrink justify-start px-1.5 text-xs font-normal text-muted-foreground"
                  />
                }
              >
                {category && <PaintedIcon icon={Layers} color={category.color} className="size-3.5!" />}
                <span className="truncate">{category?.name ?? "No category"}</span>
                <ChevronDown className="size-3! max-sm:hidden" />
              </PlaceMenu>
            </div>
            <Button variant="ghost" size="icon-sm" aria-label="Copy text" title="Copy text" onClick={actions.copy}>
              <Copy />
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label="More" title="More" />}>
                <Ellipsis />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-48">
                <DropdownMenuItem onClick={actions.togglePin}>
                  {note.pinned ? <PinOff /> : <Pin />} {note.pinned ? "Unpin" : "Pin"}
                </DropdownMenuItem>
                {onMoveToEnd && (
                  <>
                    <DropdownMenuItem onClick={() => onMoveToEnd(note.id, "top")}>
                      <ArrowUpToLine /> Move to the top
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => onMoveToEnd(note.id, "bottom")}>
                      <ArrowDownToLine /> Move to the bottom
                    </DropdownMenuItem>
                  </>
                )}
                <DropdownMenuItem onClick={note.archived ? actions.unarchive : actions.archive}>
                  {note.archived ? <ArchiveRestore /> : <Archive />} {note.archived ? "Take out of archive" : "Archive"}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => moveSpace.run([note])}>
                  <moveSpace.Icon /> {moveSpace.label}
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem variant="destructive" onClick={actions.trash}>
                  <Trash2 /> Move to trash
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </>
        )}
      </div>
    </article>
  );
});
