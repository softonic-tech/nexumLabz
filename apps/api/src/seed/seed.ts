/**
 * Development / staging database seed.
 *
 * Run with: `pnpm db:seed` (see the README).
 *
 * WHY IT LIVES IN apps/api AND NOT libs/db:
 * seeding an admin account requires hashing a password, and the ONLY correct
 * hasher is `ScryptPasswordHasher` — the same class the login path verifies
 * against, producing the same self-describing `$scrypt$n=..,r=..,p=..$salt$key`
 * format. `libs/db` is `scope:server` but may not import an app, so a seed
 * placed there would have to reimplement the hash. A second implementation of
 * password hashing is exactly the kind of duplication that ends with an admin
 * account nobody can log into, discovered during an incident.
 *
 * IDEMPOTENT. Every write is an upsert keyed on a natural key (email, slug,
 * sku), so running it twice is a no-op rather than a duplicate-key crash or a
 * second catalogue. That matters because the realistic usage is "run it again
 * after I added a product to the seed".
 *
 * REFUSES TO RUN IN PRODUCTION. The admin password below is a known constant;
 * seeding it into a production database creates a publicly-known administrator.
 * The NODE_ENV check is the guard, and it fails closed.
 */

import { PrismaClient, Locale, ProductStatus, Role, TaxClass } from "@prisma/client";

import { ScryptPasswordHasher } from "../modules/auth/crypto/scrypt-password-hasher";

const prisma = new PrismaClient();

/**
 * Development-only credentials. Printed at the end of the run so nobody has to
 * read the source to find them.
 */
const ADMIN_EMAIL = "admin@nexumlabs.test";
const ADMIN_PASSWORD = "dev-admin-password-change-me";
const CUSTOMER_EMAIL = "customer@nexumlabs.test";
const CUSTOMER_PASSWORD = "dev-customer-password-change-me";

/** Spain's standard VAT rate, in basis points. 21% -> 2100. */
const ES_STANDARD_VAT_BPS = 2100;

/**
 * Split a VAT-INCLUSIVE gross price into net and tax components.
 *
 * Display prices in an EU store are gross (spec §13), and the order line stores
 * net/tax/gross separately. Deriving net from gross — rather than the other way
 * round — is what keeps the advertised price exactly what the customer pays,
 * with the rounding remainder absorbed into tax rather than shifting the total.
 *
 * Integer arithmetic throughout: `Math.round` on a ratio of integers, never a
 * float multiplication of a currency amount.
 */
function splitGross(gross: number, rateBps: number): {
  net: number;
  tax: number;
  gross: number;
} {
  const net = Math.round((gross * 10_000) / (10_000 + rateBps));
  return { net, tax: gross - net, gross };
}

interface SeedVariant {
  readonly sku: string;
  readonly nameEs: string;
  readonly nameEn: string;
  readonly grossCents: number;
  readonly stock: number;
  readonly weightGrams: number;
}

interface SeedProduct {
  readonly slug: string;
  readonly es: { name: string; short: string; long: string };
  readonly en: { name: string; short: string; long: string };
  readonly variants: readonly SeedVariant[];
}

/**
 * A small but REPRESENTATIVE catalogue: one single-variant product and two
 * multi-variant ones. Variant count is the dimension most likely to break a UI
 * or a pricing assumption, so a seed where every product looks the same is a
 * seed that proves very little.
 *
 * Prices are integer minor units (cents) — the money rule end to end.
 */
