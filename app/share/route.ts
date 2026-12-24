/**
 * Where the phone's share menu sends things. Normally public/share-worker.js answers in the
 * browser and this never runs. If the worker is missing, this only opens the app: what was
 * shared is not read, so the server still never sees it.
 */
export function POST() {
  return new Response(null, { status: 303, headers: { Location: "/app" } });
}
