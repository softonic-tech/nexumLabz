import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import type { ReactNode } from "react";
import { toMinor, type CurrencyCode, type Product } from "@nexum/contracts";

import type { ActionResult } from "@/lib/admin/actions";
import type { ProductCopy } from "@/lib/admin/translate-copy";
import esMessages from "../../../messages/es.json";
import enMessages from "../../../messages/en.json";

/**
 * The translation wiring, from the button to the action and back.
 *
 * WHAT IS ACTUALLY UNDER TEST: that a closed failure reason becomes the right
 * sentence in the operator's own language, and that a deployment with no vendor
 * key degrades to a disabled button beside an explanation rather than to a form
 * that cannot be used. The vendor's own English must never appear.
 */

const translateProductCopyAction =
  vi.fn<(input: unknown) => Promise<ActionResult<ProductCopy>>>();

vi.mock("@/lib/admin/actions", () => ({
  translateProductCopyAction: (input: unknown) => translateProductCopyAction(input),
  createProductAction: vi.fn(),
  updateProductAction: vi.fn(),
  deleteProductAction: vi.fn(),
  publishProductAction: vi.fn(),
  unpublishProductAction: vi.fn(),
  createMediaUploadUrlAction: vi.fn(),
  addProductMediaAction: vi.fn(),
}));

vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  Link: ({ href, children }: { href: string; children: ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));

const { ProductEditor, TRANSLATE_REASON_KEYS } = await import("./product-editor");

const EUR = "EUR" as CurrencyCode;
const ISO = "2026-07-20T10:00:00.000Z";
const form = esMessages.admin.productForm;
const ENGLISH = /English/;

/** The vendor's own prose, of the kind the API logs and never forwards. */
const VENDOR_ENGLISH = "DeepL responded 456: quota exceeded for this billing period.";

function buildProduct(): Product {
  return {
    id: "22222222-2222-4222-8222-222222222222",
    slug: "bpc-157",
    status: "ACTIVE",
    taxClass: "STANDARD",
    translations: [
      { locale: "es", name: "BPC-157", shortDescription: "Péptido", description: "Descripción" },
    ],
    variants: [
      {
        id: "11111111-1111-4111-8111-111111111111",
        productId: "22222222-2222-4222-8222-222222222222",
        sku: "NX-BPC-10",
        name: { es: "10 mg", en: "10 mg" },
        options: {},
        price: {
          currency: EUR,
          net: toMinor(4132),
          tax: toMinor(867),
          gross: toMinor(4999),
          compareAtGross: null,
          taxRateBps: 2100,
        },
        weightGrams: 20,
        inventory: {
          variantId: "11111111-1111-4111-8111-111111111111",
          onHand: 12,
          reserved: 2,
          available: 10,
          lowStockThreshold: 5,
          allowBackorder: false,
        },
        batch: null,
        isActive: true,
        version: 3,
      },
    ],
    media: [],
    categories: [],
    restrictedCountries: [],
    createdAt: ISO,
    updatedAt: ISO,
    deletedAt: null,
  };
}

function renderEditor() {
  return render(
    <NextIntlClientProvider locale="es" messages={esMessages}>
      <ProductEditor product={buildProduct()} currency={EUR} />
    </NextIntlClientProvider>,
  );
}

/** Switch to the empty English copy and press translate. */
async function pressTranslate(user: ReturnType<typeof userEvent.setup>): Promise<void> {
  await user.click(screen.getByRole("radio", { name: ENGLISH }));
  await user.click(
    screen.getByRole("button", { name: form.translate.replace("{language}", "Español") }),
  );
}

beforeEach(() => {
  // Braced: an arrow body returning the mock would register it as a teardown
  // callback, and Vitest would invoke it again after every test.
  translateProductCopyAction.mockReset();
});

