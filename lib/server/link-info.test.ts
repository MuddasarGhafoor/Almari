import assert from "node:assert/strict";
import { test } from "node:test";
import { pageInfo } from "./page-info.ts";
import { isPublicAddress } from "./public-address.ts";

test("only addresses on the public internet can be opened", () => {
  for (const address of ["8.8.8.8", "93.184.216.34", "2606:4700::1111"]) assert.ok(isPublicAddress(address), address);
  const closed = ["127.0.0.1", "10.1.2.3", "172.16.0.1", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "255.255.255.255"];
  const closed6 = ["::1", "::", "fe80::1", "fd00::1", "::ffff:127.0.0.1", "::ffff:8.8.8.8", "64:ff9b::7f00:1", "2002:7f00:1::", "2001:db8::1"];
  for (const address of [...closed, ...closed6, "localhost", ""]) assert.ok(!isPublicAddress(address), address);
});

test("reads the title and picture of a page", () => {
  const html = `<title>Plain</title><meta content='Tom &amp; Jerry&#39;s  day' property="og:title"><META name=twitter:image content="/pic.png">`;
  assert.deepEqual(pageInfo(html, "https://example.com/a/b"), { title: "Tom & Jerry's day", image: "https://example.com/pic.png" });
  assert.deepEqual(pageInfo("<title>\n Only\n this </title>", "https://example.com"), { title: "Only this", image: null });
  assert.deepEqual(pageInfo("nothing", "https://example.com"), { title: "", image: null });
});
