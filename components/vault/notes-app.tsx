"use client";

import { useState } from "react";
import { FolderClosed, Inbox, Layers, Lock, NotebookText, Plus, Search, X, type LucideIcon } from "lucide-react";
import { Logo } from "@/components/logo";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import { AccountMenu, SyncBanner, SyncText } from "@/components/vault/account-menu";
import { ConfirmDialog, type ConfirmRequest } from "@/components/vault/dialogs";
import { NoteCard } from "@/components/vault/note-card";
import { NoteEditor } from "@/components/vault/note-editor";
import { PlaceList } from "@/components/vault/place-list";
import { TestNotesBanner } from "@/components/vault/test-notes";
import { closeNote, goTo, openNote, usePlace, viewKey } from "@/components/vault/use-place";
import { useSyncState, useVault, useVaultActions } from "@/components/vault/vault-provider";
import { cn } from "@/lib/utils";
import {
  categoriesIn,
  categoryOf,
  newNote,
  notesIn,
  searchNotes,
  TRASH_DAYS,
  type Note,
  type VaultData,
  type View,
} from "@/lib/vault/model";

export function NotesApp() {
  const { data, commit } = useVault();
  const { lockNow } = useVaultActions();
  const place = usePlace();
  const [query, setQuery] = useState("");
  /** A new note, until its first words are saved */
  const [fresh, setFresh] = useState<Note | null>(null);
  const [confirming, setConfirming] = useState<ConfirmRequest | null>(null);

  const view = existingView(data, place.view);
  const searching = query.trim() !== "";
  const notes = searching ? searchNotes(data, query) : notesIn(data, view);
  const opened = place.noteId
    ? (data.notes.find((note) => note.id === place.noteId) ?? (fresh?.id === place.noteId ? fresh : null))
    : null;

  const addNote = () => {
    const note = newNote(view.name === "category" ? view.id : null);
    setFresh(note);
    openNote(note.id);
  };

  const askDeleteForever = (ids: string[]) =>
    setConfirming({
      title: ids.length === 1 ? "Delete this note forever?" : `Delete ${ids.length} notes forever?`,
      text: "This can't be undone.",
      action: "Delete forever",
      onConfirm: () => {
        commit({ remove: ids });
        if (opened) closeNote();
      },
    });

  const placeName = (note: Note) => {
    const category = categoryOf(data, note);
    if (!category) return "Inbox";
    const folder = data.folders.find((item) => item.id === category.folderId);
    return folder ? `${folder.name} / ${category.name}` : category.name;
  };
  const showPlace = searching || view.name !== "category";

  return (
    <div className="flex flex-1">
      <aside className="sticky top-0 hidden h-dvh w-64 shrink-0 flex-col border-r bg-sidebar md:flex">
        <div className="flex h-16 shrink-0 items-center px-4">
          <Logo />
        </div>
        <div className="flex-1 overflow-y-auto px-2 py-2">
          <PlaceList current={view} />
        </div>
        <SyncText className="border-t px-4 py-3 text-xs text-muted-foreground" />
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-10 flex h-16 shrink-0 items-center gap-1 border-b bg-background px-4 sm:px-6">
          <div className="relative mr-1 min-w-0 flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => event.key === "Escape" && setQuery("")}
              placeholder="Search all notes"
              aria-label="Search all notes"
              autoComplete="off"
              className="h-10 w-full max-w-xl rounded-lg border border-input bg-card pr-10 pl-9 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm"
            />
          </div>
          {searching && (
            <Button variant="ghost" size="lg" onClick={() => setQuery("")}>
              <X /> Clear
            </Button>
          )}
          <ThemeToggle />
          <Button variant="ghost" size="icon-lg" onClick={lockNow} aria-label="Lock" title="Lock">
            <Lock />
          </Button>
          <AccountMenu />
        </header>
        <SyncBanner />
        <TestNotesBanner />

        <main className="flex-1 px-4 py-6 pb-28 sm:px-6 md:pb-10">
          {view.name === "browse" && !searching ? (
            <div className="md:hidden">
              <PlaceList current={view} />
            </div>
          ) : (
            <>
              <div className="mb-5 flex min-h-10 items-center justify-between gap-4">
                <Heading data={data} view={view} searching={searching} count={notes.length} />
                {!searching && view.name === "trash" && notes.length > 0 && (
                  <Button variant="outline" size="lg" onClick={() => askDeleteForever(notes.map((note) => note.id))}>
                    Empty trash
                  </Button>
                )}
                {!searching && view.name !== "trash" && view.name !== "archive" && view.name !== "folder" && (
                  <Button size="lg" onClick={addNote} className="h-10 px-4 max-md:hidden">
                    <Plus /> New note
                  </Button>
                )}
              </div>

              {!searching && view.name === "folder" && <FolderCategories data={data} folderId={view.id} />}

              {notes.length > 0 ? (
                <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,15rem),1fr))] gap-3 max-sm:grid-cols-2 max-[22rem]:grid-cols-1 sm:gap-4">
                  {notes.map((note) => (
                    <NoteCard
                      key={note.id}
                      note={note}
                      place={showPlace ? placeName(note) + (searching && note.archived ? ", archived" : "") : undefined}
                      onDeleteForever={() => askDeleteForever([note.id])}
                    />
                  ))}
                </div>
              ) : (
                <EmptyMessage view={view} searching={searching} />
              )}
            </>
          )}
        </main>
      </div>

      <PhoneBar view={view} onNew={addNote} onGo={() => setQuery("")} />

      {opened && (
        <NoteEditor key={opened.id} note={opened} onDeleteForever={() => askDeleteForever([opened.id])} />
      )}
      {confirming && <ConfirmDialog request={confirming} onClose={() => setConfirming(null)} />}
    </div>
  );
}

