import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { AdminErrorState } from "./admin-error-state";
import { AdminApiError } from "@/lib/admin/http";

vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));

/**
 * Admin routes need a second factor proved within 15 minutes, so a working
 * session goes stale while an operator is simply reading a page. That failure is
 * `FORBIDDEN` — the same code as "you are not an admin" — and only the envelope's
 * `reason` separates the one they can fix from the one they cannot.
 */

function forbidden(reason: string | null): AdminApiError {
  return new AdminApiError({
    status: 403,
    code: "FORBIDDEN",
    message: "Two-factor authentication required",
    requestId: "req-42",
    reason,
  });
}

describe("<AdminErrorState />", () => {
  it("offers a way back when the second factor has gone STALE", () => {
    render(<AdminErrorState cause={forbidden("TWO_FACTOR_REQUIRED")} title="Products failed" />);

    expect(screen.getByRole("link", { name: "Sign in again" })).toHaveAttribute("href", "/sign-in");
    expect(screen.getByRole("alert")).toHaveTextContent(/re-verifying/i);
  });

  it("points at enrolment when the account has NO second factor", () => {
    render(
      <AdminErrorState cause={forbidden("TWO_FACTOR_ENROLMENT_REQUIRED")} title="Products failed" />,
    );

    expect(screen.getByRole("link", { name: "Go to Security" })).toHaveAttribute("href", "/security");
  });

  it("does NOT offer re-authentication for a genuine permission failure", () => {
    // A customer on an admin route is a dead end. "Sign in again" would loop
    // them forever, which is worse than a plain failure.
    render(<AdminErrorState cause={forbidden(null)} title="Products could not be loaded" />);

    expect(screen.queryByRole("link", { name: "Sign in again" })).not.toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("Products could not be loaded");
  });

  it("NEVER renders the API's own message", () => {
    render(<AdminErrorState cause={forbidden(null)} title="Products could not be loaded" />);

    // "Two-factor authentication required" is English written for a log, and it
    // is exactly what used to reach the operator.
    expect(screen.getByRole("alert")).not.toHaveTextContent("Two-factor authentication required");
  });

  it("surfaces the request ID so a failure can be traced", () => {
    render(<AdminErrorState cause={forbidden(null)} title="Products could not be loaded" />);
    expect(screen.getByRole("alert")).toHaveTextContent("req-42");
  });

  it("degrades to the generic failure for an UNRECOGNISED reason", () => {
    // Parsed against a closed enum, so a reason added server-side without a
    // client deploy cannot crash the page.
    render(<AdminErrorState cause={forbidden("SOMETHING_NEW")} title="Products failed" />);
    expect(screen.queryByRole("link", { name: "Sign in again" })).not.toBeInTheDocument();
  });

  it("handles a non-ApiError cause without throwing", () => {
    render(<AdminErrorState cause={new Error("socket hang up")} title="Products failed" />);
    expect(screen.getByRole("alert")).toHaveTextContent("Products failed");
    expect(screen.getByRole("alert")).not.toHaveTextContent("socket hang up");
  });
});
