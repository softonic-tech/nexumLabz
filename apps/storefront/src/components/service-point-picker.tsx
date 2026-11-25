"use client";

import { useEffect, useMemo, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import type { ServicePoint, ServicePointShopType } from "@nexum/contracts";
import { fetchServicePoints } from "@/lib/api";
import { formatOpeningHours, type DayLabels } from "@/lib/shipping/opening-hours";

/**
 * The pickup-point list under a selected SERVICE_POINT shipping method
 * (Sendcloud spec §3.2, §6 — reference: "Point de retrait — choisissez votre
 * point relais pour valider la commande" with a radio list underneath).
 *
 * WHAT IT OWNS: loading the list — debounced on the destination, re-run when
 * the method changes, retried on demand. WHAT IT DOES NOT: the selection. The
 * checkout form holds that, because the form is what must refuse to submit
 * without a point and what must drop the point when the destination changes.
 *
 * The points come from OUR API, which resolves the rate's carrier and calls
 * Sendcloud with a key the browser never sees. Every status is rendered from
 * the catalogue — nothing the server sends is shown as prose except the point's
 * own name and address, which are data.
 *
 * A NATIVE DROPDOWN, not a list (client request, November 2026): a dozen
 * point cards took the whole page. Each option names the point, its street and
 * distance; the chosen point's full address, hours and type show underneath.
 * A native `<select>` keeps the phone's own picker and full keyboard support.
 */

/** Same debounce as the quote: `postalCode` and `city` are typed a character at a time. */
const LOAD_DEBOUNCE_MS = 400;

type LoadState =
  | { readonly kind: "idle" }
  | { readonly kind: "loading" }
  | { readonly kind: "ok"; readonly points: readonly ServicePoint[] }
  | { readonly kind: "addressNotFound" }
  | { readonly kind: "noneNearby" }
  | { readonly kind: "unavailable" };

interface ServicePointPickerProps {
  /** The selected SERVICE_POINT rate. The API resolves its carrier. */
  readonly rateId: string;
  readonly countryCode: string;
  readonly postalCode: string;
  readonly city: string;
  readonly selectedId: string | null;
  readonly onSelect: (point: ServicePoint) => void;
}

export function ServicePointPicker({
  rateId,
  countryCode,
  postalCode,
  city,
  selectedId,
  onSelect,
}: ServicePointPickerProps) {
  const t = useTranslations("checkout.form.servicePoint");
  const locale = useLocale();
  const [state, setState] = useState<LoadState>({ kind: "idle" });
  // Bumped by the retry button, so the same destination is fetched again.
  const [attempt, setAttempt] = useState(0);

  const trimmedPostcode = postalCode.trim();
  const trimmedCity = city.trim();

  useEffect(() => {
    if (countryCode === "" || trimmedPostcode === "") {
      setState({ kind: "idle" });
      return;
    }

    const controller = new AbortController();
    setState({ kind: "loading" });
    const timer = setTimeout(() => {
      void fetchServicePoints(
        {
          rateId,
          countryCode,
          postalCode: trimmedPostcode,
          city: trimmedCity === "" ? null : trimmedCity,
        },
        { signal: controller.signal },
      )
        .then((response) => {
          if (controller.signal.aborted) return;
          switch (response.status) {
            case "OK":
              setState(
                response.points.length === 0
                  ? { kind: "noneNearby" }
                  : { kind: "ok", points: response.points },
              );
              return;
            case "ADDRESS_NOT_FOUND":
              setState({ kind: "addressNotFound" });
              return;
            case "NONE_NEARBY":
              setState({ kind: "noneNearby" });
              return;
            case "UNAVAILABLE":
              setState({ kind: "unavailable" });
              return;
          }
        })
        .catch(() => {
          // A stale rate (404), a network failure or a drifted body: the
          // shopper can do the same thing about all of them — try again.
          if (controller.signal.aborted) return;
          setState({ kind: "unavailable" });
        });
    }, LOAD_DEBOUNCE_MS);

    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [rateId, countryCode, trimmedPostcode, trimmedCity, attempt]);

  const days: DayLabels = useMemo(
    () => ({
      monday: t("days.monday"),
      tuesday: t("days.tuesday"),
      wednesday: t("days.wednesday"),
      thursday: t("days.thursday"),
      friday: t("days.friday"),
      saturday: t("days.saturday"),
      sunday: t("days.sunday"),
    }),
    [t],
  );

  const kilometres = useMemo(
    () => new Intl.NumberFormat(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 }),
    [locale],
  );

  const shopTypeLabel: Record<ServicePointShopType, string> = {
    servicepoint: t("shopType.servicepoint"),
    locker: t("shopType.locker"),
    post_office: t("shopType.post_office"),
    other: t("shopType.other"),
  };

  const selected = state.kind === "ok" ? state.points.find((point) => point.id === selectedId) : undefined;
  const selectedHours = selected === undefined ? "" : formatOpeningHours(selected.openingHours, days);

  return (
    <fieldset
      className="mt-3 rounded border border-line bg-surface p-4"
      data-testid="service-point-picker"
      data-state={state.kind}
    >
      <legend className="px-1 text-sm font-semibold text-ink">{t("heading")}</legend>
      <p className="text-sm text-muted">{t("helper")}</p>

      <div role="status" aria-live="polite" className="mt-3 text-sm">
        {state.kind === "idle" && <p className="text-muted">{t("needPostcode")}</p>}
        {state.kind === "loading" && <span className="sr-only">{t("loading")}</span>}
        {state.kind === "addressNotFound" && <p className="text-warn">{t("addressNotFound")}</p>}
        {state.kind === "noneNearby" && <p className="text-warn">{t("noneNearby")}</p>}
        {state.kind === "unavailable" && (
          <div className="flex flex-wrap items-center gap-3">
            <p className="text-warn">{t("unavailable")}</p>
            <button
              type="button"
              onClick={() => setAttempt((value) => value + 1)}
              className="rounded border border-line bg-paper px-3 py-1.5 text-sm font-medium text-ink hover:border-accent focus:border-accent focus:outline-none"
            >
              {t("retry")}
            </button>
          </div>
        )}
      </div>

      {state.kind === "loading" && (
        <ul aria-hidden="true" className="mt-1 space-y-2" data-testid="service-point-skeleton">
          {[0, 1, 2].map((row) => (
            <li key={row} className="animate-pulse rounded border border-line bg-paper p-3">
              <div className="h-4 w-1/2 rounded bg-line" />
              <div className="mt-2 h-3 w-3/4 rounded bg-line" />
              <div className="mt-2 h-3 w-2/3 rounded bg-line" />
            </li>
          ))}
        </ul>
      )}

      {state.kind === "ok" && (
        <>
          <select
            aria-label={t("heading")}
            value={state.points.some((point) => point.id === selectedId) ? (selectedId ?? "") : ""}
            onChange={(event) => {
              const point = state.points.find((candidate) => candidate.id === event.target.value);
              if (point !== undefined) onSelect(point);
            }}
            className="mt-1 w-full rounded border border-line bg-paper px-4 py-3 text-sm text-ink focus:border-accent focus:outline-none"
          >
            <option value="" disabled>
              {t("placeholder")}
            </option>
            {state.points.map((point) => (
              <option key={point.id} value={point.id}>
                {[
                  point.name,
                  streetOf(point),
                  point.distanceMeters === null ? "" : t("distance", { km: kilometres.format(point.distanceMeters / 1000) }),
                ]
                  .filter((part) => part !== "")
                  .join(" · ")}
              </option>
            ))}
          </select>
          {selected !== undefined && (
            <div className="mt-3 rounded border border-accent bg-paper p-3 text-sm" data-testid="service-point-selected">
              <span className="font-semibold text-ink">{selected.name}</span>
              {streetOf(selected) !== "" && <span className="block text-muted">{streetOf(selected)}</span>}
              {localityOf(selected) !== "" && <span className="block text-muted">{localityOf(selected)}</span>}
              {selectedHours !== "" && <span className="mt-1 block text-xs text-muted2">{selectedHours}</span>}
              <span className="mt-2 inline-block rounded border border-line px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-widest text-muted2">
                {shopTypeLabel[selected.shopType]}
              </span>
            </div>
          )}
        </>
      )}
    </fieldset>
  );
}

function streetOf(point: ServicePoint): string {
  return [point.street, point.houseNumber].filter((part) => part.trim() !== "").join(" ");
}

function localityOf(point: ServicePoint): string {
  return [point.postalCode, point.city].filter((part) => part.trim() !== "").join(" ");
}
