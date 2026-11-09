/**
 * The IndexNow key file. IndexNow (Bing, Yandex, Seznam…) only accepts a URL
 * submission for a host that serves the submitting key at the `keyLocation` it
 * names — this route, read by `tools/scripts/indexnow-submit.mjs`. The key is
 * public by design; it proves control of the host, not identity.
 *
 * Read per request so setting `INDEXNOW_KEY` on the server needs no rebuild.
 */
export const dynamic = "force-dynamic";

const KEY_PATTERN = /^[A-Za-z0-9-]{8,128}$/;

export function GET() {
  const key = process.env.INDEXNOW_KEY;
  if (key === undefined || !KEY_PATTERN.test(key)) {
    return new Response("Not found", { status: 404 });
  }
  return new Response(key, { headers: { "content-type": "text/plain; charset=utf-8" } });
}
