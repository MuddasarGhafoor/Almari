import { useEffect, useRef } from "react";

const MINUTE = 60 * 1000;
/** In the background: another app or tab, or the screen is off */
const HIDDEN_FOR = MINUTE;
/** Open on the screen, but nobody touches it */
const UNUSED_FOR = 5 * MINUTE;

const USES = ["pointerdown", "pointermove", "keydown", "wheel", "touchstart"] as const;

/**
 * Locks by itself while `active`. Meanwhile the page is covered whenever it is in the background,
 * so it isn't shown in the list of open apps, nor for a moment when someone comes back too late.
 * Works with the time of day, because phones and sleeping laptops stop timers.
 */
export function useAutoLock(active: boolean, lock: () => void) {
  const latest = useRef(lock);
  useEffect(() => {
    latest.current = lock;
  });

  useEffect(() => {
    if (!active) return;
    let hiddenAt: number | null = null;
    let usedAt = Date.now();
    const cover = (on: boolean) => document.documentElement.toggleAttribute("data-covered", on);

    const isTooLate = () => {
      const now = Date.now();
      return (hiddenAt !== null && now - hiddenAt >= HIDDEN_FOR) || now - usedAt >= UNUSED_FOR;
    };
    const check = () => {
      const late = isTooLate();
      if (late) latest.current();
      return late;
    };
    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        hiddenAt ??= Date.now();
        cover(true);
      } else if (!check()) {
        hiddenAt = null;
        cover(false);
      }
    };
    const onUse = () => {
      if (!check()) usedAt = Date.now();
    };
    // The browser can keep a page in memory after leaving it, and show it again with Back.
    const onPageHide = () => latest.current();

    onVisibility();
    const timer = setInterval(check, 5000);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", onPageHide);
    for (const use of USES) window.addEventListener(use, onUse, { capture: true, passive: true });
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", onPageHide);
      for (const use of USES) window.removeEventListener(use, onUse, { capture: true });
      cover(false);
    };
  }, [active]);
}
