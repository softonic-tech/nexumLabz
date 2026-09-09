import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { NextIntlClientProvider } from "next-intl";
import type { Address } from "@nexum/contracts";
import type { ApiResult } from "@/lib/api/errors";
import type { CreateAddressRequest, UpdateAddressRequest } from "@/lib/account";
import { AddressBook } from "./address-book";
import { buildAddress } from "@/lib/account/fixtures";
import esMessages from "../../../messages/es.json";

type AddressResult = ApiResult<Address>;
type DeleteResult = ApiResult<undefined>;

const okAddress = (address: Address): AddressResult => ({
  ok: true,
  status: 200,
  data: address,
});

const okDelete: DeleteResult = { ok: true, status: 204, data: undefined };

function renderBook(
  options: {
    addresses?: readonly Address[];
    onCreate?: (input: CreateAddressRequest) => Promise<AddressResult>;
    onUpdate?: (
      id: string,
      input: UpdateAddressRequest,
    ) => Promise<AddressResult>;
    onDelete?: (id: string) => Promise<DeleteResult>;
  } = {},
) {
  const addresses = options.addresses ?? [buildAddress()];
  // A distinct id: the default fixture's id already belongs to the address in
  // the list, and returning it from a CREATE would append a duplicate key —
  // modelling a server behaviour that cannot happen and hiding real key bugs
  // behind an expected warning.
  const onCreate =
    options.onCreate ??
    vi.fn(async () =>
      okAddress(buildAddress({ id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee" })),
    );
  const onUpdate = options.onUpdate ?? vi.fn(async () => okAddress(buildAddress()));
  const onDelete = options.onDelete ?? vi.fn(async () => okDelete);

  render(
    <NextIntlClientProvider locale="es" messages={esMessages}>
      <AddressBook
        addresses={addresses}
        onCreate={onCreate}
        onUpdate={onUpdate}
        onDelete={onDelete}
      />
    </NextIntlClientProvider>,
  );

  return { onCreate, onUpdate, onDelete };
}

describe("AddressBook", () => {
  it("shows an empty state with a create action when there are no addresses", () => {
    renderBook({ addresses: [] });

    expect(screen.getByText("No tienes direcciones guardadas")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Añadir dirección" })).toBeInTheDocument();
  });

  it("lists saved addresses with their type and default flag", () => {
    renderBook();

    expect(screen.getByText("Calle Mayor 12")).toBeInTheDocument();
    expect(screen.getByText("28013 Madrid")).toBeInTheDocument();
    expect(screen.getByText("Envío")).toBeInTheDocument();
    expect(screen.getByText("Predeterminada")).toBeInTheDocument();
  });

  describe("creating", () => {
    it("opens a blank form and defaults the country to ES", async () => {
      const user = userEvent.setup();
      renderBook();

      await user.click(screen.getByRole("button", { name: "Añadir dirección" }));

      const form = screen.getByRole("form", { name: "Nueva dirección" });
      expect(within(form).getByLabelText(/País/)).toHaveValue("ES");
      expect(within(form).getByLabelText(/^Dirección/)).toHaveValue("");
    });

    it("submits the new address with nulls for blank optional fields", async () => {
      const user = userEvent.setup();
      const { onCreate } = renderBook();

      await user.click(screen.getByRole("button", { name: "Añadir dirección" }));

      const form = screen.getByRole("form", { name: "Nueva dirección" });
      await user.type(within(form).getByLabelText(/^Nombre/), "Ana");
      await user.type(within(form).getByLabelText(/Apellidos/), "Lopez");
      await user.type(within(form).getByLabelText(/^Dirección/), "Gran Via 1");
      await user.type(within(form).getByLabelText(/Ciudad/), "Bilbao");
      await user.type(within(form).getByLabelText(/Código postal/), "48001");
      await user.click(within(form).getByRole("button", { name: "Guardar" }));

      await waitFor(() => {
        expect(onCreate).toHaveBeenCalledWith({
          type: "SHIPPING",
          firstName: "Ana",
          lastName: "Lopez",
          company: null,
          line1: "Gran Via 1",
          line2: null,
          city: "Bilbao",
          region: null,
          postalCode: "48001",
          countryCode: "ES",
          phone: null,
          isDefault: false,
        });
      });
    });

    it("uppercases the country code before sending it", async () => {
      const user = userEvent.setup();
      const { onCreate } = renderBook();

      await user.click(screen.getByRole("button", { name: "Añadir dirección" }));
      const form = screen.getByRole("form", { name: "Nueva dirección" });

      await user.type(within(form).getByLabelText(/^Nombre/), "Ana");
      await user.type(within(form).getByLabelText(/Apellidos/), "Lopez");
      await user.type(within(form).getByLabelText(/^Dirección/), "Gran Via 1");
      await user.type(within(form).getByLabelText(/Ciudad/), "Bilbao");
      await user.type(within(form).getByLabelText(/Código postal/), "48001");
      await user.clear(within(form).getByLabelText(/País/));
      await user.type(within(form).getByLabelText(/País/), "fr");
      await user.click(within(form).getByRole("button", { name: "Guardar" }));

      await waitFor(() => {
        expect(onCreate).toHaveBeenCalledWith(
          expect.objectContaining({ countryCode: "FR" }),
        );
      });
    });

    it("blocks submission when required fields are blank", async () => {
      const user = userEvent.setup();
      const { onCreate } = renderBook();

      await user.click(screen.getByRole("button", { name: "Añadir dirección" }));
      const form = screen.getByRole("form", { name: "Nueva dirección" });
      await user.click(within(form).getByRole("button", { name: "Guardar" }));

      expect(await within(form).findAllByText("Este campo es obligatorio.")).toHaveLength(
        5,
      );
      expect(onCreate).not.toHaveBeenCalled();
    });

    it("rejects a country code that is not two letters", async () => {
      const user = userEvent.setup();
      const { onCreate } = renderBook();

      await user.click(screen.getByRole("button", { name: "Añadir dirección" }));
      const form = screen.getByRole("form", { name: "Nueva dirección" });

      await user.type(within(form).getByLabelText(/^Nombre/), "Ana");
      await user.type(within(form).getByLabelText(/Apellidos/), "Lopez");
      await user.type(within(form).getByLabelText(/^Dirección/), "Gran Via 1");
      await user.type(within(form).getByLabelText(/Ciudad/), "Bilbao");
      await user.type(within(form).getByLabelText(/Código postal/), "48001");
      await user.clear(within(form).getByLabelText(/País/));
      await user.type(within(form).getByLabelText(/País/), "E");
      await user.click(within(form).getByRole("button", { name: "Guardar" }));

      expect(
        await within(form).findByText(/Usa un código de país de dos letras/),
      ).toBeInTheDocument();
      expect(onCreate).not.toHaveBeenCalled();
    });

    it("adds the new address to the list and confirms", async () => {
      const user = userEvent.setup();
      const created = buildAddress({
        id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
        line1: "Gran Via 1",
        city: "Bilbao",
        isDefault: false,
      });
      renderBook({ onCreate: vi.fn(async () => okAddress(created)) });

      await user.click(screen.getByRole("button", { name: "Añadir dirección" }));
      const form = screen.getByRole("form", { name: "Nueva dirección" });
      await user.type(within(form).getByLabelText(/^Nombre/), "Ana");
      await user.type(within(form).getByLabelText(/Apellidos/), "Lopez");
      await user.type(within(form).getByLabelText(/^Dirección/), "Gran Via 1");
      await user.type(within(form).getByLabelText(/Ciudad/), "Bilbao");
      await user.type(within(form).getByLabelText(/Código postal/), "48001");
      await user.click(within(form).getByRole("button", { name: "Guardar" }));

      expect(await screen.findByText("Dirección guardada.")).toBeInTheDocument();
      expect(screen.getByText("Gran Via 1")).toBeInTheDocument();
    });
  });

  describe("editing", () => {
    it("pre-fills the form with the selected address", async () => {
      const user = userEvent.setup();
      renderBook();

      await user.click(screen.getByRole("button", { name: "Editar" }));

      const form = screen.getByRole("form", { name: "Editar dirección" });
      expect(within(form).getByLabelText(/^Dirección/)).toHaveValue("Calle Mayor 12");
      expect(within(form).getByLabelText(/Ciudad/)).toHaveValue("Madrid");
    });

    it("passes the address id through to the update callback", async () => {
      const user = userEvent.setup();
      const { onUpdate } = renderBook();

      await user.click(screen.getByRole("button", { name: "Editar" }));
      const form = screen.getByRole("form", { name: "Editar dirección" });
      await user.click(within(form).getByRole("button", { name: "Guardar" }));

      await waitFor(() => {
        expect(onUpdate).toHaveBeenCalledWith(
          "55555555-5555-4555-8555-555555555555",
          expect.objectContaining({ city: "Madrid" }),
        );
      });
    });

    it("demotes the previous default of the same type when a new one is set", async () => {
      // The API applies this rule server-side, but the sibling change is
      // invisible in the single-address response — so the list would otherwise
      // show two "Predeterminada" badges until the next full reload.
      const user = userEvent.setup();
      const existingDefault = buildAddress({ isDefault: true });
      const other = buildAddress({
        id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
        line1: "Paseo de Gracia 5",
        city: "Barcelona",
        isDefault: false,
      });
      const promoted: Address = { ...other, isDefault: true };

      renderBook({
        addresses: [existingDefault, other],
        onUpdate: vi.fn(async () => okAddress(promoted)),
      });

      // Narrowed rather than asserted with `!`: under noUncheckedIndexedAccess
      // an index read is legitimately `T | undefined`, and a thrown message
      // beats a null-pointer failure inside userEvent if the fixture changes.
      const editButtons = screen.getAllByRole("button", { name: "Editar" });
      const secondEdit = editButtons[1];
      if (secondEdit === undefined) {
        throw new Error("expected an edit button for each of the two addresses");
      }
      await user.click(secondEdit);
      const form = screen.getByRole("form", { name: "Editar dirección" });
      await user.click(within(form).getByRole("button", { name: "Guardar" }));

      await waitFor(() => {
        expect(screen.getAllByText("Predeterminada")).toHaveLength(1);
      });
    });

    it("returns to the list without saving when cancelled", async () => {
      const user = userEvent.setup();
      const { onUpdate } = renderBook();

      await user.click(screen.getByRole("button", { name: "Editar" }));
      await user.click(screen.getByRole("button", { name: "Cancelar" }));

      expect(screen.getByText("Calle Mayor 12")).toBeInTheDocument();
      expect(onUpdate).not.toHaveBeenCalled();
    });
  });

  describe("deleting", () => {
    it("asks for confirmation before deleting anything", async () => {
      // A single-click destructive action sitting next to "Edit" is one mis-tap
      // from losing data the customer cannot recover.
      const user = userEvent.setup();
      const { onDelete } = renderBook();

      await user.click(screen.getByRole("button", { name: "Eliminar" }));

      expect(screen.getByText("¿Eliminar esta dirección?")).toBeInTheDocument();
      expect(onDelete).not.toHaveBeenCalled();
    });

    it("removes the address once confirmed", async () => {
      const user = userEvent.setup();
      const { onDelete } = renderBook();

      await user.click(screen.getByRole("button", { name: "Eliminar" }));
      await user.click(screen.getByRole("button", { name: "Sí, eliminar" }));

      await waitFor(() => {
        expect(onDelete).toHaveBeenCalledWith("55555555-5555-4555-8555-555555555555");
      });
      expect(await screen.findByText("Dirección eliminada.")).toBeInTheDocument();
      expect(screen.queryByText("Calle Mayor 12")).not.toBeInTheDocument();
    });

    it("abandons the delete when the confirmation is cancelled", async () => {
      const user = userEvent.setup();
      const { onDelete } = renderBook();

      await user.click(screen.getByRole("button", { name: "Eliminar" }));
      await user.click(screen.getByRole("button", { name: "Cancelar" }));

      expect(screen.queryByText("¿Eliminar esta dirección?")).not.toBeInTheDocument();
      expect(screen.getByText("Calle Mayor 12")).toBeInTheDocument();
      expect(onDelete).not.toHaveBeenCalled();
    });

    it("keeps the address listed and explains why when the delete fails", async () => {
      const user = userEvent.setup();
      renderBook({
        onDelete: vi.fn(
          async (): Promise<DeleteResult> => ({
            ok: false,
            status: 409,
            error: {
              code: "CONFLICT",
              message: "Address is used by a pending order",
              fields: null,
              reason: null,
              requestId: "req_del",
            },
          }),
        ),
      });

      await user.click(screen.getByRole("button", { name: "Eliminar" }));
      await user.click(screen.getByRole("button", { name: "Sí, eliminar" }));

      expect(await screen.findByRole("alert")).toHaveTextContent(
        "Address is used by a pending order",
      );
      expect(screen.getByText("Calle Mayor 12")).toBeInTheDocument();
    });
  });
});
