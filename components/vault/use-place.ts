"use client";

import { useMemo } from "react";
import { useSearchParams } from "next/navigation";
import type { View } from "@/lib/vault/model";

/**
 * Where you are in the app, kept in the address so Back works. Changed with pushState instead of
 * a link, so the server isn't told which folder or note was opened.
 */

const PLAIN = ["all", "tasks", "folders", "categories", "archive", "trash"] as const;

export const viewKey = (view: View) => ("id" in view ? `${view.name}:${view.id}` : view.name);

function viewParams(view: View): URLSearchParams {
  if ("id" in view) return new URLSearchParams({ [view.name]: view.id });
  return new URLSearchParams(view.name === "all" ? {} : { view: view.name });
}

/**
 * In the address while the private notes are open, so Back can leave them. It opens nothing by
 * itself: after a reload the private notes are locked and it is ignored.
 */
const PRIVATE = "private";
const inPrivate = () => new URLSearchParams(window.location.search).has(PRIVATE);

/** "" for the first page */
function address(params: URLSearchParams): string {
  if (inPrivate()) params.set(PRIVATE, "");
  return params.size > 0 ? `?${params}` : "";
}

// `null` lets Next.js notice the change (useSearchParams updates).
const push = (params: URLSearchParams) => window.history.pushState(null, "", address(params) || window.location.pathname);

/** The private notes start on their first page. */
export function enterPrivate() {
  window.history.pushState(null, "", `?${PRIVATE}=`);
  window.scrollTo(0, 0);
}

/** Back to the normal notes, on their first page. After the Back button, the address is right already. */
export function leavePrivate() {
  if (inPrivate()) window.history.replaceState(null, "", window.location.pathname);
  window.scrollTo(0, 0);
}

/** Back can leave the private notes, which locks them. Nothing but the PIN or password opens them again. */
export function watchPrivateAddress(isOpen: boolean, onLeave: () => void) {
  const check = () => {
    if (isOpen && !inPrivate()) onLeave();
    if (!isOpen && inPrivate()) leavePrivate();
  };
  if (!isOpen) check();
  window.addEventListener("popstate", check);
  return () => window.removeEventListener("popstate", check);
}

/** The last step inside the app, so the back arrow can undo it instead of adding another one. */
let lastStep: { from: string; to: string } | null = null;

export function goTo(view: View) {
  const from = window.location.search;
  push(viewParams(view));
  lastStep = { from, to: window.location.search };
}

/** The back arrow: one level up. */
export function goUp(parent: View) {
  const target = address(viewParams(parent));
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

function openItem(kind: "note" | "task", id: string) {
  const params = new URLSearchParams(window.location.search);
  params.set(kind, id);
  push(params);
  openedHere = true;
}

/** Same as pressing Back, unless the page was opened with the note or task already showing. */
function closeItem(kind: "note" | "task") {
  if (openedHere) {
    openedHere = false;
    window.history.back();
    return;
  }
  const params = new URLSearchParams(window.location.search);
  params.delete(kind);
  push(params);
}

export const openNote = (id: string) => openItem("note", id);
export const closeNote = () => closeItem("note");
export const openTask = (id: string) => openItem("task", id);
export const closeTask = () => closeItem("task");

export function usePlace(): { view: View; noteId: string | null; taskId: string | null } {
  const params = useSearchParams();
  const category = params.get("category");
  const folder = params.get("folder");
  const name = PLAIN.find((plain) => plain === params.get("view")) ?? "all";
  const view = useMemo<View>(() => {
    if (category) return { name: "category", id: category };
    if (folder) return { name: "folder", id: folder };
    return { name };
  }, [category, folder, name]);
  return { view, noteId: params.get("note"), taskId: params.get("task") };
}
