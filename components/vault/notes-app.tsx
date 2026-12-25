"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Lock, Plus, Search, X } from "lucide-react";
import { LogoMark } from "@/components/logo";
import { Button } from "@/components/ui/button";
import { AccountMenu } from "@/components/vault/account-menu";
import { ConfirmDialog, type ConfirmRequest } from "@/components/vault/dialogs";
import { NoteCard } from "@/components/vault/note-card";
import { NoteEditor } from "@/components/vault/note-editor";
import { NoteGrid } from "@/components/vault/note-grid";
import { PhoneBar } from "@/components/vault/phone-bar";
import { usePlaceActions } from "@/components/vault/place-actions";
import { usePrivateLock } from "@/components/vault/private-door";
import { CategoriesPage, FoldersPage, Message, PlaceHeader } from "@/components/vault/place-pages";
import { SelectionBar, useSelection, useSelectionBox } from "@/components/vault/selection";
import { Sidebar } from "@/components/vault/sidebar";
import { SyncBanner, SyncButton } from "@/components/vault/sync-status";
import { TaskEditor } from "@/components/vault/task-editor";
import { TaskList, TasksPage } from "@/components/vault/tasks-page";
import { TestNotesBanner } from "@/components/vault/test-notes";
import { closeNote, goTo, openNote, openTask, usePlace, viewKey } from "@/components/vault/use-place";
import { useSyncState, useVault } from "@/components/vault/vault-provider";
import { cn } from "@/lib/utils";
import { isOnlyLinks, SHARE_MARK, sharedNote } from "@/lib/vault/links";
import {
  moveNote,
  newNote,
  notesIn,
  searchNotes,
  type Note,
  type VaultData,
  type View,
} from "@/lib/vault/model";
import { newTask, searchTasks, type Task } from "@/lib/vault/tasks";

const PAGE_NAMES = { all: "Notes", tasks: "Tasks", folders: "Folders", categories: "Categories", archive: "Archive", trash: "Trash" };

/** Pages that show something else than notes */
const NO_NOTES: View["name"][] = ["folder", "folders", "categories", "tasks"];

