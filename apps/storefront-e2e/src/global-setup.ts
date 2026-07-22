import { API_BASE_URL, STOREFRONT_BASE_URL } from "./e2e-env";

/**
 * Fail the run BEFORE the tests, if the API will not answer this suite's origin.
 *
 * WHY THIS EXISTS. Every cart interaction in these specs is a cross-origin
 * request the browser makes directly to the platform API. When the API's CORS
 * allowlist does not contain Playwright's origin, the browser blocks the
 * RESPONSE — the request is sent and served, the API logs a 200, and only the
 * page is left with a network error it cannot describe. `add-to-cart.tsx` maps
 * that to the generic translated alert, so the entire visible symptom is a
 * button that does nothing and a test that times out waiting for "Añadido".
 * Nothing in that chain says the word CORS. It reads, exactly and only, as a
 * storefront bug.
 *
 * The realistic cause is not a bad config — `.env` lists this origin, and
 * `libs/config` validates it. It is a LONG-RUNNING API PROCESS started before
 * that entry existed: the allowlist is read once at boot, so an API left up
 * across a config change keeps enforcing the allowlist it booted with, and no
 * amount of re-reading the committed file explains the failure.
 *
 * So the check is a preflight, run once, with the answer stated in the error.
 * It costs one OPTIONS request and it converts a two-hour misdiagnosis into a
 * sentence.
 *
 * IT RUNS BEFORE `webServer`. Playwright starts global setup first, which is
 * what we want: there is no point cold-compiling a Next dev server for four
 * minutes to discover that the API behind it will refuse to talk to it.
 */

/** The cart endpoint the very first storefront interaction hits. */
const PREFLIGHTED_PATH = "/v1/cart/items";

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export default async function globalSetup(): Promise<void> {
  const origin = new URL(STOREFRONT_BASE_URL).origin;
  const endpoint = `${API_BASE_URL.replace(/\/+$/, "")}${PREFLIGHTED_PATH}`;

  let response: Response;
  try {
    // A real preflight, not a GET: the browser sends exactly this before a POST
    // carrying `x-cart-token`, and it is the response to THIS request that
    // decides whether the page ever sees the one that follows.
    response = await fetch(endpoint, {
      method: "OPTIONS",
      headers: {
        origin,
        "access-control-request-method": "POST",
        "access-control-request-headers": "content-type,x-cart-token",
      },
    });
  } catch (error: unknown) {
    throw new Error(
      `The platform API is not reachable at ${API_BASE_URL} (${describe(error)}).\n` +
        "These specs drive a real cart, so the API has to be up:\n" +
        "  docker compose up -d postgres minio mailpit\n" +
        "  pnpm nx run api:serve\n" +
        "Point the suite elsewhere with E2E_API_URL.",
    );
  }

  const allowed = response.headers.get("access-control-allow-origin");
  if (allowed === null || (allowed !== "*" && allowed !== origin)) {
    throw new Error(
      `The API at ${API_BASE_URL} will not accept browser requests from ${origin}.\n` +
        `Its preflight answered ${response.status} with ` +
        `Access-Control-Allow-Origin: ${allowed ?? "(absent)"}.\n` +
        "\n" +
        "Every cart call in this suite is cross-origin, so the browser will drop\n" +
        "each response and the failures will read as 'add to cart does nothing'.\n" +
        "\n" +
        `CORS_ALLOWED_ORIGINS must list ${origin}. If it already does, the API\n` +
        "process is older than that entry — the allowlist is read once at boot.\n" +
        "Restart it: pnpm nx run api:serve",
    );
  }
}
