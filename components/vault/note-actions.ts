"use client";

import { toast } from "sonner";
import { noteText, restoreNote, trashNote, type Note } from "@/lib/vault/model";
import type { useVault } from "@/components/vault/vault-provider";

type Commit = ReturnType<typeof useVault>["commit"];

/** Things you can do to a note from its card or the editor. The big ones can be undone. */
export function noteActions(note: Note, commit: Commit) {
  const saveWithUndo = (changed: Note, message: string) => {
    commit({ save: [changed] });
    toast(message, { action: { label: "Undo", onClick: () => commit({ save: [note] }) } });
  };
  return {
    copy: () =>
      navigator.clipboard.writeText(noteText(note).trim() || note.title).then(
        () => toast.success("Copied"),
        () => toast.error("Couldn't copy. Open the note and copy the text yourself."),
      ),
    togglePin: () => commit({ save: [{ ...note, pinned: !note.pinned, archived: false }] }),
    toggleArchive: () =>
      note.archived
        ? saveWithUndo({ ...note, archived: false }, "Moved out of the archive")
        : saveWithUndo({ ...note, archived: true, pinned: false }, "Archived"),
    trash: () => saveWithUndo(trashNote(note), "Moved to the trash"),
    restore: () => saveWithUndo(restoreNote(note), "Restored"),
    moveTo: (categoryId: string | null) => commit({ save: [{ ...note, categoryId }] }),
  };
}
