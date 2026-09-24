import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextIntlClientProvider } from "next-intl";
import { servicePointSchema, type ServicePoint } from "@nexum/contracts";
import esMessages from "../../messages/es.json";
import enMessages from "../../messages/en.json";

import type * as StorefrontApi from "@/lib/api";

const { fetchServicePoints } = vi.hoisted(() => ({
  fetchServicePoints:
    vi.fn<(...args: Parameters<typeof StorefrontApi.fetchServicePoints>) => Promise<unknown>>(),
}));

vi.mock("@/lib/api", () => ({ fetchServicePoints }));

import { ServicePointPicker } from "@/components/service-point-picker";

const RATE_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const OTHER_RATE_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

const split = [
  { from: "08:00", to: "14:00" },
  { from: "17:00", to: "20:30" },
];

/** PAPELERIA PILI and the urbanwash locker, from the real 50002 Zaragoza fixture. */
const PILI: ServicePoint = servicePointSchema.parse({
  id: "12188365",
  name: "PAPELERIA PILI",
  shopType: "servicepoint",
  street: "CALLE DE LA BATALLA DE LEPANTO",
  houseNumber: "",
  postalCode: "50002",
  city: "ZARAGOZA",
  countryCode: "ES",
  distanceMeters: 1089,
  openingHours: {
    monday: split,
    tuesday: split,
    wednesday: split,
    thursday: split,
    friday: split,
    saturday: [{ from: "08:00", to: "14:00" }],
    sunday: null,
  },
});

const everyDay = [{ from: "08:00", to: "23:00" }];
const LOCKER: ServicePoint = servicePointSchema.parse({
  id: "17865593",
  name: "urbanwash",
  shopType: "locker",
  street: "CALLE DEL OBISPO LAPLANA",
  houseNumber: "7",
  postalCode: "50002",
  city: "ZARAGOZA",
  countryCode: "ES",
  distanceMeters: 1411,
  openingHours: {
    monday: everyDay,
    tuesday: everyDay,
    wednesday: everyDay,
    thursday: everyDay,
    friday: everyDay,
    saturday: everyDay,
    sunday: everyDay,
  },
});

interface Props {
  rateId?: string;
  countryCode?: string;
  postalCode?: string;
  city?: string;
  selectedId?: string | null;
  onSelect?: (point: ServicePoint) => void;
}

function picker(props: Props = {}, locale: "es" | "en" = "es") {
  return (
    <NextIntlClientProvider locale={locale} messages={locale === "es" ? esMessages : enMessages}>
      <ServicePointPicker
        rateId={props.rateId ?? RATE_ID}
        countryCode={props.countryCode ?? "ES"}
        postalCode={props.postalCode ?? "50002"}
        city={props.city ?? ""}
        selectedId={props.selectedId ?? null}
        onSelect={props.onSelect ?? (() => undefined)}
      />
    </NextIntlClientProvider>
  );
}