export function NotesApp() {
  const { data, commit, isPrivate } = useVault();
  const lock = usePrivateLock();
  const { view: asked, noteId, taskId } = usePlace();
  const [query, setQuery] = useState("");
  /** A new note, until its first words are saved */
  const [fresh, setFresh] = useState<Note | null>(null);
  const [freshTask, setFreshTask] = useState<Task | null>(null);
  const [confirming, setConfirming] = useState<ConfirmRequest | null>(null);

  const view = useMemo(() => existingView(data, asked), [data, asked]);
  const places = usePlaceActions(view);
  const searching = query.trim() !== "";
  const place =
    view.name === "folder"
      ? data.folders.find((folder) => folder.id === view.id)
      : view.name === "category"
        ? data.categories.find((category) => category.id === view.id)
        : undefined;
  const folder = !searching && place?.type === "folder" ? place : null;

  const notes = useMemo(
    () => (searching ? searchNotes(data, query) : NO_NOTES.includes(view.name) ? [] : notesIn(data, view)),
    [data, view, searching, query],
  );
  const foundTasks = useMemo(() => (searching ? searchTasks(data, query) : []), [data, searching, query]);
  const selection = useSelection(notes, searching ? "search" : viewKey(view));
  const selectionBox = useSelectionBox(selection);
  const opened = noteId ? (data.notes.find((note) => note.id === noteId) ?? (fresh?.id === noteId ? fresh : null)) : null;
  const openedTask = taskId ? (data.tasks.find((task) => task.id === taskId) ?? (freshTask?.id === taskId ? freshTask : null)) : null;

  // Dragging makes no sense in results, or in the trash, which is sorted by day.
  const hasOwnOrder = !searching && view.name !== "trash";
  const sections = useMemo(
    () => [notes.filter((note) => note.pinned && hasOwnOrder), notes.filter((note) => !note.pinned || !hasOwnOrder)].filter((list) => list.length > 0),
    [notes, hasOwnOrder],
  );
  const move = (list: Note[], id: string, to: number) => commit({ save: moveNote(list, id, to) });
  const moveToEnd = useCallback(
    (id: string, end: "top" | "bottom") => {
      const list = sections.find((section) => section.some((note) => note.id === id)) ?? [];
      commit({ save: moveNote(list, id, end === "top" ? 0 : list.length - 1) });
    },
    [sections, commit],
  );

  const categoryId = view.name === "category" ? view.id : null;
  const addNote = () => {
    const note = newNote(categoryId);
    setFresh(note);
    openNote(note.id);
  };
  const addTask = () => {
    const task = newTask();
    setFreshTask(task);
    openTask(task.id);
  };
  /** Saves right away, then opens it, to pick a category or write something with it. */
  const addShared = (shared: Parameters<typeof sharedNote>[0]) => {
    const content = sharedNote(shared);
    if (!content) return;
    const note = { ...newNote(categoryId), ...content };
    commit({ save: [note] });
    openNote(note.id);
  };
  const incoming = useRef(addShared);
  useEffect(() => {
    incoming.current = addShared;
  });

  // Shared from another app on the phone. It waits in the address until the notes are open.
  useEffect(() => {
    const { hash, pathname } = window.location;
    if (!hash.startsWith(SHARE_MARK)) return;
    const shared = new URLSearchParams(hash.slice(SHARE_MARK.length));
    window.history.replaceState(null, "", pathname);
    incoming.current({ title: shared.get("title"), text: shared.get("text"), url: shared.get("url") });
  }, []);

  // Links pasted anywhere on the page become a note.
  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      const target = event.target as Element | null;
      if (target?.closest?.("input, textarea, [contenteditable=true]")) return;
      if (document.querySelector(':is([role="dialog"], [role="alertdialog"])[data-open]')) return;
      const text = event.clipboardData?.getData("text/plain").trim() ?? "";
      if (!isOnlyLinks(text)) return;
      event.preventDefault();
      incoming.current({ text });
    };
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  }, []);

  const add =
    folder || (!searching && view.name === "categories")
      ? { label: "New category", run: () => places.addCategory(folder) }
      : !searching && view.name === "folders"
        ? { label: "New folder", run: places.addFolder }
        : !searching && view.name === "tasks"
          ? { label: "New task", run: addTask }
          : { label: "New note", run: addNote };

  const openedId = opened?.id;
  const clearSelection = selection.clear;
  const askDeleteForever = useCallback(
    (ids: string[]) =>
      setConfirming({
        title: ids.length === 1 ? "Delete this note forever?" : `Delete ${ids.length} notes forever?`,
        text: "This can't be undone.",
        action: "Delete forever",
        onConfirm: () => {
          commit({ remove: ids });
          clearSelection();
          if (openedId) closeNote();
        },
      }),
    [commit, clearSelection, openedId],
  );

  return (
    <div className="flex flex-1 overflow-x-clip">
      <Sidebar current={view} />

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-10 flex h-14 shrink-0 items-center gap-1 border-b bg-background px-4 sm:px-6 md:h-16">
          {selection.active ? (
            <SelectionBar notes={selection.selected} onClear={selection.clear} onDeleteForever={askDeleteForever} />
          ) : (
            <>
              {isPrivate ? (
                // Shows where you are, and is the short way back.
                <button
                  data-slide
                  type="button"
                  onClick={lock.run}
                  aria-label={lock.label}
                  title={lock.label}
                  className="mr-2 flex h-8 shrink-0 items-center gap-1.5 rounded-full bg-brand/20 text-[13px] font-medium text-[#5146b5] outline-none hover:bg-brand/30 focus-visible:ring-3 focus-visible:ring-ring/50 max-md:w-8 max-md:justify-center md:mr-3 md:pr-3 md:pl-2.5 dark:text-[#b9b2ff]"
                >
                  <Lock className="size-4" /> <span className="max-md:sr-only">Private</span>
                </button>
              ) : (
                <LogoMark className="mr-2 md:hidden" />
              )}
              <SearchField value={query} onChange={setQuery} />
              <SyncButton />
              <AccountMenu
                onGo={(name) => {
                  setQuery("");
                  if (view.name !== name) goTo({ name });
                }}
              />
            </>
          )}
        </header>
        <SyncBanner />
        {!isPrivate && <TestNotesBanner />}

        <main onMouseDown={!searching && view.name === "tasks" ? undefined : selectionBox.onMouseDown} className="flex flex-1 flex-col px-4 pt-5 pb-32 sm:px-6">
          <h1 className="sr-only">{searching ? "Search" : (place?.name ?? PAGE_NAMES[view.name as keyof typeof PAGE_NAMES])}</h1>
          {searching && (
            <p role="status" className="sr-only">
              {notes.length === 1 ? "1 note found" : `${notes.length} notes found`}
              {foundTasks.length > 0 && (foundTasks.length === 1 ? ", 1 task" : `, ${foundTasks.length} tasks`)}
            </p>
          )}
          {!searching && place && <PlaceHeader place={place} places={places} />}
          {!searching && view.name === "trash" && notes.length > 0 && (
            <Button variant="outline" size="lg" onClick={() => askDeleteForever(notes.map((note) => note.id))} className="mb-4 self-end">
              Empty trash
            </Button>
          )}

          {foundTasks.length > 0 && (
            <div className={cn("mx-auto w-full max-w-4xl", notes.length > 0 && "mb-6")}>
              <TaskList tasks={foundTasks} />
            </div>
          )}

          {!searching && view.name === "tasks" ? (
            <TasksPage />
          ) : !searching && view.name === "folders" ? (
            <FoldersPage places={places} />
          ) : folder || (!searching && view.name === "categories") ? (
            <CategoriesPage folder={folder} places={places} />
          ) : notes.length === 0 && foundTasks.length > 0 ? null : notes.length === 0 ? (
            <EmptyMessage view={view} searching={searching} />
          ) : (
            sections.map((list, index) => (
              <div key={list[0].pinned && hasOwnOrder ? "pinned" : "others"} className={cn(index > 0 && "mt-6", (index > 0 || foundTasks.length > 0) && "border-t pt-6")}>
                <NoteGrid
                  notes={list}
                  canDrag={hasOwnOrder && !selection.active}
                  onMove={(id, to) => move(list, id, to)}
                  onHold={selection.toggle}
                >
                  {(note) => (
                    <NoteCard
                      note={note}
                      selected={selection.ids.has(note.id)}
                      selecting={selection.active}
                      onToggle={selection.toggle}
                      onDeleteForever={askDeleteForever}
                      onMoveToEnd={hasOwnOrder ? moveToEnd : undefined}
                    />
                  )}
                </NoteGrid>
              </div>
            ))
          )}
          {selectionBox.drawn}
        </main>
      </div>

      {!searching && view.name !== "trash" && view.name !== "archive" && (
        <Button
          onClick={add.run}
          aria-label={add.label}
          title={add.label}
          className="fixed right-8 bottom-8 z-20 size-14 rounded-2xl bg-brand text-white shadow-lg hover:bg-brand hover:brightness-110 max-md:hidden"
        >
          <Plus className="size-6" />
        </Button>
      )}
      <PhoneBar view={view} add={add} onGo={() => setQuery("")} />

      {opened && <NoteEditor key={opened.id} note={opened} onDeleteForever={() => askDeleteForever([opened.id])} />}
      {openedTask && <TaskEditor key={openedTask.id} task={openedTask} />}
      {places.dialogs}
      {confirming && <ConfirmDialog request={confirming} onClose={() => setConfirming(null)} />}
    </div>
  );
}

