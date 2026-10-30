"use client";

import { useState, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import {
  SHIPPING_HOUSE_NUMBER_MAX,
  adminUpdateShippingAddressSchema,
  type AddressFields,
  type AdminUpdateShippingAddress,
} from "@nexum/contracts";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { TextField } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { useToast } from "@/components/ui/toast";
import { useRouter } from "@/i18n/navigation";
import type { ActionResult } from "@/lib/admin/actions";
import { updateOrderShippingAddressAction } from "@/lib/admin/actions";

import { reasonKey } from "./order-status-control";

type FieldName = keyof AdminUpdateShippingAddress;

/** The form's own state: every field as typed, blank meaning "none" for the optional ones. */
type FormValues = Record<FieldName, string>;

/** Form order — also the order the before/after timeline event lists changes in. */
const FIELDS: readonly {
  readonly name: FieldName;
  readonly optional?: true;
  readonly maxLength: number;
  readonly mono?: true;
}[] = [
  { name: "firstName", maxLength: 80 },
  { name: "lastName", maxLength: 80 },
  { name: "company", optional: true, maxLength: 120 },
  { name: "line1", maxLength: 200 },
  { name: "houseNumber", maxLength: SHIPPING_HOUSE_NUMBER_MAX, mono: true },
  { name: "line2", optional: true, maxLength: 200 },
  { name: "postalCode", maxLength: 20, mono: true },
  { name: "city", maxLength: 120 },
  { name: "region", optional: true, maxLength: 120 },
  { name: "phone", maxLength: 20, mono: true },
];

const FIELD_NAMES = new Set<string>(FIELDS.map((field) => field.name));

function isFieldName(value: unknown): value is FieldName {
  return typeof value === "string" && FIELD_NAMES.has(value);
}

export interface OrderShippingAddressProps {
  readonly orderNumber: string;
  readonly address: AddressFields;
  readonly houseNumber: string | null;
  /** `canEditShippingAddress(order)` — computed by the page, which holds the whole order. */
  readonly editable: boolean;
  /** The newest Sendcloud label was refused — say what to do about it. */
  readonly labelFailed: boolean;
  /** The server action, injectable for tests. */
  readonly onSave?: (
    orderNumber: string,
    body: AdminUpdateShippingAddress,
  ) => Promise<ActionResult<null>>;
}

/**
 * The order's shipping recipient, and the way to CORRECT it before a label is
 * bought — the fix for a label Sendcloud refused over the address ("house
 * number has at most 8 characters", a missing phone, a typo'd street). After
 * saving, the shipment card's retry buys the label from the corrected order.
 *
 * Validated against the contract's own schema before the round trip, so the
 * operator meets the 8-character house number HERE, in their language, rather
 * than as a second Sendcloud refusal. The API applies the same schema again.
 *
 * The country is shown, never edited: VAT and the shipping rate were priced
 * from it.
 */
export function OrderShippingAddress({
  orderNumber,
  address,
  houseNumber,
  editable,
  labelFailed,
  onSave = updateOrderShippingAddressAction,
}: OrderShippingAddressProps) {
  const t = useTranslations("admin.orderDetail");
  const tEdit = useTranslations("admin.orderDetail.shippingEdit");
  const tRoot = useTranslations();
  const toast = useToast();
  const router = useRouter();

  const [editing, setEditing] = useState(false);
  const [values, setValues] = useState<FormValues>(() => initialValues(address, houseNumber));
  const [errors, setErrors] = useState<Partial<Record<FieldName, string>>>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  function startEditing(): void {
    // From the order as it is NOW, not as the form was left last time.
    setValues(initialValues(address, houseNumber));
    setErrors({});
    setFailure(null);
    setEditing(true);
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setFailure(null);

    const parsed = adminUpdateShippingAddressSchema.safeParse(toBody(values));
    if (!parsed.success) {
      const next: Partial<Record<FieldName, string>> = {};
      for (const issue of parsed.error.issues) {
        const [field] = issue.path;
        if (isFieldName(field) && next[field] === undefined) {
          next[field] = fieldError(field, issue.code, values[field]);
        }
      }
      setErrors(next);
      return;
    }
    setErrors({});

    setSaving(true);
    try {
      const result = await onSave(orderNumber, parsed.data);
      if (!result.ok) {
        setFailure(tRoot(reasonKey(result.code)));
        return;
      }
      setEditing(false);
      toast.show({ tone: "success", message: tEdit("saved") });
      router.refresh();
    } finally {
      setSaving(false);
    }
  }

  function fieldError(field: FieldName, code: string, value: string): string {
    if (value.trim() === "") {
      return tEdit("errors.required");
    }
    if (field === "houseNumber") {
      return tEdit("errors.houseNumberTooLong", { max: SHIPPING_HOUSE_NUMBER_MAX });
    }
    if (field === "phone") {
      return tEdit("errors.phone");
    }
    return code === "too_big" ? tEdit("errors.tooLong") : tEdit("errors.required");
  }

  return (
    <Card
      title={t("shippingAddress")}
      titleId="order-shipping-address"
      titleAs="h2"
      {...(editable && !editing
        ? {
            action: (
              <Button variant="plain" onClick={startEditing}>
                {tEdit("edit")}
              </Button>
            ),
          }
        : {})}
    >
      {editable && labelFailed && !editing ? (
        <Notice tone="warning" placement="inline" className="mb-3">
          {tEdit("labelFailedHint")}
        </Notice>
      ) : null}

      {editing ? (
        <form
          noValidate
          aria-label={tEdit("formLabel")}
          className="grid gap-3"
          onSubmit={(event) => {
            void onSubmit(event);
          }}
        >
          <div className="grid gap-3 sm:grid-cols-2">
            {FIELDS.map((field) => (
              <TextField
                key={field.name}
                name={field.name}
                label={
                  field.optional === true
                    ? `${tEdit(`fields.${field.name}`)} (${tEdit("optional")})`
                    : tEdit(`fields.${field.name}`)
                }
                value={values[field.name]}
                onChange={(value) => {
                  setValues((current) => ({ ...current, [field.name]: value }));
                }}
                required={field.optional !== true}
                maxLength={field.maxLength}
                {...(field.name === "phone" ? { type: "tel" as const, inputMode: "tel" as const } : {})}
                {...(field.mono === true ? { mono: true } : {})}
                {...(field.name === "houseNumber"
                  ? { hint: tEdit("houseNumberHint", { max: SHIPPING_HOUSE_NUMBER_MAX }) }
                  : {})}
                {...(errors[field.name] === undefined ? {} : { error: errors[field.name] })}
              />
            ))}
          </div>

          <p className="m-0 text-[12px] text-[var(--label-secondary)]">
            {tEdit("countryLocked", { country: address.countryCode })}
          </p>

          {failure === null ? null : (
            <Notice tone="danger" placement="inline">
              {failure}
            </Notice>
          )}

          <div className="flex flex-wrap justify-end gap-2">
            <Button
              onClick={() => {
                setEditing(false);
              }}
              disabled={saving}
            >
              {tEdit("cancel")}
            </Button>
            <Button type="submit" variant="prominent" pending={saving} pendingLabel={tEdit("saving")}>
              {tEdit("save")}
            </Button>
          </div>
        </form>
      ) : (
        <address className="text-[13px] leading-[1.45] not-italic text-[var(--label)]">
          {address.firstName} {address.lastName}
          {address.company === null ? null : (
            <>
              <br />
              {address.company}
            </>
          )}
          <br />
          {address.line1}
          {address.line2 === null ? null : (
            <>
              <br />
              {address.line2}
            </>
          )}
          <br />
          {address.postalCode} {address.city}
          {address.region === null ? "" : `, ${address.region}`}
          <br />
          {address.countryCode}
          <dl className="m-0 mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[12px]">
            <dt className="text-[var(--label-secondary)]">{tEdit("fields.houseNumber")}</dt>
            <dd className="m-0 font-mono" data-testid="shipping-house-number">
              {houseNumber ?? "—"}
            </dd>
            <dt className="text-[var(--label-secondary)]">{tEdit("fields.phone")}</dt>
            <dd className="m-0 font-mono">{address.phone ?? "—"}</dd>
          </dl>
        </address>
      )}
    </Card>
  );
}

function initialValues(address: AddressFields, houseNumber: string | null): FormValues {
  return {
    firstName: address.firstName,
    lastName: address.lastName,
    company: address.company ?? "",
    line1: address.line1,
    houseNumber: houseNumber ?? "",
    line2: address.line2 ?? "",
    postalCode: address.postalCode,
    city: address.city,
    region: address.region ?? "",
    phone: address.phone ?? "",
  };
}

/** Blank optional fields are `null` on the wire — "none", not an empty string. */
function toBody(values: FormValues): Record<FieldName, string | null> {
  const blankIsNull = (value: string): string | null => (value.trim() === "" ? null : value.trim());
  return {
    firstName: values.firstName.trim(),
    lastName: values.lastName.trim(),
    company: blankIsNull(values.company),
    line1: values.line1.trim(),
    houseNumber: values.houseNumber.trim(),
    line2: blankIsNull(values.line2),
    postalCode: values.postalCode.trim(),
    city: values.city.trim(),
    region: blankIsNull(values.region),
    phone: values.phone.trim(),
  };
}
