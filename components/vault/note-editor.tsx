"use client";

import { useEffect, useRef, useState } from "react";
import {
  Archive,
  ArchiveRestore,
  ArrowLeft,
  Copy,
  ExternalLink,
  ListChecks,
  Palette,
  Pin,
  Plus,
  Text,
  Trash2,
  Undo2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { noteActions } from "@/components/vault/note-actions";
import { closeNote } from "@/components/vault/use-place";
import { useVault } from "@/components/vault/vault-provider";
import { cn } from "@/lib/utils";
import {
  categoriesIn,
  categoryOf,
  editNote,
  firstLink,
  isEmptyNote,
  mergeVersions,
  newId,
  NOTE_COLORS,
  sortedFolders,
  switchKind,
  type Note,
} from "@/lib/vault/model";

const SAVE_DELAY = 400;
const INBOX = "inbox";
/** Stays under the limit for one locked note (MAX_SEALED), also in Urdu and other scripts. */
const MAX_BODY_LENGTH = 90_000;

/** Opens one note. Changes save by themselves; a note left empty is removed. Use `key={note.id}`. */
export function NoteEditor({ note, onDeleteForever }: { note: Note; onDeleteForever: () => void }) {
  const { data, commit, watch } = useVault();
  const [draft, setDraft] = useState(note);
  /** The version still to be saved, if any */
  const unsaved = useRef<Note | null>(null);
  /** The version we started from: last saved here, or last heard from another device */
  const known = useRef(note);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const save = useRef(commit);
  const [focusItem, setFocusItem] = useState<string | null>(null);

  useEffect(() => {
    save.current = commit;
  }, [commit]);

  const flush = () => {
    clearTimeout(timer.current);
    if (unsaved.current) {
      known.current = unsaved.current;
      save.current({ save: [unsaved.current] });
    }
    unsaved.current = null;
  };

  // Another device or tab changed this note while it's open here.
  useEffect(
    () =>
      watch(note.id, (theirs) => {
        if (theirs.type !== "note") return;
        const ours = unsaved.current;
        const { item, copy } = ours ? mergeVersions(known.current, ours, theirs) : { item: theirs };
        known.current = theirs;
        if (ours) unsaved.current = item as Note;
        if (copy) save.current({ save: [copy] });
        setDraft(item as Note);
      }),
    [note.id, watch],
  );

  // Saves what's left when the note closes, also with Back or when the tab is put away.
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === "hidden") flush();
    };
    document.addEventListener("visibilitychange", onHide);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      flush();
    };
  }, []);

  const change = (next: Note) => {
    setDraft(next);
    unsaved.current = next;
    clearTimeout(timer.current);
    timer.current = setTimeout(flush, SAVE_DELAY);
  };
  const edit = (part: Partial<Note>) => change(editNote(draft, part));

  /** For actions that save the note themselves and then close it. */
  const finish = (action: () => void) => {
    clearTimeout(timer.current);
    unsaved.current = null;
    action();
    closeNote();
  };

  const close = () => {
    if (!inTrash && isEmptyNote(draft)) {
      const isSaved = data.notes.some((saved) => saved.id === draft.id);
      return finish(() => commit({ remove: isSaved ? [draft.id] : [] }));
    }
    closeNote();
  };

  const actions = noteActions(draft, commit);
  const inTrash = draft.trashedAt !== null;
  const link = firstLink(draft);

  const setItem = (id: string, part: { text?: string; done?: boolean }) =>
    edit({ items: draft.items.map((item) => (item.id === id ? { ...item, ...part } : item)) });
  const addItem = (index: number) => {
    const item = { id: newId(), text: "", done: false };
    setFocusItem(item.id);
    edit({ items: draft.items.toSpliced(index, 0, item) });
  };
  const removeItem = (index: number) => {
    setFocusItem(draft.items[index - 1]?.id ?? null);
    edit({ items: draft.items.toSpliced(index, 1) });
  };

  const places = [
    { value: INBOX, label: "Inbox" },
    ...categoriesIn(data, null).map((category) => ({ value: category.id, label: category.name })),
    ...sortedFolders(data).flatMap((folder) =>
      categoriesIn(data, folder.id).map((category) => ({ value: category.id, label: `${folder.name} / ${category.name}` })),
    ),
  ];

  return (
    <Dialog open onOpenChange={(open) => !open && close()}>
      <DialogContent
        showCloseButton={false}
        data-note-color={draft.color}
        className="flex flex-col gap-0 bg-note p-0 max-sm:inset-0 max-sm:h-dvh max-sm:max-w-none max-sm:translate-x-0 max-sm:translate-y-0 max-sm:rounded-none sm:max-h-[85dvh] sm:min-h-80 sm:max-w-2xl"
      >
        <DialogTitle className="sr-only">{draft.title || "Note"}</DialogTitle>

        <div className="flex items-center gap-1 px-2 pt-2 sm:px-3 sm:pt-3">
          <Button variant="ghost" size="icon-lg" onClick={close} aria-label="Back" className="sm:hidden">
            <ArrowLeft />
          </Button>
          {inTrash ? (
            <p className="px-2 text-muted-foreground">In the trash</p>
          ) : (
            <Select
              items={places}
              value={categoryOf(data, draft)?.id ?? INBOX}
              onValueChange={(value) => change({ ...draft, categoryId: value === INBOX ? null : value })}
            >
              <SelectTrigger aria-label="Category" className="max-w-56 min-w-0 border-transparent bg-transparent hover:bg-foreground/5 dark:bg-transparent">
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="max-h-72 min-w-48">
                {places.map((place) => (
                  <SelectItem key={place.value} value={place.value}>
                    {place.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          <div className="ml-auto flex items-center gap-1">
            {!inTrash && (
              <Button
                variant="ghost"
                size="icon-lg"
                aria-label="Pin"
                aria-pressed={draft.pinned}
                title={draft.pinned ? "Unpin" : "Pin"}
                onClick={() => change({ ...draft, pinned: !draft.pinned, archived: false })}
              >
                <Pin className={cn(draft.pinned && "fill-current")} />
              </Button>
            )}
            <Button variant="ghost" size="icon-lg" onClick={close} aria-label="Close" className="max-sm:hidden">
              <X />
            </Button>
          </div>
        </div>

        <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto px-4 py-3 sm:px-6">
          <textarea
            value={draft.title}
            onChange={(event) => edit({ title: event.target.value.replace(/\n/g, " ") })}
            readOnly={inTrash}
            rows={1}
            maxLength={200}
            placeholder="Title"
            aria-label="Title"
            className="field-sizing-content w-full shrink-0 resize-none bg-transparent text-xl font-medium outline-none placeholder:text-muted-foreground"
          />
          {draft.kind === "text" ? (
            <textarea
              value={draft.body}
              onChange={(event) => edit({ body: event.target.value })}
              readOnly={inTrash}
              maxLength={MAX_BODY_LENGTH}
              autoFocus={!inTrash && isEmptyNote(note)}
              placeholder="Write a note or paste a link"
              aria-label="Note"
              className="field-sizing-content min-h-32 w-full flex-1 resize-none bg-transparent text-base leading-relaxed outline-none placeholder:text-muted-foreground"
            />
          ) : (
            <div className="space-y-1">
              {draft.items.map((item, index) => (
                <div key={item.id} className="group/item flex items-center gap-3">
                  <Checkbox
                    checked={item.done}
                    disabled={inTrash}
                    onCheckedChange={(done) => setItem(item.id, { done })}
                    aria-label={`Done: ${item.text || "empty item"}`}
                    className="border-foreground/40"
                  />
                  <input
                    value={item.text}
                    onChange={(event) => setItem(item.id, { text: event.target.value })}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" && !event.nativeEvent.isComposing) {
                        event.preventDefault();
                        addItem(index + 1);
                      }
                      if (event.key === "Backspace" && item.text === "") {
                        event.preventDefault();
                        removeItem(index);
                      }
                    }}
                    readOnly={inTrash}
                    autoFocus={item.id === focusItem}
                    aria-label="List item"
                    className={cn("h-9 min-w-0 flex-1 bg-transparent text-base outline-none", item.done && "text-muted-foreground line-through")}
                  />
                  {!inTrash && (
                    <Button variant="ghost" size="icon-sm" aria-label="Remove item" className="text-muted-foreground" onClick={() => removeItem(index)}>
                      <X />
                    </Button>
                  )}
                </div>
              ))}
              {!inTrash && (
                <Button variant="ghost" className="-ml-2 text-muted-foreground" onClick={() => addItem(draft.items.length)}>
                  <Plus /> Add item
                </Button>
              )}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1 px-2 py-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))] sm:px-4 sm:pb-3">
          {inTrash ? (
            <>
              <Button variant="ghost" onClick={() => finish(actions.restore)}>
                <Undo2 /> Restore
              </Button>
              <Button variant="destructive" onClick={onDeleteForever}>
                <Trash2 /> Delete forever
              </Button>
            </>
          ) : (
            <>
              <Popover>
                <PopoverTrigger render={<Button variant="ghost" size="icon-lg" aria-label="Color" title="Color" />}>
                  <Palette />
                </PopoverTrigger>
                <PopoverContent side="top" align="start" className="flex w-auto flex-row flex-wrap gap-2 p-3">
                  {NOTE_COLORS.map((color) => (
                    <button
                      key={color}
                      type="button"
                      data-note-color={color}
                      aria-label={color === "none" ? "No color" : color}
                      aria-pressed={draft.color === color}
                      onClick={() => change({ ...draft, color })}
                      className="size-7 rounded-full border border-foreground/20 bg-note outline-offset-2 outline-ring aria-pressed:outline-2"
                    />
                  ))}
                </PopoverContent>
              </Popover>
              <Button
                variant="ghost"
                size="icon-lg"
                aria-label={draft.kind === "text" ? "Turn into a checklist" : "Turn into text"}
                title={draft.kind === "text" ? "Turn into a checklist" : "Turn into text"}
                onClick={() => {
                  const next = switchKind(draft);
                  if (next.kind === "list" && next.items.length === 0) {
                    const item = { id: newId(), text: "", done: false };
                    setFocusItem(item.id);
                    next.items = [item];
                  }
                  edit(next);
                }}
              >
                {draft.kind === "text" ? <ListChecks /> : <Text />}
              </Button>
              <Button
                variant="ghost"
                size="icon-lg"
                aria-label={draft.archived ? "Take out of archive" : "Archive"}
                title={draft.archived ? "Take out of archive" : "Archive"}
                disabled={isEmptyNote(draft)}
                onClick={() => finish(actions.toggleArchive)}
              >
                {draft.archived ? <ArchiveRestore /> : <Archive />}
              </Button>
              <Button
                variant="ghost"
                size="icon-lg"
                aria-label="Move to trash"
                title="Move to trash"
                disabled={isEmptyNote(draft)}
                onClick={() => finish(actions.trash)}
              >
                <Trash2 />
              </Button>
              <div className="ml-auto flex items-center gap-1">
                {link && (
                  <Button
                    variant="ghost"
                    size="lg"
                    nativeButton={false}
                    render={<a href={link.url} target="_blank" rel="noopener noreferrer" />}
                    className="max-w-44"
                  >
                    <ExternalLink /> <span className="truncate">{link.site}</span>
                  </Button>
                )}
                <Button variant="ghost" size="lg" onClick={actions.copy} disabled={isEmptyNote(draft)}>
                  <Copy /> Copy
                </Button>
              </div>
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
