import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";

import { AddOnPicker, type AddOnCandidate } from "./add-on-picker";
import esMessages from "../../../messages/es.json";

const form = esMessages.admin.productForm;

const CANDIDATES: readonly AddOnCandidate[] = [
  { id: "a", slug: "agua-bacteriostatica", name: "Agua bacteriostática" },
  { id: "b", slug: "jeringas", name: "Jeringas" },
  { id: "c", slug: "viales-vacios", name: "Viales vacíos" },
];

function renderPicker(
  selected: readonly string[] = [],
  onChange = vi.fn(),
  candidates: readonly AddOnCandidate[] = CANDIDATES,
) {
  render(
    <NextIntlClientProvider locale="es" messages={esMessages}>
      <AddOnPicker candidates={candidates} selected={selected} onChange={onChange} />
    </NextIntlClientProvider>,
  );
  return onChange;
}

describe("<AddOnPicker />", () => {
  it("says so when nothing is marked as an add-on, rather than showing an empty box", () => {
    renderPicker([], vi.fn(), []);

    expect(screen.getByText(form.addOnsEmpty)).toBeInTheDocument();
  });

  it("APPENDS a newly ticked add-on, because position is the sort order", async () => {
    // The array's index becomes the edge's `sortOrder` server-side, so this is a
    // list and not a set. Appending is what lets an operator decide what the
    // shop shows first; re-sorting into candidate order would quietly overrule
    // them.
    const user = userEvent.setup();
    const onChange = renderPicker(["c"]);

    await user.click(screen.getByRole("checkbox", { name: "Jeringas" }));

    expect(onChange).toHaveBeenCalledWith(["c", "b"]);
  });

  it("removes one without disturbing the order of the rest", async () => {
    const user = userEvent.setup();
    const onChange = renderPicker(["c", "b", "a"]);

    await user.click(screen.getByRole("checkbox", { name: "Jeringas" }));

    expect(onChange).toHaveBeenCalledWith(["c", "a"]);
  });

  it("filters by name and by slug, so either way of thinking about it works", async () => {
    const user = userEvent.setup();
    renderPicker();

    await user.type(screen.getByLabelText(form.addOnsSearch), "jering");
    expect(screen.getByRole("checkbox", { name: "Jeringas" })).toBeInTheDocument();
    expect(
      screen.queryByRole("checkbox", { name: "Agua bacteriostática" }),
    ).not.toBeInTheDocument();

    await user.clear(screen.getByLabelText(form.addOnsSearch));
    await user.type(screen.getByLabelText(form.addOnsSearch), "viales-vacios");
    expect(screen.getByRole("checkbox", { name: "Viales vacíos" })).toBeInTheDocument();
  });

  it("reflects what is already selected", () => {
    renderPicker(["a"]);

    expect(screen.getByRole("checkbox", { name: "Agua bacteriostática" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Jeringas" })).not.toBeChecked();
  });
});