/** An address can point to a folder or category that was deleted: show all notes then. */
function existingView(data: VaultData, view: View): View {
  if (view.name === "category" && !data.categories.some((category) => category.id === view.id)) return { name: "all" };
  if (view.name === "folder" && !data.folders.some((folder) => folder.id === view.id)) return { name: "all" };
  return view;
}

function Heading({ data, view, searching, count }: { data: VaultData; view: View; searching: boolean; count: number }) {
  if (searching) return <Title text={count === 1 ? "1 note found" : `${count} notes found`} />;
  switch (view.name) {
    case "category": {
      const category = data.categories.find((item) => item.id === view.id);
      const folder = data.folders.find((item) => item.id === category?.folderId);
      return <Title text={category?.name ?? ""} parent={folder && { label: folder.name, view: { name: "folder", id: folder.id } }} />;
    }
    case "folder":
      return <Title text={data.folders.find((folder) => folder.id === view.id)?.name ?? ""} />;
    case "inbox":
      return <Title text="Inbox" hint="Notes without a category" />;
    case "archive":
      return <Title text="Archive" hint="Out of the way, but still found by search" />;
    case "trash":
      return <Title text="Trash" hint={`Notes are deleted after ${TRASH_DAYS} days`} />;
    default:
      return <Title text="All notes" />;
  }
}

function Title({ text, hint, parent }: { text: string; hint?: string; parent?: { label: string; view: View } }) {
  return (
    <div className="min-w-0">
      {parent && (
        <button type="button" onClick={() => goTo(parent.view)} className="text-sm text-muted-foreground hover:text-foreground">
          {parent.label}
        </button>
      )}
      <h1 className="truncate text-2xl font-semibold tracking-tight">{text}</h1>
      {hint && <p className="text-sm text-muted-foreground">{hint}</p>}
    </div>
  );
}

/** The categories inside a folder, above its notes. */
function FolderCategories({ data, folderId }: { data: VaultData; folderId: string }) {
  const categories = categoriesIn(data, folderId);
  if (categories.length === 0) return null;
  return (
    <div className="mb-8 grid grid-cols-2 gap-2 sm:grid-cols-[repeat(auto-fill,minmax(11rem,1fr))] sm:gap-3">
      {categories.map((category) => {
        const count = notesIn(data, { name: "category", id: category.id }).length;
        return (
          <button
            key={category.id}
            type="button"
            onClick={() => goTo({ name: "category", id: category.id })}
            className="flex min-w-0 items-center gap-3 rounded-xl border bg-card p-3 text-left outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            <Layers className="size-4 shrink-0 text-muted-foreground" />
            <span className="min-w-0">
              <span className="block truncate text-sm font-medium">{category.name}</span>
              <span className="block text-xs text-muted-foreground">{count === 1 ? "1 note" : `${count} notes`}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}

function EmptyMessage({ view, searching }: { view: View; searching: boolean }) {
  const sync = useSyncState();
  const text = sync.status === "first" ? "Getting your notes." : searching
    ? "Nothing matches. Try fewer or different words."
    : {
        all: "Your first note starts with New note.",
        inbox: "Everything has its place.",
        archive: "Archived notes appear here.",
        trash: "The trash is empty.",
        browse: "",
        category: "No notes here yet.",
        folder: "Add a category to this folder from its menu, then put notes in it.",
      }[view.name];
  return <p className="rounded-xl border border-dashed px-4 py-14 text-center text-sm text-pretty text-muted-foreground">{text}</p>;
}

/** Phones: the main places and a button for a new note, within reach of the thumb. */
function PhoneBar({ view, onNew, onGo }: { view: View; onNew: () => void; onGo: () => void }) {
  const tabs: { label: string; icon: LucideIcon; view: View; isCurrent: boolean }[] = [
    { label: "Notes", icon: NotebookText, view: { name: "all" }, isCurrent: view.name === "all" },
    { label: "Inbox", icon: Inbox, view: { name: "inbox" }, isCurrent: view.name === "inbox" },
    { label: "Folders", icon: FolderClosed, view: { name: "browse" }, isCurrent: view.name !== "all" && view.name !== "inbox" },
  ];
  return (
    <nav
      aria-label="Main"
      className="fixed inset-x-0 bottom-0 z-20 grid grid-cols-4 items-center border-t bg-background pb-[env(safe-area-inset-bottom)] md:hidden"
    >
      {tabs.map((tab) => (
        <button
          key={tab.label}
          type="button"
          aria-current={tab.isCurrent ? "page" : undefined}
          onClick={() => {
            onGo();
            if (viewKey(tab.view) !== viewKey(view)) goTo(tab.view);
          }}
          className={cn("flex h-16 flex-col items-center justify-center gap-1 text-xs text-muted-foreground", tab.isCurrent && "font-medium text-foreground")}
        >
          <tab.icon className="size-5" />
          {tab.label}
        </button>
      ))}
      <Button onClick={onNew} aria-label="New note" className="size-12 justify-self-center rounded-xl">
        <Plus className="size-5" />
      </Button>
    </nav>
  );
}