beforeEach(() => {
  fetchServicePoints.mockReset();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("ServicePointPicker", () => {
  it("asks for a postcode — and fetches nothing — until there is one", async () => {
    render(picker({ postalCode: "  " }));

    expect(screen.getByText(esMessages.checkout.form.servicePoint.needPostcode)).toBeInTheDocument();
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(fetchServicePoints).not.toHaveBeenCalled();
  });

  it("shows a skeleton while loading, then the points in a labelled radio group", async () => {
    let resolve: (value: unknown) => void = () => undefined;
    fetchServicePoints.mockImplementation(
      () =>
        new Promise((r) => {
          resolve = r;
        }),
    );
    render(picker());

    expect(screen.getByTestId("service-point-skeleton")).toBeInTheDocument();
    await waitFor(() => expect(fetchServicePoints).toHaveBeenCalledTimes(1));
    resolve({ status: "OK", points: [PILI, LOCKER] });

    const group = await screen.findByRole("group", { name: "Punto de recogida" });
    expect(within(group).getByText(esMessages.checkout.form.servicePoint.helper)).toBeInTheDocument();
    expect(await within(group).findAllByRole("radio")).toHaveLength(2);
    expect(screen.queryByTestId("service-point-skeleton")).not.toBeInTheDocument();

    const first = within(group).getByRole("radio", { name: /PAPELERIA PILI/ }).closest("label");
    if (first === null) throw new Error("no label");
    expect(within(first).getByText("PAPELERIA PILI")).toBeInTheDocument();
    expect(within(first).getByText("CALLE DE LA BATALLA DE LEPANTO")).toBeInTheDocument();
    expect(within(first).getByText("50002 ZARAGOZA")).toBeInTheDocument();
    expect(
      within(first).getByText("Lun–Vie 08:00–14:00, 17:00–20:30 · Sáb 08:00–14:00"),
    ).toBeInTheDocument();
    expect(within(first).getByText("1,1 km")).toBeInTheDocument();
    expect(within(first).getByText("Punto de recogida")).toBeInTheDocument();

    const locker = within(group).getByRole("radio", { name: /urbanwash/ }).closest("label");
    if (locker === null) throw new Error("no label");
    expect(within(locker).getByText("CALLE DEL OBISPO LAPLANA 7")).toBeInTheDocument();
    expect(within(locker).getByText("Taquilla")).toBeInTheDocument();
    expect(within(locker).getByText("Lun–Dom 08:00–23:00")).toBeInTheDocument();
  });

  it("renders in English with English days and decimal point", async () => {
    fetchServicePoints.mockResolvedValue({ status: "OK", points: [PILI] });
    render(picker({}, "en"));

    expect(screen.getByRole("group", { name: "Pickup point" })).toBeInTheDocument();
    expect(
      await screen.findByText("Mon–Fri 08:00–14:00, 17:00–20:30 · Sat 08:00–14:00"),
    ).toBeInTheDocument();
    expect(screen.getByText("1.1 km")).toBeInTheDocument();
  });

  it("sends the rate, destination and (trimmed, nullable) city", async () => {
    fetchServicePoints.mockResolvedValue({ status: "NONE_NEARBY", points: [] });
    render(picker({ postalCode: " 50002 ", city: " Zaragoza " }));

    await waitFor(() => expect(fetchServicePoints).toHaveBeenCalledTimes(1));
    expect(fetchServicePoints.mock.calls[0]?.[0]).toEqual({
      rateId: RATE_ID,
      countryCode: "ES",
      postalCode: "50002",
      city: "Zaragoza",
    });
  });

  it("reports the chosen point to the form, by mouse and by keyboard", async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn<(point: ServicePoint) => void>();
    fetchServicePoints.mockResolvedValue({ status: "OK", points: [PILI, LOCKER] });
    render(picker({ onSelect }));

    await user.click(await screen.findByRole("radio", { name: /urbanwash/ }));
    expect(onSelect).toHaveBeenLastCalledWith(LOCKER);

    onSelect.mockClear();
    const pili = screen.getByRole("radio", { name: /PAPELERIA PILI/ });
    pili.focus();
    await user.keyboard(" ");
    expect(onSelect).toHaveBeenLastCalledWith(PILI);
  });

  it("marks the selected point as checked", async () => {
    fetchServicePoints.mockResolvedValue({ status: "OK", points: [PILI, LOCKER] });
    render(picker({ selectedId: LOCKER.id }));

    expect(await screen.findByRole("radio", { name: /urbanwash/ })).toBeChecked();
    expect(screen.getByRole("radio", { name: /PAPELERIA PILI/ })).not.toBeChecked();
  });

  it("ADDRESS_NOT_FOUND asks to check the postcode", async () => {
    fetchServicePoints.mockResolvedValue({ status: "ADDRESS_NOT_FOUND", points: [] });
    render(picker());

    expect(
      await screen.findByText(esMessages.checkout.form.servicePoint.addressNotFound),
    ).toBeInTheDocument();
    expect(screen.queryByRole("radio")).not.toBeInTheDocument();
  });

  it("NONE_NEARBY says so", async () => {
    fetchServicePoints.mockResolvedValue({ status: "NONE_NEARBY", points: [] });
    render(picker());

    expect(await screen.findByText(esMessages.checkout.form.servicePoint.noneNearby)).toBeInTheDocument();
  });

  it("UNAVAILABLE offers a retry that fetches again", async () => {
    const user = userEvent.setup();
    fetchServicePoints
      .mockResolvedValueOnce({ status: "UNAVAILABLE", points: [] })
      .mockResolvedValueOnce({ status: "OK", points: [PILI] });
    render(picker());

    expect(await screen.findByText(esMessages.checkout.form.servicePoint.unavailable)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: esMessages.checkout.form.servicePoint.retry }));

    expect(await screen.findByRole("radio", { name: /PAPELERIA PILI/ })).toBeInTheDocument();
    expect(fetchServicePoints).toHaveBeenCalledTimes(2);
  });

  it("a failed request (stale rate, network) is UNAVAILABLE, never a silent empty list", async () => {
    fetchServicePoints.mockRejectedValue(new Error("network"));
    render(picker());

    expect(await screen.findByText(esMessages.checkout.form.servicePoint.unavailable)).toBeInTheDocument();
  });

  it("debounces typing: one request for the settled postcode", async () => {
    fetchServicePoints.mockResolvedValue({ status: "NONE_NEARBY", points: [] });
    const { rerender } = render(picker({ postalCode: "5" }));
    rerender(picker({ postalCode: "500" }));
    rerender(picker({ postalCode: "50002" }));

    await waitFor(() => expect(fetchServicePoints).toHaveBeenCalledTimes(1));
    expect(fetchServicePoints.mock.calls[0]?.[0]).toMatchObject({ postalCode: "50002" });
  });

  it("reloads when the method changes", async () => {
    fetchServicePoints.mockResolvedValue({ status: "OK", points: [PILI] });
    const { rerender } = render(picker());
    await waitFor(() => expect(fetchServicePoints).toHaveBeenCalledTimes(1));

    rerender(picker({ rateId: OTHER_RATE_ID }));

    await waitFor(() => expect(fetchServicePoints).toHaveBeenCalledTimes(2));
    expect(fetchServicePoints.mock.calls[1]?.[0]).toMatchObject({ rateId: OTHER_RATE_ID });
  });
});
