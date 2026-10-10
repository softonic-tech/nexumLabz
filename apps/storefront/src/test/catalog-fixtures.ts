import {
  publicProductSchema,
  type Category,
  type MediaAsset,
  type ProductCertificate,
  type ProductForm,
  type ProductKind,
  type PublicProduct,
  type PublicProductVariant,
} from "@nexum/contracts";

/**
 * Catalog fixtures for the storefront's own suites.
 *
 * WHY A BUILDER RATHER THAN A LITERAL PER TEST. `publicProductSchema` is
 * `.strict()` and every key is required, so a hand-written product literal is
 * roughly forty lines — five component suites each carrying their own copy is
 * five places to edit when the contract gains a field, and four of them will be
 * missed. It is also five chances to write a product that the API could never
 * actually return.
 *
 * WHY IT PARSES. `buildProduct` returns `publicProductSchema.parse(...)`, not a
 * cast. A fixture that has drifted from the contract fails HERE, in the test
 * that uses it, rather than passing a test against a shape the server does not
 * send — which is the exact failure mode that made a fixture worth centralising.
 *
 * This module lives under `src/test/` and is imported only by `*.test.tsx`. It
 * is never referenced by app code and so never reaches a bundle.
 */

/** Deterministic UUIDs, so a snapshot or a `getByText` never depends on a random. */
const IDS = [
  "3f1a5f4e-1c2b-4f6a-9d3e-2b7c8a9d0e11",
  "8c2d1e0f-3a4b-4c5d-8e9f-0a1b2c3d4e5f",
  "b1c2d3e4-f5a6-4b7c-8d9e-0f1a2b3c4d5e",
  "c2d3e4f5-a6b7-4c8d-9e0f-1a2b3c4d5e6f",
  "d3e4f5a6-b7c8-4d9e-8f0a-2b3c4d5e6f70",
  "e4f5a6b7-c8d9-4e0f-9a1b-3c4d5e6f7081",
] as const;

/** A stable UUID for slot `n`, wrapping rather than throwing on a long list. */
export function fixtureId(n: number): string {
  return IDS[n % IDS.length] ?? IDS[0];
}

export interface VariantOverrides {
  readonly id?: string;
  readonly productId?: string;
  readonly sku?: string;
  readonly name?: Record<string, string> | null;
  readonly priceGross?: number;
  /** Pre-discount reference price. Null (the default) means "not on sale". */
  readonly compareAtGross?: number | null;
  readonly currency?: string;
  readonly available?: number;
  readonly allowBackorder?: boolean;
  readonly isActive?: boolean;
  /**
   * This variant's own image. Null (the default) is the normal case: only some
   * variants are ever photographed, and the hero falls back to the gallery.
   */
  readonly image?: MediaAsset | null;
  /**
   * Volume pricing for this variant. Empty (the default) is every variant that
   * existed before the tier table — `publicProductSchema` defaults the field for
   * exactly that reason, so a fixture that omits it is a flat-priced variant.
   *
   * MINOR UNITS, like `priceGross`: a tier is a substitute unit price, not a
   * percentage, because a percentage would reintroduce rounding at display time
   * on a figure the cart charges.
   */
  readonly priceTiers?: readonly { minQuantity: number; unitPriceGross: number }[];
  /**
   * The variant's newest batch, in the PUBLIC shape (never a signed URL, no
   * certificate flag — the certificate is the product's). Null (the default)
   * means no lot is on record.
   */
  readonly batch?: {
    readonly lotCode: string;
    readonly purityPercent: number;
    readonly testMethod: string;
  } | null;
}

/**
 * One variant. `priceGross` is INTEGER MINOR UNITS (3450 = €34.50); net and tax
 * are derived at 21 % so the three figures are mutually consistent, because a
 * fixture whose `net + tax !== gross` teaches a test to accept an impossible
 * price.
 */
export function buildVariant(overrides: VariantOverrides = {}): unknown {
  const id = overrides.id ?? fixtureId(1);
  const gross = overrides.priceGross ?? 3450;
  const net = Math.round(gross / 1.21);
  return {
    id,
    productId: overrides.productId ?? fixtureId(0),
    sku: overrides.sku ?? "NX-CRE-300",
    name: overrides.name === undefined ? null : overrides.name,
    options: {},
    price: {
      currency: overrides.currency ?? "EUR",
      net,
      tax: gross - net,
      gross,
      compareAtGross: overrides.compareAtGross ?? null,
      taxRateBps: 2100,
    },
    weightGrams: 300,
    inventory: {
      variantId: id,
      available: overrides.available ?? 6,
      allowBackorder: overrides.allowBackorder ?? false,
    },
    batch:
      overrides.batch === undefined || overrides.batch === null
        ? null
        : {
            id: fixtureId(4),
            lotCode: overrides.batch.lotCode,
            purityPercent: overrides.batch.purityPercent,
            testedAt: "2026-07-01T00:00:00.000Z",
            testMethod: overrides.batch.testMethod,
            expiresAt: null,
          },
    image: overrides.image ?? null,
    priceTiers: overrides.priceTiers ?? [],
    isActive: overrides.isActive ?? true,
    version: 0,
  };
}

export interface CategoryFixture {
  readonly id?: string;
  readonly slug: string;
  readonly name: Record<string, string>;
  readonly sortOrder?: number;
}

