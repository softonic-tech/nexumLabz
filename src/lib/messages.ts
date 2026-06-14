/** Narrow next-intl t.raw() output to a typed array (empty if malformed). */
export function asArray<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}
