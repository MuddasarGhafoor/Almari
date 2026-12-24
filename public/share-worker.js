// Takes in what is shared to the app from the phone's share menu. It stays on the phone: the
// words go into the address after the #, which browsers never send to a server.
// The mark is SHARE_MARK in lib/vault/links.ts.

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("fetch", (event) => {
  const { pathname, origin } = new URL(event.request.url);
  if (event.request.method !== "POST" || origin !== self.location.origin || pathname !== "/share") return;
  event.respondWith(
    event.request.formData().then((form) => {
      const shared = new URLSearchParams();
      for (const name of ["title", "text", "url"]) {
        const value = form.get(name);
        if (typeof value === "string" && value) shared.set(name, value.slice(0, 20000));
      }
      return Response.redirect(`/app#share?${shared}`, 303);
    }),
  );
});
