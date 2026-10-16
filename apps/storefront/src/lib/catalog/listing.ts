/**
 * Which product KIND a catalogue query asks for.
 *
 * The client asked that packs not appear under "Todos": the unfiltered,
 * unsearched catalogue lists single products only, and packs live behind
 * their own pill and the /bundles page. A search still spans both kinds, so
 * typing a pack's name finds it. A page with a fixed kind keeps it.
 *
 * ONE rule for the server's page one and the client's re-queries, so the grid
 * cannot change composition on "load more" or on a pill click.
 */
export function catalogKindQuery(options: {
  readonly category: string | null;
  readonly search: string | undefined;
  readonly fixedKind?: "SIMPLE" | "PACK" | undefined;
}): { kind?: "SIMPLE" | "PACK" } {
  if (options.fixedKind !== undefined) return { kind: options.fixedKind };
  if (options.category === null && options.search === undefined) return { kind: "SIMPLE" };
  return {};
}
