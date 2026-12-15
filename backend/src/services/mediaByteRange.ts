export type MediaByteRange = { start: number; end: number };
export type MediaByteRangeResult = MediaByteRange | { unsatisfiable: true } | null;

/** Parse one RFC-style byte range. Multiple ranges are intentionally unsupported. */
export function parseByteRangeHeader(header: string | undefined, size: number): MediaByteRangeResult {
  if (header === undefined) return null;
  if (!Number.isSafeInteger(size) || size <= 0) return { unsatisfiable: true };

  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!match || (!match[1] && !match[2])) return { unsatisfiable: true };

  let start: number;
  let end: number;
  if (!match[1]) {
    const suffixLength = Number(match[2]);
    if (!Number.isSafeInteger(suffixLength) || suffixLength <= 0) return { unsatisfiable: true };
    start = Math.max(0, size - suffixLength);
    end = size - 1;
  } else {
    start = Number(match[1]);
    end = match[2] ? Number(match[2]) : size - 1;
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start >= size || end < start) return { unsatisfiable: true };
    end = Math.min(end, size - 1);
  }

  return { start, end };
}
