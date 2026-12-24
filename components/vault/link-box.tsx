"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import { Link2, LoaderCircle, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ApiError, call, OfflineError } from "@/lib/vault/api";
import { cn } from "@/lib/utils";
import type { noteLink } from "@/lib/vault/model";
import type { LinkPreview } from "@/lib/vault/links";

/**
 * The link of a note: opens it in a new tab. The title and picture are only fetched when asked,
 * because the server has to open the page for that.
 */
export function LinkBox({
  link: { url, site, path, preview },
  onPreview,
  wide = false,
  className,
}: {
  link: NonNullable<ReturnType<typeof noteLink>>;
  /** Without it, nothing can be changed (in the trash) */
  onPreview?: (preview: LinkPreview | null) => void;
  /** Picture next to the title (open note) instead of above it (card) */
  wide?: boolean;
  className?: string;
}) {
  const [busy, setBusy] = useState(false);
  /** The latest one: the note can change while the page is being read. Undefined once it's gone. */
  const save = useRef(onPreview);
  useEffect(() => {
    save.current = onPreview;
    return () => {
      save.current = undefined;
    };
  }, [onPreview]);

  const getTitle = async () => {
    setBusy(true);
    try {
      const info = await call("link-info", { url });
      save.current?.({ url, ...info });
    } catch (error) {
      toast.error(error instanceof ApiError || error instanceof OfflineError ? error.message : "Couldn't read this page. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const picture = preview?.image && (
    <Image
      src={preview.image}
      alt=""
      width={400}
      height={225}
      unoptimized
      draggable={false}
      className={cn("aspect-video object-cover", wide ? "w-32 shrink-0 sm:w-40" : "w-full")}
    />
  );
  return (
    <div className={cn(
        "relative flex items-center overflow-hidden rounded-lg border border-foreground/10 bg-background/60",
        // Two cards next to each other on a phone are too narrow for the name and the button in one line.
        !wide && "max-sm:flex-col max-sm:items-stretch",
        className,
      )}>
      <a
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        draggable={false}
        aria-label={`Open ${preview?.title ?? site}`}
        className={cn(
          "flex min-w-0 flex-1 rounded-lg outline-none hover:bg-foreground/5 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset",
          picture && !wide ? "flex-col" : "items-center",
        )}
      >
        {picture || <Link2 className="ml-2.5 size-4 shrink-0 text-muted-foreground" />}
        <span className="min-w-0 px-2.5 py-2 text-sm">
          <span className={cn("block font-medium wrap-anywhere", preview ? "line-clamp-2" : "truncate")}>{preview?.title ?? site}</span>
          {(preview || path) && <span className="block truncate text-xs text-muted-foreground">{preview ? site : path}</span>}
        </span>
      </a>
      {onPreview && !preview && (
        <Button
          variant="ghost"
          size="sm"
          onClick={getTitle}
          disabled={busy}
          title="The server opens this link once to read its title and picture"
          className={cn(
            "mr-1 shrink-0 px-1.5 text-xs text-muted-foreground",
            !wide && "max-sm:mr-0 max-sm:h-8 max-sm:rounded-none max-sm:border-t-foreground/10",
          )}
        >
          {busy ? <LoaderCircle className="animate-spin" aria-label="Reading the page" /> : "Get title"}
        </Button>
      )}
      {onPreview && preview && wide && (
        <Button
          variant="ghost"
          size="icon-sm"
          onClick={() => onPreview(null)}
          aria-label="Remove the title and picture"
          title="Remove the title and picture"
          className="mr-1.5 shrink-0 text-muted-foreground"
        >
          <X />
        </Button>
      )}
    </div>
  );
}
