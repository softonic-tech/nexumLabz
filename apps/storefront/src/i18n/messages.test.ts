import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";
import { z } from "zod";

import { SIGN_IN_ERROR_KEY } from "@/components/sign-in-form";
import { SIGN_UP_ERROR_KEY } from "@/components/sign-up-form";
import { ADD_TO_CART_ERROR_KEY } from "@/lib/cart/add-error";

import { MessageCatalogError, loadMessages, messageCatalogSchema } from "./messages";

/**
 * The message catalogs are the app's entire user-facing surface, and until this
 * module existed they entered it through a template-literal `import()` — an
 * expression TypeScript cannot resolve, so the whole catalog was an `any` that
 * nothing validated.
 *
 * These tests cover the half a type cannot: that the loader actually refuses a
 * catalog which is not a message tree, and that the two locales stay in step.
 */

/**
 * Every leaf path in a message tree, as `namespace.key` strings.
 *
 * Arrays collapse to the array path itself: their CONTENTS are copy that will
 * legitimately differ in length between locales (a Spanish legal clause may need
 * two sentences where English needs one). What must not differ is which keys
 * exist.
 */
function leafPaths(value: unknown, prefix = ""): string[] {
  if (typeof value !== "object" || value === null) return [prefix];
  if (Array.isArray(value)) return [`${prefix}[]`];

  return Object.entries(value).flatMap(([key, child]) =>
    leafPaths(child, prefix === "" ? key : `${prefix}.${key}`),
  );
}

describe("loadMessages", () => {
  it("returns a catalog for every routed locale", () => {
    expect(Object.keys(loadMessages("es")).length).toBeGreaterThan(0);
    expect(Object.keys(loadMessages("en")).length).toBeGreaterThan(0);
    expect(Object.keys(loadMessages("fr")).length).toBeGreaterThan(0);
  });

  it("returns the SAME object on repeated calls, not a rebuilt copy", () => {
    // The parse is a gate, not a transform. Rebuilding the catalog per request
    // would allocate the whole tree again on every page render for no gain.
    expect(loadMessages("es")).toBe(loadMessages("es"));
  });

  it("keeps all locales at key parity", () => {
    // The compile-time `satisfies Record<Locale, MessageCatalog>` proves every
    // catalog has the Spanish reference shape and that no locale is missing.
    const spanish = leafPaths(loadMessages("es")).sort();
    const english = leafPaths(loadMessages("en")).sort();
    const french = leafPaths(loadMessages("fr")).sort();

    expect(english).toEqual(spanish);
    expect(french).toEqual(spanish);
  });

  it("carries the compliance and locale-switch strings the layout depends on", () => {
    // The EU food-supplement disclaimer renders from the root layout's <Footer />
    // in both locales; a missing key there is a compliance defect, not a typo.
    for (const locale of ["es", "en", "fr", "nl"] as const) {
      expect(leafPaths(loadMessages(locale))).toContain("footer.disclaimer");
    }
  });
});

describe("messageCatalogSchema", () => {
  it("accepts strings, nested namespaces and arrays of entries", () => {
    const catalog = {
      common: { brand: "Nexum Labs", nav: { products: "Productos" } },
      faq: [{ q: "¿Envíos?", a: "Sí." }],
      marquee: { items: ["uno", "dos"] },
    };

    expect(messageCatalogSchema.safeParse(catalog).success).toBe(true);
  });

  it("rejects a numeric leaf, which next-intl would render as a bare number", () => {
    expect(messageCatalogSchema.safeParse({ cart: { total: 42 } }).success).toBe(false);
  });

  it("rejects a null leaf — the shape a half-deleted key leaves behind", () => {
    expect(messageCatalogSchema.safeParse({ cart: { title: null } }).success).toBe(false);
  });

  it("rejects a catalog that is not an object at all", () => {
    expect(messageCatalogSchema.safeParse("es").success).toBe(false);
    expect(messageCatalogSchema.safeParse(null).success).toBe(false);
  });
});

