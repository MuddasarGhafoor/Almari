"use client";

import { toast } from "sonner";
import type { useVault } from "@/components/vault/vault-provider";
import { noteText, restoreNote, trashNote, type Category, type Note, type NoteColor } from "@/lib/vault/model";

type Commit = ReturnType<typeof useVault>["commit"];

/** Things you can do to one note or to several selected ones. The big ones can be undone. */
export function noteActions(notes: Note[], commit: Commit) {
  const saveWithUndo = (change: (note: Note) => Note, message: string) => {
    commit({ save: notes.map(change) });
    const text = notes.length > 1 ? `${notes.length} notes ${message}` : message[0].toUpperCase() + message.slice(1);
    toast(text, { action: { label: "Undo", onClick: () => commit({ save: notes }) } });
  };
  const allPinned = notes.every((note) => note.pinned);

  return {
    allPinned,
    copy: () =>
      navigator.clipboard.writeText(notes.map((note) => noteText(note).trim() || note.title).join("\n\n")).then(
        () => toast.success("Copied"),
        () => toast.error("Couldn't copy. Open the note and copy the text yourself."),
      ),
    togglePin: () => commit({ save: notes.map((note) => ({ ...note, pinned: !allPinned, archived: false })) }),
    setColor: (color: NoteColor) => commit({ save: notes.map((note) => ({ ...note, color })) }),
    archive: () => saveWithUndo((note) => ({ ...note, archived: true, pinned: false }), "archived"),
    unarchive: () => saveWithUndo((note) => ({ ...note, archived: false }), "moved out of the archive"),
    trash: () => saveWithUndo((note) => trashNote(note), "moved to the trash"),
    restore: () => saveWithUndo(restoreNote, "restored"),
    moveTo: (category: Category | null) =>
      saveWithUndo(
        (note) => ({ ...note, categoryId: category?.id ?? null }),
        category ? `moved to ${category.name}` : "taken out of the category",
      ),
  };
}
