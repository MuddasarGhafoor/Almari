"use client";

import { useEffect, useRef } from "react";
import { usePathname, useSearchParams } from "next/navigation";

/**
 * A page opened from a link starts at the very top. Back and Forward still return to the old
 * place, and links to a #section still go to it. Lives in the root layout, inside <Suspense>.
 * Folders and categories are in the address (?category=...), so they count as pages too. An open
 * note (?note=...) doesn't: closing it must leave the list where it was.
 */
function pageOf(pathname: string, search: URLSearchParams) {
  const params = new URLSearchParams(search);
  params.delete("note");
  return `${pathname}?${params}`;
}

const pageOfUrl = (url: string | Location) => {
  const { pathname, searchParams } = new URL(String(url));
  return pageOf(pathname, searchParams);
};

export function NewPageAtTop() {
  const page = pageOf(usePathname(), useSearchParams());
  const lastPage = useRef(page);
  const historyPage = useRef<string | null>(null);

  // Notes that the visitor pressed Back or Forward. The page can already have changed when
  // "popstate" arrives, so the earlier "navigate" event is used where the browser has it.
  useEffect(() => {
    const onNavigate = (event: Event) => {
      const { navigationType, destination } = event as Event & {
        navigationType: string;
        destination: { url: string };
      };
      if (navigationType === "traverse") historyPage.current = pageOfUrl(destination.url);
      // Not on "replace": Next.js does that right after a Back, before the page is shown.
      if (navigationType === "push") historyPage.current = null;
    };
    const onPopState = () => {
      const current = pageOfUrl(window.location);
      if (current !== lastPage.current) historyPage.current = current;
    };

    const navigation = (window as Window & { navigation?: EventTarget }).navigation;
    navigation?.addEventListener("navigate", onNavigate);
    window.addEventListener("popstate", onPopState, { capture: true });
    return () => {
      navigation?.removeEventListener("navigate", onNavigate);
      window.removeEventListener("popstate", onPopState, { capture: true });
    };
  }, []);

  useEffect(() => {
    if (page === lastPage.current) return;
    lastPage.current = page;

    const fromHistory = historyPage.current === page;
    historyPage.current = null;
    if (fromHistory || window.location.hash) return;

    window.scrollTo({ top: 0, behavior: "instant" });
  }, [page]);

  return null;
}
