"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useVault } from "@/components/vault/vault-provider";
import { mergeVersions, type Note } from "@/lib/vault/model";
import type { Task } from "@/lib/vault/tasks";

const SAVE_DELAY = 400;

/**
 * A note or task while it is open: changes save by themselves, and changes from another device or
 * tab come in. Needs a `key` with the id.
 */
export function useDraft<T extends Note | Task>(item: T) {
  const { commit, watch } = useVault();
  const [draft, setDraft] = useState(item);
  /** The version still to be saved, if any */
  const unsaved = useRef<T | null>(null);
  /** The version we started from: last saved here, or last heard from another device */
  const known = useRef(item);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const save = useRef(commit);
  useEffect(() => {
    save.current = commit;
  }, [commit]);

  const flush = useCallback(() => {
    clearTimeout(timer.current);
    if (unsaved.current) {
      known.current = unsaved.current;
      save.current({ save: [unsaved.current] });
    }
    unsaved.current = null;
  }, []);

  useEffect(
    () =>
      watch(item.id, (theirs) => {
        if (theirs.type !== item.type) return;
        const ours = unsaved.current;
        const { item: merged, copy } = ours ? mergeVersions(known.current, ours, theirs) : { item: theirs };
        known.current = theirs as T;
        if (ours) unsaved.current = merged as T;
        if (copy) save.current({ save: [copy] });
        setDraft(merged as T);
      }),
    [item.id, item.type, watch],
  );

  // Saves what's left when it closes, also with Back or when the tab is put away.
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === "hidden") flush();
    };
    document.addEventListener("visibilitychange", onHide);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      flush();
    };
  }, [flush]);

  const change = useCallback(
    (next: T) => {
      setDraft(next);
      unsaved.current = next;
      clearTimeout(timer.current);
      timer.current = setTimeout(flush, SAVE_DELAY);
    },
    [flush],
  );
  /** For actions that save it themselves */
  const forget = useCallback(() => {
    clearTimeout(timer.current);
    unsaved.current = null;
  }, []);

  return { draft, change, flush, forget };
}
