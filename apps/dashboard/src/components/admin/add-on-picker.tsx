"use client";

import { useMemo, useState } from "react";
import { useTranslations } from "next-intl";

import { TextField } from "@/components/ui/field";
import { Checkbox } from "@/components/ui/toggle";

/**
 * Choose which products THIS product's page offers as add-ons.
 *
 * ONLY UNLISTED PRODUCTS ARE CANDIDATES, and the caller filters them: an add-on
 * is a product marked "Solo como complemento", and offering a catalogue product
 * here would put it on two surfaces with no way to tell them apart.
 *
 * SELECTION ORDER IS THE VALUE. The array's position becomes the edge's
 * `sortOrder`, which is the operator's merchandising decision — so ticking a
 * box APPENDS rather than re-sorting into candidate order, and unticking
 * removes without disturbing the rest.
 *
 * Pure display: it takes the candidates and the selection and hands back a new
 * selection. It fetches nothing, which is what keeps it testable without a
 * network and keeps every admin request on the server side of the boundary.
 */

export interface AddOnCandidate {
  readonly id: string;
  readonly slug: string;
  /** Already resolved to the operator's locale by the caller. */
  readonly name: string;
  /**
   * DRAFT ADD-ONS ARE OFFERED BUT LABELLED.
   *
   * The storefront serves only ACTIVE products, so attaching a draft produces a
   * product page with no strip at all — and nothing anywhere says why. That is
   * how this was found. Hiding drafts would break a legitimate order of work
   * (attach the add-on, publish it after), so the honest fix is to let the
   * operator attach one and tell them what will happen.
   */
  readonly status?: "DRAFT" | "ACTIVE" | "ARCHIVED";
  /**
   * The first sellable variant's price, carried only so the PREVIEW's add-on
   * card can show one — the shop's card does, and a preview without it would
   * not be the mirror it claims to be. The picker itself never renders it.
   */
  readonly priceGross?: number | null;
  readonly currency?: string | null;
}

export interface AddOnPickerProps {
  readonly candidates: readonly AddOnCandidate[];
  readonly selected: readonly string[];
  readonly onChange: (ids: readonly string[]) => void;
}

export function AddOnPicker({ candidates, selected, onChange }: AddOnPickerProps) {
  const t = useTranslations("admin.productForm");
  const [filter, setFilter] = useState("");

  const shown = useMemo(() => {
    const needle = filter.trim().toLowerCase();
    if (needle === "") return candidates;
    return candidates.filter(
      (candidate) =>
        candidate.name.toLowerCase().includes(needle) ||
        candidate.slug.toLowerCase().includes(needle),
    );
  }, [candidates, filter]);

  if (candidates.length === 0) {
    return (
      <p className="text-[12px] text-[var(--label-secondary)]">{t("addOnsEmpty")}</p>
    );
  }

  function toggle(id: string, checked: boolean): void {
    onChange(
      checked ? [...selected, id] : selected.filter((candidate) => candidate !== id),
    );
  }

  return (
    <div className="grid gap-2">
      <TextField
        label={t("addOnsSearch")}
        name="add-on-filter"
        value={filter}
        onChange={setFilter}
      />
      <p className="text-[11px] text-[var(--label-secondary)]">
        {t("addOnsSelected", { count: selected.length })}
      </p>
      <ul className="grid max-h-[220px] gap-1 overflow-y-auto">
        {shown.map((candidate) => (
          <li key={candidate.id}>
            <Checkbox
              label={candidate.name}
              name={`add-on-${candidate.id}`}
              checked={selected.includes(candidate.id)}
              onChange={(checked) => toggle(candidate.id, checked)}
            />
            {candidate.status === "DRAFT" && (
              // Said beside the row rather than as a disabled state: the choice
              // is legitimate, the consequence is just not obvious.
              <p className="ms-6 text-[11px] text-[var(--label-tertiary)]">
                {t("addOnsDraft")}
              </p>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
