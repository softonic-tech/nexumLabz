import "@testing-library/jest-dom/vitest";

/**
 * The API origin every storefront client resolves against.
 *
 * `apiOrigin()` THROWS when neither `API_INTERNAL_URL` nor `NEXT_PUBLIC_API_URL`
 * is set — deliberately, so a misconfigured deployment fails loudly instead of
 * fetching from a relative path. In jsdom there is no `.env.local`, so without
 * this line every component that touches the cart or the catalog would fail on
 * configuration rather than on the behaviour under test.
 *
 * Individual suites still override this when they assert on the URL.
 */
process.env.NEXT_PUBLIC_API_URL = "https://api.test";