describe("MessageCatalogError", () => {
  it("names the locale and the first failing paths, so the fix is obvious", () => {
    const parsed = messageCatalogSchema.safeParse({ cart: { total: 42 } });
    expect(parsed.success).toBe(false);
    if (parsed.success) return;

    const error = new MessageCatalogError("en", parsed.error.issues);

    expect(error).toBeInstanceOf(Error);
    expect(error.locale).toBe("en");
    expect(error.message).toContain('"en"');
    expect(error.message).toContain("cart.total");
  });
});

/**
 * One step down a catalog, without a cast.
 *
 * `(node as Record<string, unknown>)[segment]` is banned repo-wide and
 * `Object.entries` on a bare `object` reintroduces `any`, so the narrowing is
 * done by the same library that validates the catalog in the first place.
 * `z.record` rejects arrays as well as primitives, which is what we want: an
 * array leaf has no children to walk into.
 */
const branchSchema = z.record(z.unknown());

function resolvePath(catalog: unknown, path: string): unknown {
  return path.split(".").reduce<unknown>((node, segment) => {
    const parsed = branchSchema.safeParse(node);
    return parsed.success ? parsed.data[segment] : undefined;
  }, catalog);
}

/**
 * GATE — NO PAGE READS A KEY THAT NO LONGER EXISTS.
 *
 * Ported from `apps/dashboard/src/i18n/messages.test.ts`, which had it and this
 * app did not. The parity and schema checks above catch a catalog that is
 * malformed or lopsided; NEITHER can see a key a component asks for and no
 * catalog provides, because `t()` keys are plain strings — a deletion or a
 * rename is not a type error and does not fail a render. The page simply prints
 * `signIn.errors.credentials` to a customer, in place of the sentence telling
 * them why they could not get in.
 *
 * WHY A SOURCE SCAN AND NOT A TYPE. next-intl can be taught the catalog shape
 * with an `IntlMessages` augmentation, but that types the KEY and not the
 * namespace argument, and this app has never had one. Reading what the source
 * actually asks for is the honest guard.
 */
describe("no source file reads a retired message key", () => {
  const SRC_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

  /**
   * `const t = useTranslations("signIn")`, in every shape this app uses: the
   * hook, the awaited server helper, the `{ locale, namespace }` object form
   * that every `generateMetadata` here takes, and the no-argument form that
   * reads from the catalog root.
   */
  const DECLARATION =
    /(?:const|let)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:await\s+)?(?:useTranslations|getTranslations)\(\s*(?:"([^"]*)"|\{[^}]*namespace:\s*"([^"]*)"[^}]*\})?\s*\)/g;

  interface Declaration {
    /** Character offset, so a call resolves against the NEAREST one above it. */
    readonly at: number;
    readonly name: string;
    readonly namespace: string;
  }

  function sourceFiles(dir: string): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) return sourceFiles(full);
      return /\.tsx?$/.test(entry.name) ? [full] : [];
    });
  }

  function keyReads(file: string): string[] {
    const source = readFileSync(file, "utf8");
    const declarations: Declaration[] = [];

    DECLARATION.lastIndex = 0;
    for (let match = DECLARATION.exec(source); match !== null; match = DECLARATION.exec(source)) {
      const name = match[1];
      if (name === undefined) continue;
      declarations.push({ at: match.index, name, namespace: match[2] ?? match[3] ?? "" });
    }

    return [...new Set(declarations.map((declaration) => declaration.name))].flatMap((name) => {
      // `.rich` and `.markup` take the same key as `t` itself. `.raw` is
      // deliberately EXCLUDED: it returns a list or a namespace rather than a
      // string (the FAQ entries, the marquee items), and the assertion below
      // demands a string leaf. `.has` is excluded for the opposite reason —
      // asking about an absent key is the whole point of it.
      const call = new RegExp(
        `\\b${name.replace(/\$/g, "\\$")}(?:\\.rich|\\.markup)?\\(\\s*"([^"]+)"`,
        "g",
      );
      const reads: string[] = [];

      for (let match = call.exec(source); match !== null; match = call.exec(source)) {
        const key = match[1];
        const at = match.index;
        if (key === undefined) continue;

        // Shadowing is real, so bind each call to the last declaration ABOVE it
        // rather than to a per-file map, which would resolve a file's early keys
        // against whatever namespace it happens to declare last.
        const owner = declarations.filter((d) => d.name === name && d.at < at).at(-1);
        if (owner === undefined) continue;

        reads.push(owner.namespace === "" ? key : `${owner.namespace}.${key}`);
      }

      return reads;
    });
  }

  it("scans a meaningful number of call sites", () => {
    // A regex that quietly stopped matching would make the assertion below pass
    // over nothing at all — the failure mode of every scanner test.
    expect(sourceFiles(SRC_ROOT).flatMap(keyReads).length).toBeGreaterThan(200);
  });

  it("resolves every literal key against the Spanish catalog", () => {
    const catalog = loadMessages("es");

    const unresolved = sourceFiles(SRC_ROOT).flatMap((file) =>
      keyReads(file)
        .filter((path) => typeof resolvePath(catalog, path) !== "string")
        .map((path) => `${relative(SRC_ROOT, file)}: ${path}`),
    );

    // Parity is asserted above, so Spanish standing in for both is safe.
    expect([...new Set(unresolved)]).toEqual([]);
  });
});

