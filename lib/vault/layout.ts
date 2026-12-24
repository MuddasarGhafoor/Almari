/**
 * Places cards of different heights without gaps, like Google Keep: each next card goes to the
 * column that is shortest so far, so the order still reads from left to right.
 */

export type Spot = { x: number; y: number };
export type Layout = { spots: Map<string, Spot>; columnWidth: number; height: number };

const MIN_COLUMN = 240;

export function columnsFor(width: number): { count: number; gap: number } {
  // Phones: two next to each other, one on very narrow screens.
  if (width < 600) return { count: width < 300 ? 1 : 2, gap: 12 };
  return { count: Math.floor((width + 16) / (MIN_COLUMN + 16)), gap: 16 };
}

export function placeCards(ids: string[], heights: ReadonlyMap<string, number>, width: number): Layout {
  const { count, gap } = columnsFor(width);
  const columnWidth = Math.max(0, (width - gap * (count - 1)) / count);
  const bottoms = Array.from({ length: count }, () => 0);
  const spots = new Map<string, Spot>();
  for (const id of ids) {
    const column = bottoms.indexOf(Math.min(...bottoms));
    spots.set(id, { x: column * (columnWidth + gap), y: bottoms[column] });
    bottoms[column] += (heights.get(id) ?? 0) + gap;
  }
  return { spots, columnWidth, height: Math.max(0, Math.max(...bottoms) - gap) };
}
