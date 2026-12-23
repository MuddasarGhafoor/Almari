"use client";

import { Archive, ArchiveRestore, Copy, Ellipsis, ExternalLink, Pin, PinOff, Square, SquareCheck, Trash2, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { noteActions } from "@/components/vault/note-actions";
import { openNote } from "@/components/vault/use-place";
import { useVault } from "@/components/vault/vault-provider";
import { cn } from "@/lib/utils";
import { firstLink, trashDaysLeft, type Note } from "@/lib/vault/model";

const SHOWN_ITEMS = 6;

/** `place` says where the note is kept, for lists that mix several places. */
export function NoteCard({ note, place, onDeleteForever }: { note: Note; place?: string; onDeleteForever: () => void }) {
  const { commit } = useVault();
  const actions = noteActions(note, commit);
  const link = firstLink(note);
  const inTrash = note.trashedAt !== null;
  const items = note.items.filter((item) => item.text.trim());

  return (
    <article
      data-note-color={note.color}
      className="group relative flex min-w-0 flex-col rounded-xl border bg-note p-3.5 transition-shadow hover:shadow-sm sm:p-4"
    >
      {/* Covers the card, so a click anywhere opens the note. The buttons sit above it. */}
      <button
        type="button"
        onClick={() => openNote(note.id)}
        aria-label={`Open ${note.title || "note without a title"}`}
        className="absolute inset-0 rounded-xl outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
      />
      {note.pinned && <Pin aria-label="Pinned" className="absolute top-4 right-4 size-3.5 fill-current text-muted-foreground" />}
      {note.title && <h3 className={cn("mb-1.5 line-clamp-2 font-medium wrap-anywhere", note.pinned && "pr-6")}>{note.title}</h3>}

      {note.kind === "text" ? (
        <p className={cn("line-clamp-7 text-sm whitespace-pre-wrap wrap-anywhere", note.pinned && !note.title && "pr-6")}>{note.body}</p>
      ) : (
        <ul className="space-y-1 text-sm">
          {items.slice(0, SHOWN_ITEMS).map((item) => (
            <li key={item.id} className={cn("flex gap-2", item.done && "text-muted-foreground line-through")}>
              {item.done ? <SquareCheck className="mt-0.5 size-4 shrink-0" /> : <Square className="mt-0.5 size-4 shrink-0" />}
              <span className="line-clamp-2 min-w-0 wrap-anywhere">{item.text}</span>
            </li>
          ))}
          {items.length > SHOWN_ITEMS && <li className="text-muted-foreground">{items.length - SHOWN_ITEMS} more</li>}
        </ul>
      )}

      <div className="mt-auto flex items-end justify-between gap-2 pt-3">
        <span className="min-w-0 truncate pb-1 text-xs text-muted-foreground">
          {inTrash ? `${trashDaysLeft(note)} days left` : place}
        </span>
        <div className="relative -mr-1.5 -mb-1.5 flex shrink-0">
          {inTrash ? (
            <>
              <Button variant="ghost" size="icon-sm" aria-label="Restore" title="Restore" onClick={actions.restore}>
                <Undo2 />
              </Button>
              <Button variant="ghost" size="icon-sm" aria-label="Delete forever" title="Delete forever" onClick={onDeleteForever}>
                <Trash2 />
              </Button>
            </>
          ) : (
            <>
              {link && (
                <Button
                  variant="ghost"
                  size="icon-sm"
                  nativeButton={false}
                  render={<a href={link.url} target="_blank" rel="noopener noreferrer" />}
                  aria-label={`Open ${link.site}`}
                  title={`Open ${link.site}`}
                >
                  <ExternalLink />
                </Button>
              )}
              <Button variant="ghost" size="icon-sm" aria-label="Copy text" title="Copy text" onClick={actions.copy}>
                <Copy />
              </Button>
              <DropdownMenu>
                <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label="More" title="More" />}>
                  <Ellipsis />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-44">
                  <DropdownMenuItem onClick={actions.togglePin}>
                    {note.pinned ? <PinOff /> : <Pin />} {note.pinned ? "Unpin" : "Pin"}
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={actions.toggleArchive}>
                    {note.archived ? <ArchiveRestore /> : <Archive />} {note.archived ? "Take out of archive" : "Archive"}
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
      </div>
    </article>
  );
}
