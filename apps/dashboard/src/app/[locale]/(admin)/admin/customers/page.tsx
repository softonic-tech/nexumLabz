import { roleSchema, type CurrencyCode, type Locale, type Role } from "@nexum/contracts";
import { formatMoney, toMinor } from "@nexum/money";
import { Link } from "@/i18n/navigation";
import { createServerApiClient } from "@/lib/api/client";
import { createAdminHttp } from "@/lib/admin/http-adapter";
import { listCustomers } from "@/lib/admin/api";
import {
  Badge,
  EmptyState,
  ErrorState,
  PageHeader,
  TableShell,
  Td,
  Th,
} from "@/components/admin/primitives";

/**
 * The customer list.
 *
 * Note the `anonymised` filter. A customer who exercised GDPR Art. 17 erasure is
 * anonymised IN PLACE rather than deleted — their orders still have to exist for
 * tax and accounting — so they remain a row here with their identifying fields
 * stripped. Surfacing that as a visible state stops an operator concluding the
 * erasure silently failed.
 */
export default async function AdminCustomersPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { locale: rawLocale } = await params;
  const query = await searchParams;
  const locale = asLocale(rawLocale);

  const email = single(query["email"]);
  const role = asRole(single(query["role"]));
  const anonymised = asBooleanFilter(single(query["anonymised"]));
  const cursor = single(query["cursor"]);

  const http = createAdminHttp(await createServerApiClient());

  let page: Awaited<ReturnType<typeof listCustomers>>;
  try {
    page = await listCustomers(http, {
      ...(email === undefined ? {} : { email }),
      ...(role === undefined ? {} : { role }),
      ...(anonymised === undefined ? {} : { anonymised }),
      ...(cursor === undefined ? {} : { cursor }),
      limit: 25,
    });
  } catch (cause) {
    return (
      <>
        <PageHeader title="Customers" />
        <ErrorState
          title="Customers could not be loaded"
          message={cause instanceof Error ? cause.message : "The request failed."}
        />
      </>
    );
  }

  return (
    <>
      <PageHeader title="Customers" description="Registered accounts." />

      <form method="get" className="mb-6 flex flex-wrap items-end gap-3">
        <div>
          <label htmlFor="email" className="block text-xs font-medium text-zinc-600">
            Email contains
          </label>
          <input
            id="email"
            name="email"
            defaultValue={email ?? ""}
            className="mt-1 rounded border border-zinc-300 px-2 py-1.5 text-sm"
          />
        </div>

        <div>
          <label htmlFor="role" className="block text-xs font-medium text-zinc-600">
            Role
          </label>
          <select
            id="role"
            name="role"
            defaultValue={role ?? ""}
            className="mt-1 rounded border border-zinc-300 px-2 py-1.5 text-sm"
          >
            <option value="">All</option>
            {roleSchema.options.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="anonymised" className="block text-xs font-medium text-zinc-600">
            Erased
          </label>
          <select
            id="anonymised"
            name="anonymised"
            defaultValue={anonymised ?? ""}
            className="mt-1 rounded border border-zinc-300 px-2 py-1.5 text-sm"
          >
            <option value="">All</option>
            <option value="false">Active only</option>
            <option value="true">Erased only</option>
          </select>
        </div>

        <button
          type="submit"
          className="rounded border border-zinc-300 px-3 py-1.5 text-sm"
        >
          Apply
        </button>
      </form>

      {page.items.length === 0 ? (
        <EmptyState title="No customers match these filters." />
      ) : (
        <TableShell>
          <thead>
            <tr>
              <Th>Email</Th>
              <Th>Name</Th>
              <Th>Role</Th>
              <Th>Orders</Th>
              <Th>Lifetime value</Th>
              <Th>Last order</Th>
            </tr>
          </thead>
          <tbody>
            {page.items.map((customer) => (
              <tr key={customer.id}>
                <Td>
                  <Link
                    href={`/admin/customers/${customer.id}`}
                    className="underline"
                  >
                    {customer.email}
                  </Link>
                  {customer.anonymisedAt !== null && (
                    <span className="ml-2">
                      <Badge tone="warning">Erased</Badge>
                    </span>
                  )}
                  {customer.emailVerifiedAt === null && (
                    <span className="ml-2">
                      <Badge tone="neutral">Unverified</Badge>
                    </span>
                  )}
                </Td>
                <Td>
                  {[customer.firstName, customer.lastName]
                    .filter((part) => part !== null)
                    .join(" ") || "—"}
                </Td>
                <Td>
                  <Badge tone={customer.role === "CUSTOMER" ? "neutral" : "progress"}>
                    {customer.role}
                  </Badge>
                </Td>
                <Td numeric>{customer.orderCount}</Td>
                <Td numeric>
                  {formatMoney(
                    toMinor(customer.lifetimeValueMinor),
                    "EUR" as CurrencyCode,
                    locale,
                  )}
                </Td>
                <Td>{customer.lastOrderAt?.slice(0, 10) ?? "—"}</Td>
              </tr>
            ))}
          </tbody>
        </TableShell>
      )}

      {page.hasMore && page.nextCursor !== null && (
        <div className="mt-4">
          <Link
            href={buildPageHref({ email, role, anonymised, cursor: page.nextCursor })}
            className="rounded border border-zinc-300 px-3 py-1.5 text-sm"
          >
            Next page
          </Link>
        </div>
      )}
    </>
  );
}

function buildPageHref(state: {
  email: string | undefined;
  role: string | undefined;
  anonymised: string | undefined;
  cursor: string;
}): string {
  const params = new URLSearchParams();
  if (state.email !== undefined) params.set("email", state.email);
  if (state.role !== undefined) params.set("role", state.role);
  if (state.anonymised !== undefined) params.set("anonymised", state.anonymised);
  params.set("cursor", state.cursor);
  return `/admin/customers?${params.toString()}`;
}

function single(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value)) {
    return value[0];
  }
  return value === undefined || value.length === 0 ? undefined : value;
}

function asRole(value: string | undefined): Role | undefined {
  if (value === undefined) {
    return undefined;
  }
  const parsed = roleSchema.safeParse(value);
  return parsed.success ? parsed.data : undefined;
}

/**
 * The API takes this as the literal string "true" or "false", not a boolean.
 *
 * That is deliberate on its side: `z.coerce.boolean()` is a truthiness cast, so
 * the string "false" is non-empty and coerces to TRUE, inverting the filter. The
 * client must therefore not "helpfully" convert it to a boolean here.
 */
function asBooleanFilter(value: string | undefined): "true" | "false" | undefined {
  return value === "true" || value === "false" ? value : undefined;
}

function asLocale(value: string): Locale {
  return value === "en" ? "en" : "es";
}

export const dynamic = "force-dynamic";