const PRODUCTS: readonly SeedProduct[] = [
  {
    slug: "magnesium-bisglycinate",
    es: {
      name: "Bisglicinato de Magnesio",
      short: "Magnesio de alta absorción, 200 mg por dosis.",
      long: "Bisglicinato de magnesio totalmente quelado para una absorción superior y una tolerancia digestiva excelente. Cada lote se analiza por HPLC y el certificado de análisis acompaña a cada pedido.",
    },
    en: {
      name: "Magnesium Bisglycinate",
      short: "High-absorption magnesium, 200 mg per serving.",
      long: "Fully chelated magnesium bisglycinate for superior absorption and excellent digestive tolerance. Every batch is HPLC-tested and the certificate of analysis ships with each order.",
    },
    variants: [
      {
        sku: "NX-MAG-120",
        nameEs: "120 cápsulas",
        nameEn: "120 capsules",
        grossCents: 2495,
        stock: 140,
        weightGrams: 180,
      },
      {
        sku: "NX-MAG-240",
        nameEs: "240 cápsulas",
        nameEn: "240 capsules",
        grossCents: 4290,
        stock: 65,
        weightGrams: 330,
      },
    ],
  },
  {
    slug: "creatine-monohydrate",
    es: {
      name: "Creatina Monohidrato",
      short: "Creatina micronizada Creapure®, 5 g por dosis.",
      long: "Creatina monohidrato micronizada de grado farmacéutico. Sin aditivos, sin excipientes y sin sabor. Pureza verificada por LC-MS en cada lote.",
    },
    en: {
      name: "Creatine Monohydrate",
      short: "Micronised Creapure® creatine, 5 g per serving.",
      long: "Pharmaceutical-grade micronised creatine monohydrate. No additives, no excipients, unflavoured. Purity verified by LC-MS on every batch.",
    },
    variants: [
      {
        sku: "NX-CRE-300",
        nameEs: "300 g",
        nameEn: "300 g",
        grossCents: 1990,
        stock: 210,
        weightGrams: 360,
      },
      {
        sku: "NX-CRE-1000",
        nameEs: "1 kg",
        nameEn: "1 kg",
        grossCents: 4990,
        stock: 48,
        weightGrams: 1080,
      },
    ],
  },
  {
    slug: "omega-3-triglyceride",
    es: {
      name: "Omega-3 Triglicérido",
      short: "EPA/DHA en forma de triglicérido reesterificado.",
      long: "Aceite de pescado en forma de triglicérido reesterificado, con 750 mg de EPA y 500 mg de DHA por dosis. Destilado molecularmente y analizado para metales pesados.",
    },
    en: {
      name: "Omega-3 Triglyceride",
      short: "EPA/DHA in re-esterified triglyceride form.",
      long: "Fish oil in re-esterified triglyceride form, delivering 750 mg EPA and 500 mg DHA per serving. Molecularly distilled and heavy-metal tested.",
    },
    variants: [
      {
        sku: "NX-OM3-90",
        nameEs: "90 cápsulas blandas",
        nameEn: "90 softgels",
        grossCents: 3450,
        stock: 0, // Deliberately out of stock: exercises the sold-out UI path.
        weightGrams: 220,
      },
    ],
  },
];

async function seedTaxRates(): Promise<void> {
  // validFrom is part of the natural key, so it is pinned to a constant rather
  // than `now()` — otherwise every run would insert a new rate row and the
  // resolver would see a growing pile of overlapping rates.
  const validFrom = new Date("2020-01-01T00:00:00.000Z");

  for (const taxClass of [TaxClass.STANDARD, TaxClass.REDUCED, TaxClass.ZERO_RATED]) {
    const rateBps =
      taxClass === TaxClass.STANDARD
        ? ES_STANDARD_VAT_BPS
        : taxClass === TaxClass.REDUCED
          ? 1000
          : 0;

    await prisma.taxRate.upsert({
      where: {
        countryCode_taxClass_validFrom: { countryCode: "ES", taxClass, validFrom },
      },
      update: { rateBps },
      create: { countryCode: "ES", taxClass, rateBps, validFrom },
    });
  }
}

