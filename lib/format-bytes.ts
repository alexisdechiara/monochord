/** Bytes as the biggest unit that keeps the number ≥ 1 (pure, server + client). */
export function bytesUnit(bytes: number): { value: number; unit: "byte" | "kilobyte" | "megabyte" | "gigabyte" } {
  if (bytes >= 1e9) return { value: bytes / 1e9, unit: "gigabyte" };
  if (bytes >= 1e6) return { value: bytes / 1e6, unit: "megabyte" };
  if (bytes >= 1e3) return { value: bytes / 1e3, unit: "kilobyte" };
  return { value: bytes, unit: "byte" };
}