/**
 * THE SCANNER'S KNOWN BLIND SPOT, CLOSED BY HAND.
 *
 * The storefront reads its error copy through a TEMPLATE LITERAL —
 * `t(\`errors.${errorKey}\`)` — and no static scan can resolve that. It is also
 * the single worst place for a missing key: the customer sees the raw path
 * `signIn.errors.credentials` at the exact moment they are locked out and least
 * able to interpret it.
 *
 * The set is closed and typed (`satisfies Record<ErrorCode, string>` in each
 * form), so the components cannot invent a key at runtime. What the type CANNOT
 * check is whether the catalogs carry the other end. That is what this does,
 * driven off the maps themselves — so adding an error code is a compile error in
 * the component, and giving it a new key is a test failure here until both
 * languages have the sentence.
 */
describe("every error key a form can render exists in BOTH catalogs", () => {
  const CASES: readonly (readonly [string, Readonly<Record<string, string>>])[] = [
    ["signIn.errors", SIGN_IN_ERROR_KEY],
    ["signUp.errors", SIGN_UP_ERROR_KEY],
    // The namespace is bare `product` because this map's VALUES already carry
    // the `errors.` segment — the buy column reads them through
    // `useTranslations("product")`, so the resolved path is the concatenation.
    ["product", ADD_TO_CART_ERROR_KEY],
  ];

  it("covers every map, so a deleted one cannot make this vacuous", () => {
    expect(CASES.length).toBe(3);
    expect(Object.keys(SIGN_IN_ERROR_KEY).length).toBeGreaterThan(5);
    // Every ErrorCode the contract defines must be spoken for; a map that lost
    // entries would still pass the resolution assertion below.
    expect(Object.keys(ADD_TO_CART_ERROR_KEY).length).toBeGreaterThan(10);
  });

  for (const [namespace, map] of CASES) {
    it(`resolves every ${namespace} key in es and en`, () => {
      const missing = [...new Set(Object.values(map))].flatMap((key) =>
        (["es", "en"] as const).flatMap((locale) => {
          const leaf = resolvePath(loadMessages(locale), `${namespace}.${key}`);
          return typeof leaf === "string" && leaf.trim() !== "" ? [] : [`${locale}: ${namespace}.${key}`];
        }),
      );

      expect(missing).toEqual([]);
    });
  }
});

/**
 * The account oracle, asserted as an ABSENCE.
 *
 * Registration answers identically for a free and a taken address. A copy key
 * saying otherwise would rebuild that oracle in the UI while passing every other
 * test in this repo — the component would simply have somewhere to put it. There
 * is no code path to this key today; this is what stops one being added
 * innocently, in a translation PR, where nobody would think to look for it.
 */
describe("the registration copy carries no account-existence oracle", () => {
  it.each(["signUp.errors.emailTaken", "signUp.errors.emailExists", "signUp.errors.conflict"])(
    "has no %s key",
    (path) => {
      expect(resolvePath(loadMessages("es"), path)).toBeUndefined();
      expect(resolvePath(loadMessages("en"), path)).toBeUndefined();
    },
  );
});
