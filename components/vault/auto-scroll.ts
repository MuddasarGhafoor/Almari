const EDGE = 80;
const TOP_BAR = 64;

/** Scrolls the page while the pointer is held near its top or bottom. Returns how to stop. */
export function autoScroll(getY: () => number, onScroll: () => void): () => void {
  let frame = requestAnimationFrame(function step() {
    const fromTop = getY() - TOP_BAR;
    const fromBottom = window.innerHeight - getY();
    const speed = fromTop < EDGE ? -(EDGE - fromTop) / 6 : fromBottom < EDGE ? (EDGE - fromBottom) / 6 : 0;
    if (speed !== 0) {
      const before = window.scrollY;
      window.scrollBy({ top: Math.max(-20, Math.min(20, speed)), behavior: "instant" });
      if (window.scrollY !== before) onScroll();
    }
    frame = requestAnimationFrame(step);
  });
  return () => cancelAnimationFrame(frame);
}

/** After a drag the browser still sends a click to what is under the pointer: ignore that one. */
export function ignoreNextClick() {
  const stop = (event: MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
  };
  window.addEventListener("click", stop, { capture: true, once: true });
  setTimeout(() => window.removeEventListener("click", stop, { capture: true }), 50);
}
