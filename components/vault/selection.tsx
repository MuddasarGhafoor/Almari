"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Archive, ArchiveRestore, FolderInput, Palette, Pin, PinOff, Trash2, Undo2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { autoScroll, ignoreNextClick } from "@/components/vault/auto-scroll";
import { ColorPicker } from "@/components/vault/colors";
import { noteActions } from "@/components/vault/note-actions";
import { PlaceMenu } from "@/components/vault/place-menu";
import { useMoveSpace } from "@/components/vault/private-door";
import { useVault } from "@/components/vault/vault-provider";
import type { Note } from "@/lib/vault/model";

const NONE: ReadonlySet<string> = new Set();

/** The selected notes of the list on screen. Going to another `page` clears them. */
export function useSelection(notes: Note[], page: string) {
  const [state, setState] = useState({ page, ids: NONE });
  const ids = state.page === page ? state.ids : NONE;
  const selected = useMemo(() => notes.filter((note) => ids.has(note.id)), [notes, ids]);

  const set = useCallback((next: ReadonlySet<string>) => setState({ page, ids: next }), [page]);
  const clear = useCallback(() => set(NONE), [set]);
  const toggle = useCallback(
    (id: string, on?: boolean) =>
      setState((before) => {
        const after = new Set(before.page === page ? before.ids : NONE);
        if (on ?? !after.has(id)) after.add(id);
        else after.delete(id);
        return { page, ids: after };
      }),
    [page],
  );

  const active = selected.length > 0;
  useEffect(() => {
    if (!active) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !document.querySelector(':is([role="menu"], [role="dialog"], [role="alertdialog"])[data-open]')) clear();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [active, clear]);

  return { ids, selected, active, set, toggle, clear };
}

type Box = { left: number; top: number; width: number; height: number };

/**
 * Drawing a box with the mouse, from an empty spot, selects the notes it touches. With Ctrl or
 * Shift they are added to what is selected. A click on an empty spot selects nothing.
 */
export function useSelectionBox({ ids, set }: { ids: ReadonlySet<string>; set: (ids: ReadonlySet<string>) => void }) {
  const [box, setBox] = useState<Box | null>(null);
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => stop.current?.(), []);

  const onMouseDown = (event: React.MouseEvent) => {
    const target = event.target as Element;
    // Menus and dialogs are inside React's tree but not inside this element.
    if (event.button !== 0 || !event.currentTarget.contains(target)) return;
    if (target.closest("article, button, a, input, textarea, [data-note-id]")) return;
    // No text selection; the search field still loses the cursor.
    event.preventDefault();
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();

    const start = { x: event.pageX, y: event.pageY };
    const point = { x: event.clientX, y: event.clientY };
    const before = event.ctrlKey || event.metaKey || event.shiftKey ? ids : NONE;
    let drawing = false;
    let stopScrolling = () => {};

    const update = () => {
      const from = { x: start.x - window.scrollX, y: start.y - window.scrollY };
      const next = {
        left: Math.min(from.x, point.x),
        top: Math.min(from.y, point.y),
        width: Math.abs(from.x - point.x),
        height: Math.abs(from.y - point.y),
      };
      setBox(next);
      const touched = new Set(before);
      for (const card of document.querySelectorAll<HTMLElement>("[data-note-id]")) {
        const rect = card.getBoundingClientRect();
        const apart = rect.right < next.left || rect.left > next.left + next.width || rect.bottom < next.top || rect.top > next.top + next.height;
        if (!apart && card.dataset.noteId) touched.add(card.dataset.noteId);
      }
      set(touched);
    };
    const onMouseMove = (move: MouseEvent) => {
      point.x = move.clientX;
      point.y = move.clientY;
      if (!drawing) {
        if (Math.hypot(move.pageX - start.x, move.pageY - start.y) < 6) return;
        drawing = true;
        stopScrolling = autoScroll(() => point.y, update);
      }
      update();
    };
    const finish = () => {
      stopScrolling();
      stop.current = null;
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseup", onMouseUp);
    };
    const onMouseUp = () => {
      finish();
      setBox(null);
      if (drawing) ignoreNextClick();
      else if (ids.size > 0) set(before);
    };
    stop.current = finish;
    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);
  };

  const drawn = box && <div aria-hidden className="pointer-events-none fixed z-20 rounded-sm border border-ring bg-ring/15" style={box} />;
  return { onMouseDown, drawn };
}

/** Takes the place of the top bar while notes are selected. */
export function SelectionBar({
  notes,
  onClear,
  onDeleteForever,
}: {
  notes: Note[];
  onClear: () => void;
  onDeleteForever: (ids: string[]) => void;
}) {
  const { commit } = useVault();
  const actions = noteActions(notes, commit);
  const moveSpace = useMoveSpace();
  const then = (action: () => void) => () => {
    action();
    onClear();
  };
  const same = <T,>(values: T[]) => (values.every((value) => value === values[0]) ? values[0] : undefined);
  const inTrash = notes.every((note) => note.trashedAt !== null);
  const archived = notes.every((note) => note.archived);

  return (
    <div role="toolbar" aria-label="Selected notes" className="flex min-w-0 flex-1 items-center gap-1">
      <Button variant="ghost" size="icon-lg" onClick={onClear} aria-label="Select nothing" title="Select nothing">
        <X />
      </Button>
      <p role="status" className="mr-auto truncate pl-1 text-sm font-medium">
        {notes.length}
        <span className="max-sm:sr-only"> selected</span>
      </p>
      {inTrash ? (
        <>
          <Button variant="ghost" size="lg" onClick={then(actions.restore)}>
            <Undo2 /> Restore
          </Button>
          <Button variant="ghost" size="lg" onClick={() => onDeleteForever(notes.map((note) => note.id))} className="text-destructive hover:text-destructive">
            <Trash2 /> Delete<span className="max-sm:hidden"> forever</span>
          </Button>
        </>
      ) : (
        <>
          <Button variant="ghost" size="icon-lg" onClick={then(actions.togglePin)} aria-label={actions.allPinned ? "Unpin" : "Pin"} title={actions.allPinned ? "Unpin" : "Pin"}>
            {actions.allPinned ? <PinOff /> : <Pin />}
          </Button>
          <Popover>
            <PopoverTrigger render={<Button variant="ghost" size="icon-lg" aria-label="Color" title="Color" />}>
              <Palette />
            </PopoverTrigger>
            <PopoverContent align="end" className="w-72 p-3">
              <ColorPicker value={same(notes.map((note) => note.color)) ?? null} onChange={actions.setColor} />
            </PopoverContent>
          </Popover>
          <PlaceMenu
            align="end"
            current={same(notes.map((note) => note.categoryId))}
            onPick={(category) => then(() => actions.moveTo(category))()}
            trigger={<Button variant="ghost" size="icon-lg" aria-label="Move to a category" title="Move to a category" />}
          >
            <FolderInput />
          </PlaceMenu>
          <Button
            variant="ghost"
            size="icon-lg"
            onClick={then(archived ? actions.unarchive : actions.archive)}
            aria-label={archived ? "Take out of archive" : "Archive"}
            title={archived ? "Take out of archive" : "Archive"}
          >
            {archived ? <ArchiveRestore /> : <Archive />}
          </Button>
          <Button variant="ghost" size="icon-lg" onClick={then(() => moveSpace.run(notes))} aria-label={moveSpace.label} title={moveSpace.label}>
            <moveSpace.Icon />
          </Button>
          <Button variant="ghost" size="icon-lg" onClick={then(actions.trash)} aria-label="Move to trash" title="Move to trash">
            <Trash2 />
          </Button>
        </>
      )}
    </div>
  );
}
