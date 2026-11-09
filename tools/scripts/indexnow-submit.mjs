#!/usr/bin/env node
/**
 * Submit every URL of the LIVE sitemap to IndexNow (Bing, Yandex, Seznam…), so
 * new and changed pages are recrawled in hours rather than weeks. Run it after
 * a storefront deploy:
 *
 *   INDEXNOW_KEY=<the key the storefront serves> pnpm indexnow:submit https://nexumlabs.eu
 *
 * The storefront must already serve the same key at `/indexnow-key.txt`
 * (`INDEXNOW_KEY` on the storefront); the script checks that first, because
 * IndexNow rejects a submission whose key file does not match.
 */

const ENDPOINT = "https://api.indexnow.org/indexnow";
const BATCH_SIZE = 10_000;

const origin = (process.argv[2] ?? "").replace(/\/+$/, "");
const key = process.env.INDEXNOW_KEY ?? "";

if (!/^https:\/\/[^/]+$/.test(origin) || !/^[A-Za-z0-9-]{8,128}$/.test(key)) {
  process.stderr.write(
    "Usage: INDEXNOW_KEY=<key> node tools/scripts/indexnow-submit.mjs https://<storefront host>\n",
  );
  process.exit(1);
}

const keyLocation = `${origin}/indexnow-key.txt`;
const served = await fetch(keyLocation).then((response) => (response.ok ? response.text() : ""));
if (served.trim() !== key) {
  process.stderr.write(`✖ ${keyLocation} does not serve this key. Set INDEXNOW_KEY on the storefront first.\n`);
  process.exit(1);
}

const sitemap = await fetch(`${origin}/sitemap.xml`).then((response) => {
  if (!response.ok) throw new Error(`sitemap.xml answered ${String(response.status)}`);
  return response.text();
});
const urls = [...new Set([...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1].replace(/&amp;/g, "&")))];

if (urls.length === 0) {
  process.stderr.write("✖ The sitemap lists no URL.\n");
  process.exit(1);
}

const host = new URL(origin).host;
for (let start = 0; start < urls.length; start += BATCH_SIZE) {
  const urlList = urls.slice(start, start + BATCH_SIZE);
  const response = await fetch(ENDPOINT, {
    method: "POST",
    headers: { "content-type": "application/json; charset=utf-8" },
    body: JSON.stringify({ host, key, keyLocation, urlList }),
  });
  // 200 = accepted, 202 = accepted, key validation pending. Anything else is a refusal.
  if (response.status !== 200 && response.status !== 202) {
    process.stderr.write(`✖ IndexNow answered ${String(response.status)}: ${await response.text()}\n`);
    process.exit(1);
  }
  process.stdout.write(`✔ ${String(urlList.length)} URLs submitted (HTTP ${String(response.status)})\n`);
}
