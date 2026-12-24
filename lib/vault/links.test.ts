import assert from "node:assert/strict";
import { test } from "node:test";
import { findLink, findLinks, isOnlyLinks, sharedNote } from "./links.ts";

test("links: only web addresses, without the full stop after them", () => {
  assert.deepEqual(findLink("See https://www.instagram.com/reel/abc/?x=1."), {
    url: "https://www.instagram.com/reel/abc/?x=1",
    site: "instagram.com",
    path: "/reel/abc/?x=1",
    found: "https://www.instagram.com/reel/abc/?x=1",
  });
  assert.equal(findLink("javascript:alert(1) file:///c:/x"), null);
  assert.equal(findLink("https://example.com")?.path, "");
  const text = "https://a.com, https://b.com/x and again https://a.com/ (https://a.com/b)";
  assert.deepEqual(findLinks(text).map(({ url }) => url), ["https://a.com/", "https://b.com/x", "https://a.com/b"]);
});

test("knows a note that is only links", () => {
  assert.ok(isOnlyLinks("https://a.com\nhttps://a.com/b, https://b.com"));
  assert.ok(isOnlyLinks("• https://a.com\n• https://b.com"));
  assert.ok(!isOnlyLinks("https://a.com\nbuy this\nhttps://b.com"));
  assert.ok(isOnlyLinks(" https://example.com/a \n"));
  assert.ok(!isOnlyLinks("read https://example.com/a"));
  assert.ok(!isOnlyLinks(""));
});

test("shared: every app puts the link somewhere else", () => {
  const link = "https://youtu.be/abc";
  assert.deepEqual(sharedNote({ title: "A video", url: link }), { title: "A video", body: link });
  assert.deepEqual(sharedNote({ title: "A video", text: link }), { title: "A video", body: link });
  assert.deepEqual(sharedNote({ text: `Watch this: ${link}` }), { title: "Watch this:", body: link });
  assert.deepEqual(sharedNote({ title: "A video", text: `A video ${link}` }), { title: "A video", body: link });
  assert.deepEqual(sharedNote({ title: "Page", text: "Some lines I marked", url: link }), { title: "Page", body: `Some lines I marked\n\n${link}` });
  assert.deepEqual(sharedNote({ text: link }), { title: "", body: link });
  assert.deepEqual(sharedNote({ text: `${link}\nhttps://a.com` }), { title: "", body: `${link}\nhttps://a.com` });
  assert.deepEqual(sharedNote({ text: "Just words" }), { title: "", body: "Just words" });
  assert.equal(sharedNote({ title: " ", text: null }), null);
});
