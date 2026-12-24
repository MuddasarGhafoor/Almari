import assert from "node:assert/strict";
import { test } from "node:test";
import { columnsFor, placeCards } from "./layout.ts";

test("a card moves up under a short one", () => {
  const heights = new Map([["tall", 300], ["short", 50], ["next", 80], ["last", 40]]);
  const { spots, columnWidth, height } = placeCards(["tall", "short", "next", "last"], heights, 496);
  assert.equal(columnWidth, 242);
  assert.deepEqual(spots.get("tall"), { x: 0, y: 0 });
  assert.deepEqual(spots.get("short"), { x: 254, y: 0 });
  assert.deepEqual(spots.get("next"), { x: 254, y: 62 });
  assert.deepEqual(spots.get("last"), { x: 254, y: 154 });
  assert.equal(height, 300);
});

test("columns fit the screen, from narrow phones to wide screens", () => {
  assert.equal(columnsFor(280).count, 1);
  assert.equal(columnsFor(358).count, 2);
  assert.equal(columnsFor(700).count, 2);
  assert.equal(columnsFor(1000).count, 3);
  assert.equal(placeCards([], new Map(), 0).height, 0);
});
