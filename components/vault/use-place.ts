"use client";

import { useMemo } from "react";
import { useSearchParams } from "next/navigation";
import type { View } from "@/lib/vault/model";

/**
 * Where you are in the app, kept in the address so Back works. Changed with pushState instead of
 * a link, so the server isn't told which folder or note was opened.
 */

const PLAIN = ["all", "archive", "trash", "folders", "categories"] as const;

export const viewKey = (view: View) => ("id" in view ? `${view.name}:${view.id}` : view.name);

function viewParams(view: View): URLSearchParams {
  if ("id" in view) return new URLSearchParams({ [view.name]: view.id });
  return new URLSearchParams(view.name === "all" ? {} : { view: view.name });
}

// `null` lets Next.js notice the change (useSearchParams updates).
const push = (params: URLSearchParams) =>
  window.history.pushState(null, "", params.size > 0 ? `?${params}` : window.location.pathname);

/** The last step inside the app, so the back arrow can undo it instead of adding another one. */
let lastStep: { from: string; to: string } | null = null;

export function goTo(view: View) {
  const from = window.location.search;
  push(viewParams(view));
  lastStep = { from, to: window.location.search };
}

/** The back arrow: one level up. */
export function goUp(parent: View) {
  const params = viewParams(parent);
  const target = params.size > 0 ? `?${params}` : "";
  if (lastStep?.to === window.location.search && lastStep.from === target) {
    lastStep = null;
    window.history.back();
    return;
  }
  goTo(parent);
}

/** The page that lists all folders or categories */
export const listOf = (type: "folder" | "category"): View => ({ name: type === "folder" ? "folders" : "categories" });

let openedHere = false;

export function openNote(id: string) {
  const params = new URLSearchParams(window.location.search);
  params.set("note", id);
  push(params);
  openedHere = true;
}

/** Same as pressing Back, unless the page was opened with the note already showing. */
export function closeNote() {
  if (openedHere) {
    openedHere = false;
    window.history.back();
    return;
  }
  const params = new URLSearchParams(window.location.search);
  params.delete("note");
  push(params);
}

export function usePlace(): { view: View; noteId: string | null } {
  const params = useSearchParams();
  const category = params.get("category");
  const folder = params.get("folder");
  const name = PLAIN.find((plain) => plain === params.get("view")) ?? "all";
  const view = useMemo<View>(() => {
    if (category) return { name: "category", id: category };
    if (folder) return { name: "folder", id: folder };
    return { name };
  }, [category, folder, name]);
  return { view, noteId: params.get("note") };
}
