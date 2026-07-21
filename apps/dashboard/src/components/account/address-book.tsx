"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import type { Address } from "@nexum/contracts";
import type { ApiError, ApiResult } from "@/lib/api/errors";
import type { CreateAddressRequest, UpdateAddressRequest } from "@/lib/account";
import { AddressForm } from "./address-form";
import { AddressBlock } from "./order-detail";
import { EmptyState, ErrorState, SuccessNotice } from "./states";

/**
 * The address book: list, create, edit, delete.
 *
 * State lives here rather than in the page so the whole interaction — including
 * the delete confirmation — is exercisable in a component test without a router
 * or a live API. The page's only job is to supply the initial list and wire the
 * four callbacks to the typed account API.
 */

export interface AddressBookProps {
  readonly addresses: readonly Address[];
  readonly onCreate: (input: CreateAddressRequest) => Promise<ApiResult<Address>>;
  readonly onUpdate: (
    addressId: string,
    input: UpdateAddressRequest,
  ) => Promise<ApiResult<Address>>;
  readonly onDelete: (addressId: string) => Promise<ApiResult<undefined>>;
}

type Mode =
  | { readonly kind: "idle" }
  | { readonly kind: "creating" }
  | { readonly kind: "editing"; readonly address: Address };

export function AddressBook({
  addresses: initialAddresses,
  onCreate,
  onUpdate,
  onDelete,
}: AddressBookProps) {
  const t = useTranslations("account.addresses");
  const tCommon = useTranslations("account.common");

  const [addresses, setAddresses] = useState<readonly Address[]>(initialAddresses);
  const [mode, setMode] = useState<Mode>({ kind: "idle" });
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<ApiError | null>(null);

  /**
   * Replace the whole list from the server's answer where possible.
   *
   * Setting an address as default DEMOTES whichever one held the flag before,
   * and that sibling change is invisible in the single-address response. Rather
   * than guess, the list is patched locally and the flag is cleared on the
   * others — the same rule the API applies.
   */
  function applyDefaultRule(next: readonly Address[], saved: Address): Address[] {
    return next.map((address) =>
      saved.isDefault && address.id !== saved.id && address.type === saved.type
        ? { ...address, isDefault: false }
        : address,
    );
  }

  async function handleCreate(input: CreateAddressRequest): Promise<ApiResult<Address>> {
    const result = await onCreate(input);
    if (result.ok) {
      setAddresses((current) => applyDefaultRule([...current, result.data], result.data));
      setMode({ kind: "idle" });
      setNotice(t("saved"));
      setError(null);
    }
    return result;
  }

  async function handleUpdate(
    addressId: string,
    input: UpdateAddressRequest,
  ): Promise<ApiResult<Address>> {
    const result = await onUpdate(addressId, input);
    if (result.ok) {
      const saved = result.data;
      setAddresses((current) =>
        applyDefaultRule(
          current.map((address) => (address.id === saved.id ? saved : address)),
          saved,
        ),
      );
      setMode({ kind: "idle" });
      setNotice(t("saved"));
      setError(null);
    }
    return result;
  }

  async function handleDelete(addressId: string): Promise<void> {
    setDeletingId(addressId);
    setError(null);

    const result = await onDelete(addressId);

    if (result.ok) {
      setAddresses((current) => current.filter((address) => address.id !== addressId));
      setNotice(t("removed"));
    } else {
      setError(result.error);
    }

    setDeletingId(null);
    setPendingDeleteId(null);
  }

  if (mode.kind === "creating") {
    return (
      <AddressForm onSubmit={handleCreate} onCancel={() => setMode({ kind: "idle" })} />
    );
  }

  if (mode.kind === "editing") {
    const editing = mode.address;
    return (
      <AddressForm
        address={editing}
        onSubmit={(input) => handleUpdate(editing.id, input)}
        onCancel={() => setMode({ kind: "idle" })}
      />
    );
  }

  return (
    <div className="space-y-5">
      {notice === null ? null : <SuccessNotice message={notice} />}
      {error === null ? null : <ErrorState error={error} />}

      {addresses.length === 0 ? (
        <EmptyState
          title={t("emptyTitle")}
          body={t("emptyBody")}
          action={
            <button
              type="button"
              onClick={() => setMode({ kind: "creating" })}
              className="btn btn--primary btn--sm"
            >
              {t("add")}
            </button>
          }
        />
      ) : (
        <>
          <ul className="grid gap-4 sm:grid-cols-2">
            {addresses.map((address) => (
              <li
                key={address.id}
                className="rounded-lg border border-line p-4"
                aria-label={`${address.line1}, ${address.city}`}
              >
                <div className="mb-2 flex flex-wrap items-center gap-2">
                  <span className="text-xs font-medium uppercase tracking-wide text-muted2">
                    {address.type === "SHIPPING" ? t("typeShipping") : t("typeBilling")}
                  </span>
                  {address.isDefault ? (
                    <span className="inline-flex items-center rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-xs font-medium text-accent-ink ring-1 ring-inset ring-[rgba(43,47,217,0.22)]">
                      {t("default")}
                    </span>
                  ) : null}
                </div>

                <AddressBlock address={address} />

                {pendingDeleteId === address.id ? (
                  // Two-step delete. A single-click destructive action next to
                  // "Edit" is a mis-tap away from losing data the customer
                  // cannot recover.
                  <div className="mt-3 rounded-[var(--radius-sm)] bg-[rgba(194,68,47,0.07)] p-3">
                    <p className="text-sm font-medium text-warn">
                      {t("confirmDelete")}
                    </p>
                    <p className="mt-0.5 text-xs text-muted">
                      {t("confirmDeleteBody")}
                    </p>
                    <div className="mt-2.5 flex gap-2">
                      <button
                        type="button"
                        onClick={() => void handleDelete(address.id)}
                        disabled={deletingId === address.id}
                        className="btn btn--sm bg-warn text-white"
                      >
                        {deletingId === address.id
                          ? t("deleting")
                          : t("confirmDeleteAction")}
                      </button>
                      <button
                        type="button"
                        onClick={() => setPendingDeleteId(null)}
                        disabled={deletingId === address.id}
                        className="rounded-md border border-line bg-white px-3 py-1.5 text-xs font-medium text-ink2 hover:bg-surface"
                      >
                        {tCommon("cancel")}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="mt-3 flex gap-3 text-sm">
                    <button
                      type="button"
                      onClick={() => setMode({ kind: "editing", address })}
                      className="font-medium text-accent-ink underline-offset-2 hover:underline"
                    >
                      {t("edit")}
                    </button>
                    <button
                      type="button"
                      onClick={() => setPendingDeleteId(address.id)}
                      className="font-medium text-warn underline-offset-2 hover:underline"
                    >
                      {t("delete")}
                    </button>
                  </div>
                )}
              </li>
            ))}
          </ul>

          <button
            type="button"
            onClick={() => setMode({ kind: "creating" })}
            className="btn btn--primary btn--sm"
          >
            {t("add")}
          </button>
        </>
      )}
    </div>
  );
}
