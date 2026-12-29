/**
 * Deterministic JSON canonicalization for hashing.
 * Object keys are sorted; arrays keep order; undefined object fields are omitted.
 * This is a documented subset of RFC 8785, sufficient for this prototype.
 */
export function canonicalize(value: unknown): string {
  return JSON.stringify(sortValue(value));
}

function sortValue(value: unknown): unknown {
  if (value === null || typeof value !== "object") {
    if (typeof value === "number" && !Number.isFinite(value)) {
      throw new Error("Cannot canonicalize non-finite number");
    }
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => sortValue(item));
  }
  const input = value as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(input).sort()) {
    const item = input[key];
    if (item !== undefined) {
      out[key] = sortValue(item);
    }
  }
  return out;
}