async function seedAccounts(): Promise<void> {
  // Cost parameters match .env.example's defaults so a seeded password verifies
  // at the same cost the application uses.
  const hasher = new ScryptPasswordHasher({ memoryKib: 19456, timeCost: 2 });

  const adminHash = await hasher.hash(ADMIN_PASSWORD);
  const customerHash = await hasher.hash(CUSTOMER_PASSWORD);

  await prisma.customer.upsert({
    where: { email: ADMIN_EMAIL },
    update: { role: Role.ADMIN },
    create: {
      email: ADMIN_EMAIL,
      passwordHash: adminHash,
      // Pre-verified: an unverified admin cannot complete a login, which would
      // make the seed produce an account that exists but cannot be used.
      emailVerifiedAt: new Date(),
      firstName: "Nexum",
      lastName: "Admin",
      role: Role.ADMIN,
      preferredLocale: Locale.es,
    },
  });

  await prisma.customer.upsert({
    where: { email: CUSTOMER_EMAIL },
    update: {},
    create: {
      email: CUSTOMER_EMAIL,
      passwordHash: customerHash,
      emailVerifiedAt: new Date(),
      firstName: "Ana",
      lastName: "García",
      role: Role.CUSTOMER,
      preferredLocale: Locale.es,
    },
  });
}

async function seedCatalog(): Promise<void> {
  for (const product of PRODUCTS) {
    const row = await prisma.product.upsert({
      where: { slug: product.slug },
      update: { status: ProductStatus.ACTIVE },
      create: {
        slug: product.slug,
        status: ProductStatus.ACTIVE,
        taxClass: TaxClass.STANDARD,
      },
    });

    for (const [locale, copy] of [
      [Locale.es, product.es],
      [Locale.en, product.en],
    ] as const) {
      await prisma.productTranslation.upsert({
        where: { productId_locale: { productId: row.id, locale } },
        update: {
          name: copy.name,
          shortDescription: copy.short,
          description: copy.long,
        },
        create: {
          productId: row.id,
          locale,
          name: copy.name,
          shortDescription: copy.short,
          description: copy.long,
        },
      });
    }

    for (const variant of product.variants) {
      const price = splitGross(variant.grossCents, ES_STANDARD_VAT_BPS);

      const variantRow = await prisma.productVariant.upsert({
        where: { sku: variant.sku },
        update: {
          priceNet: price.net,
          priceTax: price.tax,
          priceGross: price.gross,
        },
        create: {
          productId: row.id,
          sku: variant.sku,
          name: { es: variant.nameEs, en: variant.nameEn },
          options: { size: variant.nameEn },
          currency: "EUR",
          priceNet: price.net,
          priceTax: price.tax,
          priceGross: price.gross,
          taxRateBps: ES_STANDARD_VAT_BPS,
          weightGrams: variant.weightGrams,
          isActive: true,
        },
      });

      // `onHand` is set on CREATE only. Overwriting it on re-run would silently
      // undo any stock movement made since the last seed, which is the kind of
      // helpfulness that loses a real adjustment during testing.
      await prisma.inventoryItem.upsert({
        where: { variantId: variantRow.id },
        update: {},
        create: {
          variantId: variantRow.id,
          onHand: variant.stock,
          reserved: 0,
          lowStockThreshold: 10,
        },
      });
    }
  }
}

async function main(): Promise<void> {
  if (process.env["NODE_ENV"] === "production") {
    throw new Error(
      "Refusing to seed a production database: this script creates an administrator " +
        "with a password that is published in the repository.",
    );
  }

  await seedTaxRates();
  await seedAccounts();
  await seedCatalog();

  const products = await prisma.product.count();
  const variants = await prisma.productVariant.count();

  process.stdout.write(
    [
      "",
      "Seed complete.",
      `  products : ${String(products)}`,
      `  variants : ${String(variants)}`,
      "",
      "  Admin    : " + ADMIN_EMAIL + " / " + ADMIN_PASSWORD,
      "  Customer : " + CUSTOMER_EMAIL + " / " + CUSTOMER_PASSWORD,
      "",
      "  NOTE: the admin account has no TOTP enrolled. Spec §8 makes 2FA mandatory",
      "  for ADMIN, so /admin/* routes will refuse it until enrolment is completed",
      "  through the dashboard. That is deliberate, not a broken seed.",
      "",
    ].join("\n"),
  );
}

main()
  .catch((error: unknown) => {
    process.stderr.write(
      `\nSeed failed: ${error instanceof Error ? error.message : String(error)}\n`,
    );
    process.exitCode = 1;
  })
  .finally(() => {
    void prisma.$disconnect();
  });
