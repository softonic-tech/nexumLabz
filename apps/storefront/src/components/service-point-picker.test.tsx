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

  it("shows a skeleton while loading, then the points in ONE dropdown, not a page-long list", async () => {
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
    const select = await within(group).findByRole("combobox", { name: "Punto de recogida" });
    expect(screen.queryByTestId("service-point-skeleton")).not.toBeInTheDocument();
    expect(screen.queryByRole("radio")).not.toBeInTheDocument();

    // A disabled placeholder first, then one option per point: name · street · distance.
    const options = within(select).getAllByRole("option");
    expect(options.map((option) => option.textContent)).toEqual([
      esMessages.checkout.form.servicePoint.placeholder,
      "PAPELERIA PILI · CALLE DE LA BATALLA DE LEPANTO · 1,1 km",
      expect.stringMatching(/^urbanwash · CALLE DEL OBISPO LAPLANA 7/),
    ]);
    expect(select).toHaveValue("");
    // Nothing chosen yet: no detail card.
    expect(screen.queryByTestId("service-point-selected")).not.toBeInTheDocument();
  });

  it("shows the chosen point's address, hours and type under the dropdown", async () => {
    fetchServicePoints.mockResolvedValue({ status: "OK", points: [PILI, LOCKER] });
    render(picker({ selectedId: PILI.id }));

    expect(await screen.findByRole("combobox")).toHaveValue(PILI.id);
    const card = screen.getByTestId("service-point-selected");
    expect(within(card).getByText("PAPELERIA PILI")).toBeInTheDocument();
    expect(within(card).getByText("CALLE DE LA BATALLA DE LEPANTO")).toBeInTheDocument();
    expect(within(card).getByText("50002 ZARAGOZA")).toBeInTheDocument();
    expect(within(card).getByText("Lun–Vie 08:00–14:00, 17:00–20:30 · Sáb 08:00–14:00")).toBeInTheDocument();
    expect(within(card).getByText("Punto de recogida")).toBeInTheDocument();
  });

  it("renders in English with English days and decimal point", async () => {
    fetchServicePoints.mockResolvedValue({ status: "OK", points: [PILI] });
    render(picker({ selectedId: PILI.id }, "en"));

    expect(screen.getByRole("group", { name: "Pickup point" })).toBeInTheDocument();
    expect(await screen.findByText("Mon–Fri 08:00–14:00, 17:00–20:30 · Sat 08:00–14:00")).toBeInTheDocument();
    expect(screen.getByRole("option", { name: /1\.1 km/ })).toBeInTheDocument();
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

  it("reports the chosen point to the form", async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn<(point: ServicePoint) => void>();
    fetchServicePoints.mockResolvedValue({ status: "OK", points: [PILI, LOCKER] });
    render(picker({ onSelect }));

    await user.selectOptions(await screen.findByRole("combobox"), LOCKER.id);
    expect(onSelect).toHaveBeenLastCalledWith(LOCKER);

    await user.selectOptions(screen.getByRole("combobox"), PILI.id);
    expect(onSelect).toHaveBeenLastCalledWith(PILI);
  });

  it("shows the selected point as the dropdown's value, with its card", async () => {
    fetchServicePoints.mockResolvedValue({ status: "OK", points: [PILI, LOCKER] });
    render(picker({ selectedId: LOCKER.id }));

    expect(await screen.findByRole("combobox")).toHaveValue(LOCKER.id);
    const card = screen.getByTestId("service-point-selected");
    expect(within(card).getByText("CALLE DEL OBISPO LAPLANA 7")).toBeInTheDocument();
    expect(within(card).getByText("Taquilla")).toBeInTheDocument();
    expect(within(card).getByText("Lun–Dom 08:00–23:00")).toBeInTheDocument();
  });

  it("ADDRESS_NOT_FOUND asks to check the postcode", async () => {
    fetchServicePoints.mockResolvedValue({ status: "ADDRESS_NOT_FOUND", points: [] });
    render(picker());

    expect(
      await screen.findByText(esMessages.checkout.form.servicePoint.addressNotFound),
    ).toBeInTheDocument();
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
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

    expect(await screen.findByRole("option", { name: /PAPELERIA PILI/ })).toBeInTheDocument();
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
