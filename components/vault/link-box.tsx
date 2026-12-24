"use client";

import { useEffect, useRef, useState } from "react";
import { Link2, LoaderCircle, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ApiError, call, OfflineError } from "@/lib/vault/api";
import { cn } from "@/lib/utils";
import type { NoteLink } from "@/lib/vault/model";

/**
 * A link of a note: opens it in a new tab. The title is only fetched when asked,
 * because the server has to open the page for that.
 */
export function LinkBox({
  link: { url, site, path, title },
  onTitle,
  wide = false,
}: {
  link: NoteLink;
  /** Without it, nothing can be changed (in the trash) */
  onTitle?: (title: string | null) => void;
  /** In the open note, where there is more room than on a card */
  wide?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  /** The latest one: the note can change while the page is being read. Undefined once it's gone. */
  const save = useRef(onTitle);
  useEffect(() => {
    save.current = onTitle;
    return () => {
      save.current = undefined;
    };
  }, [onTitle]);

  const getTitle = async () => {
    setBusy(true);
    try {
      const info = await call("link-info", { url });
      save.current?.(info.title);
    } catch (error) {
      toast.error(error instanceof ApiError || error instanceof OfflineError ? error.message : "Couldn't read this page. Try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className={cn(
        "relative flex items-center overflow-hidden rounded-lg border border-foreground/10 bg-background/60",
        // Two cards next to each other on a phone are too narrow for the name and the button in one line.
        !wide && "max-sm:flex-col max-sm:items-stretch",
      )}
    >
      <a
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        draggable={false}
        aria-label={`Open ${title ?? site}`}
        className="flex min-w-0 flex-1 items-center rounded-lg outline-none hover:bg-foreground/5 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset"
      >
        <Link2 className="ml-2.5 size-4 shrink-0 text-muted-foreground" />
        <span className="min-w-0 px-2.5 py-2 text-sm">
          <span className={cn("block font-medium wrap-anywhere", title ? "line-clamp-2" : "truncate")}>{title ?? site}</span>
          {(title || path) && <span className="block truncate text-xs text-muted-foreground">{title ? site : path}</span>}
        </span>
      </a>
      {onTitle && !title && (
        <Button
          variant="ghost"
          size="sm"
          onClick={getTitle}
          disabled={busy}
          title="The server opens this link once to read its title"
          className={cn(
            "mr-1 shrink-0 px-1.5 text-xs text-muted-foreground",
            !wide && "max-sm:mr-0 max-sm:h-8 max-sm:rounded-none max-sm:border-t-foreground/10",
          )}
        >
          {busy ? <LoaderCircle className="animate-spin" aria-label="Reading the page" /> : "Get title"}
        </Button>
      )}
      {onTitle && title && wide && (
        <Button
          variant="ghost"
          size="icon-sm"
          onClick={() => onTitle(null)}
          aria-label="Remove the title"
          title="Remove the title"
          className="mr-1.5 shrink-0 text-muted-foreground"
        >
          <X />
        </Button>
      )}
    </div>
  );
}