describe("TRANSLATE_REASON_KEYS", () => {
  it("names a real message in BOTH catalogues for every reason", () => {
    // The map is total over the union by construction — the compiler enforces
    // that. What it cannot see is whether the key it names exists: next-intl
    // answers a missing one by printing the key path at an operator.
    const es: Readonly<Record<string, string>> = form.translateErrors;
    const en: Readonly<Record<string, string>> = enMessages.admin.productForm.translateErrors;

    for (const [reason, key] of Object.entries(TRANSLATE_REASON_KEYS)) {
      // The map addresses one namespace, so the leaf is the part after the dot.
      expect(key, reason).toBe(`translateErrors.${reason}`);
      expect(typeof es[reason], `es: ${reason}`).toBe("string");
      // The compiler catches an es-only key; an EN-only one is caught here.
      expect(typeof en[reason], `en: ${reason}`).toBe("string");
    }
  });

  it("gives each reason its own sentence, because each needs a different response", () => {
    // "No key configured" is permanent, "rate limited" is over in seconds and
    // "quota spent" is neither — and all three arrive as one coarse CONFLICT.
    const sentences = Object.values(form.translateErrors);
    expect(new Set(sentences).size).toBe(sentences.length);
  });
});

describe("ProductEditor translation", () => {
  it("fills the form from the action and saves nothing", async () => {
    const user = userEvent.setup();
    translateProductCopyAction.mockResolvedValue({
      ok: true,
      data: { name: "BPC-157", shortDescription: "Peptide", description: "Description" },
    });

    renderEditor();
    await pressTranslate(user);

    await waitFor(() =>
      expect(screen.getByLabelText(form.nameLabel)).toHaveValue("BPC-157"),
    );
    // The request states its direction rather than leaving the action to infer
    // it: English is on screen, so Spanish is the source.
    expect(translateProductCopyAction).toHaveBeenCalledWith({
      from: "es",
      to: "en",
      copy: {
        name: "BPC-157",
        shortDescription: "Péptido",
        description: "Descripción",
      },
    });
    // PREFILLED, NOT SAVED, and marked as nobody's work yet.
    expect(screen.getByText(form.machineTranslated)).toBeInTheDocument();
  });

  it("translates the reason into the operator's language, never the vendor's", async () => {
    const user = userEvent.setup();
    translateProductCopyAction.mockResolvedValue({
      ok: false,
      code: "CONFLICT",
      reason: "QUOTA_EXCEEDED",
      message: VENDOR_ENGLISH,
    });

    renderEditor();
    await pressTranslate(user);

    expect(
      await screen.findByText(form.translateErrors.QUOTA_EXCEEDED),
    ).toBeInTheDocument();
    expect(screen.queryByText(VENDOR_ENGLISH)).toBeNull();
    // The coarse code's sentence would have said "conflicts with the current
    // state", which tells an operator nothing about a spent allowance.
    expect(screen.queryByText(esMessages.errors.CONFLICT)).toBeNull();
  });

  it("falls back to the coarse code when the reason is one it does not know", async () => {
    const user = userEvent.setup();
    translateProductCopyAction.mockResolvedValue({
      ok: false,
      code: "UNAUTHENTICATED",
      reason: "VENDOR_ON_FIRE",
      message: VENDOR_ENGLISH,
    });

    renderEditor();
    await pressTranslate(user);

    // A dashboard older than its API still says something true.
    expect(await screen.findByText(esMessages.errors.UNAUTHENTICATED)).toBeInTheDocument();
    expect(screen.queryByText(VENDOR_ENGLISH)).toBeNull();
  });

  it("disables translation for the rest of the page once the key is missing", async () => {
    const user = userEvent.setup();
    translateProductCopyAction.mockResolvedValue({
      ok: false,
      code: "CONFLICT",
      reason: "NOT_CONFIGURED",
      message: "No DEEPL_API_KEY is configured.",
    });

    renderEditor();
    await pressTranslate(user);

    expect(
      await screen.findByText(form.translateErrors.NOT_CONFIGURED),
    ).toBeInTheDocument();
    // No retry can fix it while this page is open, so the affordance stands
    // down instead of failing identically on every press.
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: form.translate.replace("{language}", "Español") }),
      ).toBeDisabled(),
    );
    // DEGRADED, NOT BROKEN: saving still works, and the copy fields still take
    // typing.
    expect(screen.getByRole("button", { name: form.submitSave })).toBeEnabled();
    await user.type(screen.getByLabelText(form.nameLabel), "Hand-written");
    expect(screen.getByLabelText(form.nameLabel)).toHaveValue("Hand-written");
  });
});
