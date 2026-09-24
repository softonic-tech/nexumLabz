"use client";

import { useEffect, useState } from "react";
import type { Money } from "@nexum/contracts";

import { fetchFreeShippingThreshold } from "@/lib/api";

/**
 * One request per page load, shared by every caller.
 *
 * The cart page and the drawer can both be mounted at once (the drawer opened
 * ON `/cart`), and the drawer re-mounts on every open. The threshold changes
 * only when an operator edits shipping rates, so a module-level promise is
 * enough; a failed request is forgotten so the next mount tries again.
 */
let pending: Promise<Money | null> | null = null;

function loadThreshold(): Promise<Money | null> {
  pending ??= fetchFreeShippingThreshold().catch(() => {
    // The hint is an enhancement: an API hiccup must not surface as an error
    // on the basket. No threshold simply means no hint.
    pending = null;
    return null;
  });
  return pending;
}

/**
 * The destination-independent free-shipping threshold from the API, or null
 * until it arrives / when none applies. Never a hard-coded figure.
 *
 * `enabled` exists for the drawer: it is mounted (closed) on EVERY page via the
 * header, and a request per page view for a hint nobody is looking at would be
 * waste. It asks only once it is opened.
 */
export function useFreeShippingThreshold(enabled = true): Money | null {
  const [threshold, setThreshold] = useState<Money | null>(null);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    void loadThreshold().then((value) => {
      if (!cancelled) setThreshold(value);
    });
    return () => {
      cancelled = true;
    };
  }, [enabled]);

  return threshold;
}