/** An address can point to a folder or category that was deleted: show the notes then. */
function existingView(data: VaultData, view: View): View {
  if (view.name === "category" && !data.categories.some((category) => category.id === view.id)) return { name: "all" };
  if (view.name === "folder" && !data.folders.some((folder) => folder.id === view.id)) return { name: "all" };
  return view;
}

const isMac = () => /Mac|iPhone|iPad/.test(navigator.userAgent);

function SearchField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const clear = () => {
    onChange("");
    input.current?.blur();
  };

  // Ctrl+K (or Cmd+K) from anywhere
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== "k" || !(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return;
      event.preventDefault();
      if (document.querySelector(':is([role="dialog"], [role="alertdialog"])[data-open]')) return;
      input.current?.focus();
      input.current?.select();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  return (
    <div data-slide className="min-w-0 flex-1 md:mr-1">
      <div className="group/search relative md:max-w-xl">
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
        <input
          ref={input}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={(event) => event.key === "Escape" && clear()}
          placeholder="Search"
          aria-label="Search notes and tasks"
          autoComplete="off"
          enterKeyHint="search"
          className="h-10 w-full rounded-lg border border-input bg-card pr-10 pl-9 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm"
        />
        {value ? (
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={clear}
            aria-label="Clear the search"
            className="absolute top-1/2 right-1.5 -translate-y-1/2 text-muted-foreground active:-translate-y-1/2!"
          >
            <X />
          </Button>
        ) : (
          <kbd className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 rounded border px-1.5 py-0.5 font-sans text-xs text-muted-foreground group-focus-within/search:hidden max-md:hidden">
            {isMac() ? "⌘ K" : "Ctrl K"}
          </kbd>
        )}
      </div>
    </div>
  );
}

function EmptyMessage({ view, searching }: { view: View; searching: boolean }) {
  const sync = useSyncState();
  if (sync.status === "first") return <Message>Getting your notes.</Message>;
  if (searching) return <Message>Nothing matches. Try fewer or different words.</Message>;
  if (view.name === "archive") return <Message>Archived notes appear here.</Message>;
  if (view.name === "trash") return <Message>The trash is empty.</Message>;
  return <Message>No notes yet. Use the plus button to write one.</Message>;
}
