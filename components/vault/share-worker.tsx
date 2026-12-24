"use client";

import { useEffect } from "react";

/** Starts public/share-worker.js, so links can be shared to the installed app. */
export function ShareWorker() {
  useEffect(() => {
    navigator.serviceWorker?.register("/share-worker.js").catch((error) => console.error("[share]", error));
  }, []);
  return null;
}
