"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { autoScroll, ignoreNextClick } from "@/components/vault/auto-scroll";
import { cn } from "@/lib/utils";
import { placeCards } from "@/lib/vault/layout";
import type { Note } from "@/lib/vault/model";

const HOLD_TIME = 400;
const SETTLE_TIME = 180;

type Sizes = { width: number; heights: ReadonlyMap<string, number> };
type Drag = { id: string; order: string[]; x: number; y: number; settling: boolean };

/**
 * The cards, packed without gaps. With a mouse, dragging a card moves it. On a touch screen,
 * holding a card selects it, and moving the finger after that drags it.
 */
export function NoteGrid({
  notes,
  canDrag,
  onMove,
  onHold,
  children,
}: {
  notes: Note[];
  canDrag: boolean;
  /** The note was dropped at this place in the list */
  onMove: (id: string, to: number) => void;
  /** Held on a touch screen (true), or that turned into a drag after all (false) */
  onHold: (id: string, held: boolean) => void;
  children: (note: Note) => React.ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [sizes, setSizes] = useState<Sizes>({ width: 0, heights: new Map() });
  const latestSizes = useRef(sizes);
  const [drag, setDrag] = useState<Drag | null>(null);
  const stop = useRef<(() => void) | null>(null);
  /** True while a finger holds a card, so the page must not scroll */
  const held = useRef(false);

  const ids = notes.map((note) => note.id);
  const idsKey = ids.join();

  // Measures the cards before they are painted, and again whenever one changes.
  useLayoutEffect(() => {
    const element = box.current;
    if (!element) return;
    const observer = new ResizeObserver(() => {
      const heights = new Map<string, number>();
      for (const card of element.children as HTMLCollectionOf<HTMLElement>) heights.set(card.dataset.noteId ?? "", card.offsetHeight);
      const before = latestSizes.current;
      const width = element.clientWidth;
      const same = before.width === width && before.heights.size === heights.size && [...heights].every(([id, height]) => before.heights.get(id) === height);
      if (same) return;
      latestSizes.current = { width, heights };
      flushSync(() => setSizes(latestSizes.current));
    });
    observer.observe(element);
    for (const card of element.children) observer.observe(card);
    return () => observer.disconnect();
  }, [idsKey]);

  useEffect(() => {
    const element = box.current;
    const keepStill = (event: TouchEvent) => {
      if (held.current) event.preventDefault();
    };
    // React adds touch listeners that can't prevent scrolling, so this one is added by hand.
    element?.addEventListener("touchmove", keepStill, { passive: false });
    return () => {
      element?.removeEventListener("touchmove", keepStill);
      stop.current?.();
    };
  }, []);

  const order = drag?.order ?? ids;
  const orderKey = order.join();
  const layout = useMemo(() => placeCards(orderKey ? orderKey.split(",") : [], sizes.heights, sizes.width), [orderKey, sizes]);

  const onPointerDown = (event: React.PointerEvent, id: string) => {
    const element = box.current;
    const target = event.target as Element;
    if (event.button !== 0 || !element || drag || target.closest("[data-no-drag]")) return;
    // Menus and dialogs of a card are inside React's tree but not inside the card.
    if (!event.currentTarget.contains(target)) return;
    stop.current?.();

    const touch = event.pointerType !== "mouse";
    const pointer = event.pointerId;
    const point = { x: event.clientX, y: event.clientY };
    const start = { x: event.pageX, y: event.pageY };
    const card = layout.spots.get(id) ?? { x: 0, y: 0 };
    let phase: "waiting" | "ready" | "dragging" = touch ? "waiting" : "ready";
    let selected = false;
    let current = ids;
    /** The card we last made room at; only the next one counts, or cards could swap back and forth */
    let lastOver: string | null = null;
    let stopScrolling = () => {};

    const update = () => {
      const page = { x: point.x + window.scrollX, y: point.y + window.scrollY };
      const origin = element.getBoundingClientRect();
      const inside = { x: point.x - origin.left, y: point.y - origin.top };
      const { heights, width } = latestSizes.current;
      const { spots, columnWidth, height } = placeCards(current, heights, width);
      const over =
        current.find((other) => {
          const spot = spots.get(other);
          return (
            other !== id && spot && inside.x >= spot.x && inside.x <= spot.x + columnWidth && inside.y >= spot.y && inside.y <= spot.y + (heights.get(other) ?? 0)
          );
        }) ?? null;
      const to = over ? current.indexOf(over) : inside.y > height ? current.length - 1 : null;
      if (to !== null && (over === null || over !== lastOver)) {
        current = current.filter((other) => other !== id).toSpliced(to, 0, id);
      }
      lastOver = over;
      setDrag({ id, order: current, x: card.x + page.x - start.x, y: card.y + page.y - start.y, settling: false });
    };

    const finish = () => {
      clearTimeout(timer);
      stopScrolling();
      held.current = false;
      stop.current = null;
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onCancel);
      window.removeEventListener("keydown", onKeyDown, { capture: true });
    };
    const onPointerMove = (move: PointerEvent) => {
      if (move.pointerId !== pointer) return;
      point.x = move.clientX;
      point.y = move.clientY;
      if (phase !== "dragging") {
        const distance = Math.hypot(move.pageX - start.x, move.pageY - start.y);
        if (distance < (touch ? 10 : 6)) return;
        // Moving before the hold time is scrolling.
        if (phase === "waiting") return finish();
        if (!canDrag) return;
        phase = "dragging";
        if (selected) onHold(id, false);
        stopScrolling = autoScroll(() => point.y, update);
      }
      update();
    };
    const onPointerUp = (up: PointerEvent) => {
      if (up.pointerId !== pointer) return;
      finish();
      if (phase === "waiting") return;
      if (phase === "ready") {
        if (selected) ignoreNextClick();
        return;
      }
      ignoreNextClick();
      const { heights, width } = latestSizes.current;
      const spot = placeCards(current, heights, width).spots.get(id) ?? card;
      setDrag({ id, order: current, ...spot, settling: true });
      // The list itself changes after the card has slid into its place.
      setTimeout(() => {
        if (current.indexOf(id) !== ids.indexOf(id)) onMove(id, current.indexOf(id));
        setDrag(null);
      }, SETTLE_TIME);
    };
    const onCancel = () => {
      finish();
      setDrag(null);
    };
    const onKeyDown = (key: KeyboardEvent) => {
      if (key.key !== "Escape" || phase !== "dragging") return;
      key.stopPropagation();
      ignoreNextClick();
      onCancel();
    };

    const timer = touch
      ? setTimeout(() => {
          phase = "ready";
          held.current = true;
          selected = true;
          navigator.vibrate?.(10);
          onHold(id, true);
        }, HOLD_TIME)
      : undefined;
    stop.current = finish;
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onCancel);
    window.addEventListener("keydown", onKeyDown, { capture: true });
  };

  return (
    <div ref={box} className={cn("relative", drag && "cursor-grabbing select-none [&_*]:cursor-grabbing!")} style={{ height: layout.height }}>
      {notes.map((note) => {
        const dragged = drag?.id === note.id;
        const spot = dragged ? drag : (layout.spots.get(note.id) ?? { x: 0, y: 0 });
        return (
          <div
            key={note.id}
            data-note-id={note.id}
            onPointerDown={(event) => onPointerDown(event, note.id)}
            // A long press would open the phone's own menu.
            onContextMenu={(event) => (event.nativeEvent as PointerEvent).pointerType !== "mouse" && event.preventDefault()}
            className={cn(
              "absolute top-0 left-0 [-webkit-touch-callout:none]",
              // Cards slide only while something is dragged, not when the page opens or resizes.
              drag && (!dragged || drag.settling) && "transition-transform duration-200 motion-reduce:transition-none",
              dragged && "z-[5] rounded-xl shadow-lg",
              !sizes.heights.has(note.id) && "invisible",
            )}
            style={{ width: layout.columnWidth || "100%", transform: `translate(${spot.x}px, ${spot.y}px)` }}
          >
            {children(note)}
          </div>
        );
      })}
    </div>
  );
}
