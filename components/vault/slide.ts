import { flushSync } from "react-dom";

const ID = "slide";
/** The sidebar's own classes use the same time and curve. */
const TIMING = { duration: 280, easing: "cubic-bezier(0.2, 0, 0, 1)" };

/**
 * Makes a change that moves things on the page (opening or closing the sidebar) and lets the notes
 * and everything marked `data-slide` glide to their new places. The page is laid out only once,
 * for its final size; doing that again for every frame would make it stutter.
 */
export function slideAlong(change: () => void) {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return change();
  const elements = [...document.querySelectorAll<HTMLElement>("[data-note-id], [data-slide]")];
  // Where things are right now, even in the middle of an earlier slide
  const before = elements.map((element) => element.getBoundingClientRect());
  const inView = (rect: DOMRect) => rect.bottom > 0 && rect.top < window.innerHeight;
  flushSync(change);

  const play = () => {
    for (const element of elements) for (const slide of element.getAnimations()) if (slide.id === ID) slide.cancel();
    const after = elements.map((element) => element.getBoundingClientRect());
    elements.forEach((element, index) => {
      const x = before[index].left - after[index].left;
      const y = before[index].top - after[index].top;
      if ((!x && !y) || !(inView(before[index]) || inView(after[index]))) return;
      element.animate([{ transform: `translate(${x}px, ${y}px)` }, { transform: "translate(0, 0)" }], { ...TIMING, id: ID, composite: "add" });
    });
  };

  // The grid of notes places its cards when it hears about its new size, and again when the cards
  // have theirs. This hears about it right after the grid, still before anything is painted.
  const observer = new ResizeObserver(play);
  for (const element of elements) observer.observe(element);
  requestAnimationFrame(() => requestAnimationFrame(() => observer.disconnect()));
}
