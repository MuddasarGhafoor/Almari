"use client";

import { useEffect } from "react";

/** Not the app's name: it can be renamed. */
const COPY = "vault-app";

/**
 * Keeps a copy of the app itself (page, code, styles, font) for opening it without internet. The
 * page is the same for everyone and holds no notes. Only the newest version is kept.
 */
async function keepCopy() {
  const response = await fetch("/app", { cache: "no-store" });
  if (!response.ok) return;
  const page = await response.clone().text();
  const files = performance
    .getEntriesByType("resource")
    .map((entry) => entry.name)
    .filter((name) => name.startsWith(`${window.location.origin}/_next/static/`));

  const old = await caches.match("/app", { cacheName: COPY });
  if (old && (await old.text()) !== page) await caches.delete(COPY);
  const copy = await caches.open(COPY);
  const kept = new Set((await copy.keys()).map((request) => request.url));
  await copy.addAll([...new Set(files)].filter((file) => !kept.has(file)));
  // Last: a page without its files would be of no use.
  await copy.put("/app", response);
}

/** Starts public/share-worker.js: sharing to the installed app, and opening it without internet. */
export function AppWorker() {
  useEffect(() => {
    navigator.serviceWorker?.register("/share-worker.js").catch((error) => console.error("[worker]", error));
    // In development the code changes all the time.
    if (process.env.NODE_ENV !== "production" || !navigator.onLine) return;
    // After the notes are on the screen.
    const timer = setTimeout(() => keepCopy().catch(() => {}), 3000);
    return () => clearTimeout(timer);
  }, []);
  return null;
}
