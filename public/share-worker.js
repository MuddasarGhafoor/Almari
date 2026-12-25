// Runs in the browser, next to the app. It does two things:
//
// 1. Opens the app without internet, from the copy that components/vault/app-worker.tsx keeps.
//    With internet, everything always comes from the server, so a new version is never missed.
// 2. Takes in what is shared to the app from the phone's share menu. It stays on the phone: the
//    words go into the address after the #, which browsers never send to a server.
//    The mark is SHARE_MARK in lib/vault/links.ts.

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const { pathname, origin } = new URL(request.url);
  if (origin !== self.location.origin) return;

  if (request.method === "GET") {
    const copy = request.mode === "navigate" && pathname === "/app" ? "/app" : pathname.startsWith("/_next/static/") ? request.url : null;
    if (copy) event.respondWith(fetch(request).catch(async () => (await caches.match(copy)) ?? Response.error()));
    return;
  }

  if (request.method !== "POST" || pathname !== "/share") return;
  event.respondWith(
    request.formData().then((form) => {
      const shared = new URLSearchParams();
      for (const name of ["title", "text", "url"]) {
        const value = form.get(name);
        if (typeof value === "string" && value) shared.set(name, value.slice(0, 20000));
      }
      return Response.redirect(`/app#share?${shared}`, 303);
    }),
  );
});
