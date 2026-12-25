"use client";

import { useState } from "react";
import { Check, Pipette, type LucideIcon } from "lucide-react";
import { HexColorInput, HexColorPicker } from "react-colorful";
import { cn } from "@/lib/utils";
import { NOTE_COLORS, type NoteColor, type PlaceColor } from "@/lib/vault/model";

export const colorName = (color: NoteColor) => (color === "none" ? "No color" : color[0].toUpperCase() + color.slice(1));

const isOwn = (color: PlaceColor | null | undefined): color is `#${string}` => color?.startsWith("#") ?? false;

/** Sets --dot, the strong color of a folder or category. globals.css has the ready-made ones. */
const dotProps = (color: PlaceColor) =>
  isOwn(color) ? { "data-dot-color": "own", style: { "--picked": color } as React.CSSProperties } : { "data-dot-color": color, style: undefined };

/** The icon of each page has its own color, the same everywhere. */
export const PAGE_COLORS = { all: "orange", tasks: "teal", folders: "blue", categories: "purple", archive: "green", trash: "red" } as const;

/** An icon in the color of its page, folder or category, gray if it has none. */
export function PaintedIcon({ icon: Icon, color, className }: { icon: LucideIcon; color: PlaceColor | undefined; className?: string }) {
  if (!color || color === "none") return <Icon className={cn("shrink-0 text-muted-foreground", className)} />;
  const { style, ...dot } = dotProps(color);
  return (
    <Icon
      {...dot}
      // Inline, so a highlighted menu item doesn't change it.
      style={{ ...style, color: "var(--dot)", fill: "color-mix(in oklab, var(--dot) 25%, transparent)" }}
      className={cn("shrink-0", className)}
    />
  );
}

const circle = "flex aspect-square w-full items-center justify-center rounded-full border border-foreground/20";
const ring = "outline-2 outline-offset-2 outline-ring";

/** One ready-made color: soft for notes, strong for folders and categories. */
export function Swatch({ color, look, selected }: { color: NoteColor; look: "note" | "dot"; selected: boolean }) {
  return (
    <span
      data-note-color={look === "note" ? color : undefined}
      data-dot-color={look === "dot" ? color : undefined}
      className={cn(circle, look === "note" ? "bg-note" : color !== "none" && "border-transparent bg-dot text-white", selected && ring)}
    >
      {selected && <Check className="size-3.5" />}
    </span>
  );
}

export function ColorPicker({
  look = "note",
  value,
  onChange,
  children,
}: {
  look?: "note" | "dot";
  value: PlaceColor | null;
  onChange: (color: NoteColor) => void;
  children?: React.ReactNode;
}) {
  return (
    // Always one row: the circles get smaller when there is less room.
    <div className={cn("grid gap-1.5", children ? "grid-cols-10" : "grid-cols-9")}>
      {NOTE_COLORS.map((color) => (
        <button
          key={color}
          type="button"
          aria-label={colorName(color)}
          title={colorName(color)}
          aria-pressed={value === color}
          onClick={() => onChange(color)}
          className="rounded-full outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          <Swatch color={color} look={look} selected={value === color} />
        </button>
      ))}
      {children}
    </div>
  );
}

/** For folders and categories: the ready-made colors, or any other one. */
export function PlaceColorPicker({
  value,
  onChange,
  startOpen = false,
}: {
  value: PlaceColor;
  onChange: (color: PlaceColor) => void;
  startOpen?: boolean;
}) {
  const own = isOwn(value);
  const [open, setOpen] = useState(startOpen || own);
  const picked = own ? value : "#3b82f6";

  return (
    <div className="grid gap-4">
      <ColorPicker look="dot" value={value} onChange={onChange}>
        <button
          type="button"
          aria-label="Any color"
          title="Any color"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className="rounded-full outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          <span {...(own ? dotProps(value) : {})} className={cn(circle, own && "border-transparent bg-dot text-white", own && ring)}>
            <Pipette className="size-3.5" />
          </span>
        </button>
      </ColorPicker>
      {open && (
        <div className="own-color grid gap-3">
          <HexColorPicker color={picked} onChange={(hex) => onChange(hex as PlaceColor)} />
          <label className="flex items-center gap-3 text-sm">
            Color code
            <HexColorInput
              prefixed
              color={picked}
              onChange={(hex) => onChange(hex as PlaceColor)}
              className="h-9 w-28 rounded-lg border border-input bg-transparent px-2.5 text-base uppercase outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm"
            />
          </label>
        </div>
      )}
    </div>
  );
}
