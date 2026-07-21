import {
  PROVIDER_SYNC_LABEL,
  PROVIDER_SYNC_TONE,
  isSyncActionable,
  type ProductSyncStatus,
} from "@/lib/admin/provider-sync";
import { Badge } from "./primitives";

export interface ProviderSyncBadgeProps {
  readonly status: ProductSyncStatus;
}

/**
 * Per-product catalog sync indicator.
 *
 * Reads the resolved state rather than "does a provider id exist", because those
 * are different questions and the difference is the whole point of the badge:
 * a product can hold a stale `providerProductId` from last week while today's
 * price change sits dead in the DLQ. An id-presence indicator renders that as
 * synced, which is exactly backwards. See lib/admin/provider-sync.ts.
 *
 * The failure reason is surfaced in the tooltip rather than hidden. An operator
 * looking at a red badge with no explanation retries blindly, which is how a
 * poison message gets replayed forty times.
 */
export function ProviderSyncBadge({ status }: ProviderSyncBadgeProps) {
  const label = PROVIDER_SYNC_LABEL[status.state];
  const tone = PROVIDER_SYNC_TONE[status.state];

  const detail = buildDetail(status);

  return (
    <span className="inline-flex items-center gap-1.5">
      <Badge tone={tone} {...(detail === null ? {} : { title: detail })}>
        {label}
        {status.state === "FAILED" && status.deadCount > 0 && (
          <span className="font-mono">({status.deadCount})</span>
        )}
      </Badge>
      {isSyncActionable(status.state) && (
        <span className="sr-only">
          Requires attention: replay this product&apos;s sync from the jobs page.
        </span>
      )}
    </span>
  );
}

function buildDetail(status: ProductSyncStatus): string | null {
  if (status.state === "FAILED") {
    return status.lastError ?? "The catalog sync failed and is in the dead-letter queue.";
  }

  if (status.state === "PENDING") {
    return `${status.pendingCount} change(s) queued for the payment provider.`;
  }

  if (status.state === "SYNCED" && status.lastSyncedAt !== null) {
    return `Last synced ${status.lastSyncedAt}`;
  }

  if (status.state === "UNKNOWN") {
    // Deliberately explicit. Collapsing "we do not know" into "not synced" is
    // how a dashboard reports healthy while the DLQ fills up.
    return "The API did not report a sync status for this product.";
  }

  if (status.state === "NEVER_SYNCED") {
    return "This product has never been mirrored to the payment provider. Normal for a draft.";
  }

  return null;
}
