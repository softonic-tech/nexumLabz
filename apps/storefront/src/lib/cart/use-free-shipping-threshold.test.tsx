import { renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Money } from "@nexum/contracts";
import { toMinor } from "@nexum/money";

const { fetchFreeShippingThreshold } = vi.hoisted(() => ({
  fetchFreeShippingThreshold: vi.fn<() => Promise<Money | null>>(),
}));

vi.mock("@/lib/api", () => ({ fetchFreeShippingThreshold }));

/** Fresh module per test: the hook caches its request at module level. */
async function loadHook() {
  vi.resetModules();
  const hookModule = await import("@/lib/cart/use-free-shipping-threshold");
  return hookModule.useFreeShippingThreshold;
}

beforeEach(() => {
  fetchFreeShippingThreshold.mockReset();
});

describe("useFreeShippingThreshold", () => {
  it("returns the API's threshold once it arrives", async () => {
    fetchFreeShippingThreshold.mockResolvedValue({ amount: toMinor(25_000), currency: "EUR" });
    const useThreshold = await loadHook();

    const { result } = renderHook(() => useThreshold());

    expect(result.current).toBeNull();
    await waitFor(() => expect(result.current).toEqual({ amount: 25_000, currency: "EUR" }));
  });

  it("asks nothing while disabled — the closed drawer on every page", async () => {
    const useThreshold = await loadHook();

    renderHook(() => useThreshold(false));

    expect(fetchFreeShippingThreshold).not.toHaveBeenCalled();
  });

  it("shares ONE request between every mounted caller", async () => {
    fetchFreeShippingThreshold.mockResolvedValue({ amount: toMinor(25_000), currency: "EUR" });
    const useThreshold = await loadHook();

    const first = renderHook(() => useThreshold());
    const second = renderHook(() => useThreshold());

    await waitFor(() => expect(second.result.current).not.toBeNull());
    expect(first.result.current).toEqual(second.result.current);
    expect(fetchFreeShippingThreshold).toHaveBeenCalledTimes(1);
  });

  it("degrades to no hint when the API fails, and retries on the next mount", async () => {
    fetchFreeShippingThreshold.mockRejectedValueOnce(new Error("down"));
    const useThreshold = await loadHook();

    const failed = renderHook(() => useThreshold());
    await waitFor(() => expect(fetchFreeShippingThreshold).toHaveBeenCalledTimes(1));
    expect(failed.result.current).toBeNull();

    fetchFreeShippingThreshold.mockResolvedValue({ amount: toMinor(25_000), currency: "EUR" });
    const retried = renderHook(() => useThreshold());
    await waitFor(() => expect(retried.result.current).not.toBeNull());
    expect(fetchFreeShippingThreshold).toHaveBeenCalledTimes(2);
  });
});