export function buildCategory(fixture: CategoryFixture): Category {
  return {
    id: fixture.id ?? fixtureId(2),
    slug: fixture.slug,
    name: fixture.name,
    sortOrder: fixture.sortOrder ?? 0,
  };
}

export interface MediaFixture {
  readonly id?: string;
  readonly url?: string;
  readonly alt?: Record<string, string>;
  readonly sortOrder?: number;
}

export function buildMedia(fixture: MediaFixture = {}): MediaAsset {
  return {
    id: fixture.id ?? fixtureId(3),
    url: fixture.url ?? "https://media.test/nexum-media/products/a.jpg",
    alt: fixture.alt ?? { es: "Bote de creatina", en: "Creatine tub" },
    width: 1200,
    height: 1200,
    sortOrder: fixture.sortOrder ?? 0,
  };
}

export interface ProductOverrides {
  readonly id?: string;
  readonly slug?: string;
  readonly translations?: ReadonlyArray<{
    locale: "es" | "en";
    name: string;
    shortDescription?: string;
    description?: string;
  }>;
  readonly variants?: readonly unknown[];
  readonly media?: readonly MediaAsset[];
  readonly categories?: readonly Category[];
  /**
   * LISTED (the default) or an ADD-ON. `publicProductSchema` defaults this to
   * `true` so that a new client can parse an old server's payload, which means
   * a fixture that omits it is a listed product — exactly as every fixture
   * written before the column existed was.
   */
  readonly listed?: boolean;
  /**
   * The add-ons this product's page offers, as REFERENCES.
   *
   * Defaulted by `publicProductSchema` for the same rollout reason `listed` is,
   * so a fixture that omits it is a product with no add-ons — which is what
   * every fixture written before the join table existed meant.
   */
  readonly addOns?: ReadonlyArray<{
    id: string;
    slug: string;
    sortOrder: number;
    /**
     * The variant this host pre-selects. Omitted is the ordinary case —
     * `productAddOnRefSchema` defaults it to null, exactly as an API that
     * predates the column would leave it.
     */
    defaultVariantId?: string | null;
  }>;
  /**
   * Defaulted to `false` by `publicProductSchema` for the same rollout reason
   * `listed`/`addOns` are, so a fixture that omits it is an ordinary product
   * with manually-entered (or no) tiers — every fixture written before this
   * flag existed.
   */
  readonly stackDiscountEnabled?: boolean;
  /**
   * SIMPLE (the default) or PACK. Defaulted by `publicProductSchema` for the
   * same rollout reason as every flag above, so a fixture that omits it is an
   * ordinary product — every fixture written before packs existed.
   */
  readonly kind?: ProductKind;
  /**
   * The pack's components, as thin REFERENCES — `publicProductSchema`'s own
   * shape (`productPackComponentRefSchema`), not the resolved products. Empty
   * (the default) is every non-PACK fixture.
   */
  readonly packComponents?: ReadonlyArray<{
    id: string;
    slug: string;
    sortOrder: number;
    variantId: string;
  }>;
  /** The FORMA cell. Defaulted by the contract to LYOPHILIZED. */
  readonly form?: ProductForm;
  /**
   * Does the product offer its certificate of analysis (uploaded AND switched
   * on by the admin)? Defaulted by the contract to false.
   */
  readonly hasCoa?: boolean;
  /** The certificate's details. Defaulted by the contract to null. */
  readonly certificate?: ProductCertificate | null;
}

/** A complete, contract-valid public product. Parsed, never cast. */
export function buildProduct(overrides: ProductOverrides = {}): PublicProduct {
  const id = overrides.id ?? fixtureId(0);
  return publicProductSchema.parse({
    id,
    slug: overrides.slug ?? "creatine-monohydrate",
    status: "ACTIVE",
    listed: overrides.listed ?? true,
    taxClass: "STANDARD",
    translations: (
      overrides.translations ?? [
        { locale: "es", name: "Creatina Monohidrato" },
        { locale: "en", name: "Creatine Monohydrate" },
      ]
    ).map((entry) => ({
      locale: entry.locale,
      name: entry.name,
      shortDescription: entry.shortDescription ?? "",
      description: entry.description ?? "",
    })),
    variants: overrides.variants ?? [buildVariant({ productId: id })],
    media: overrides.media ?? [],
    categories: overrides.categories ?? [],
    addOns: overrides.addOns ?? [],
    stackDiscountEnabled: overrides.stackDiscountEnabled ?? false,
    kind: overrides.kind ?? "SIMPLE",
    packComponents: overrides.packComponents ?? [],
    ...(overrides.form === undefined ? {} : { form: overrides.form }),
    ...(overrides.hasCoa === undefined ? {} : { hasCoa: overrides.hasCoa }),
    ...(overrides.certificate === undefined ? {} : { certificate: overrides.certificate }),
    restrictedCountries: [],
    createdAt: "2026-07-20T10:00:00.000Z",
    updatedAt: "2026-07-20T10:00:00.000Z",
    deletedAt: null,
  });
}

/** The first variant of a built product, for tests that need its id or SKU. */
export function firstVariant(product: PublicProduct): PublicProductVariant {
  const variant = product.variants.at(0);
  if (variant === undefined) {
    throw new Error("fixture product has no variants — publicProductSchema requires at least one");
  }
  return variant;
}
