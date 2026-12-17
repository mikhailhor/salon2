import { constants as fsConstants } from "node:fs";
import { open, realpath } from "node:fs/promises";
import { basename, dirname, isAbsolute, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { MAX_MEDIA_BYTES, verifyMediaSignature } from "./mediaStorageService.js";

export type ResolvedPublicAsset = {
  bytes: Buffer;
  mimeType: string;
  byteSize: number;
  sha256: string;
  filename: string;
};

const mimeCandidates = ["image/jpeg", "image/png", "image/webp", "image/avif", "image/heic", "video/quicktime", "video/mp4", "video/webm"] as const;
function sniffMimeType(bytes: Buffer): string | null {
  return mimeCandidates.find((mimeType) => verifyMediaSignature(bytes, mimeType)) ?? null;
}

/** Reads only local files contained by the configured public directory. This resolver never performs network I/O. */
export class PublicStaticAssetResolver {
  private readonly publicRoot: string;
  constructor(publicRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../../public")) {
    this.publicRoot = resolve(publicRoot);
  }

  async stat(reference: unknown): Promise<{ byteSize: number } | null> {
    if (typeof reference !== "string" || !reference || reference.length > 2048) return null;
    if (reference.startsWith("//") || reference.includes("\\") || reference.includes("\0") || /^[a-z][a-z0-9+.-]*:/i.test(reference)) return null;
    let decoded: string;
    try { decoded = decodeURIComponent(reference); } catch { return null; }
    if (decoded.includes("\\") || decoded.includes("\0") || decoded.includes("?") || decoded.includes("#")) return null;
    const relativeRef = decoded.startsWith("/") ? decoded.slice(1) : decoded.startsWith("./") ? decoded.slice(2) : null;
    if (!relativeRef || relativeRef.startsWith("/") || relativeRef.split("/").some((part) => !part || part === "." || part === "..")) return null;
    let rootRealPath: string, targetRealPath: string;
    try {
      rootRealPath = await realpath(this.publicRoot);
      const lexicalTarget = resolve(rootRealPath, relativeRef);
      const lexicalRelative = relative(rootRealPath, lexicalTarget);
      if (!lexicalRelative || lexicalRelative === ".." || lexicalRelative.startsWith(`..${sep}`) || isAbsolute(lexicalRelative)) return null;
      targetRealPath = await realpath(lexicalTarget);
    } catch { return null; }
    const resolvedRelative = relative(rootRealPath, targetRealPath);
    if (!resolvedRelative || resolvedRelative === ".." || resolvedRelative.startsWith(`..${sep}`) || isAbsolute(resolvedRelative)) return null;
    let handle;
    try {
      handle = await open(targetRealPath, fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW ?? 0));
      const before = await handle.stat(), reopenedPath = await realpath(targetRealPath), after = await handle.stat();
      if (reopenedPath !== targetRealPath || !before.isFile() || !after.isFile() || before.dev !== after.dev || before.ino !== after.ino || before.size !== after.size || before.size < 0) return null;
      return { byteSize: before.size };
    } catch { return null; }
    finally { await handle?.close().catch(() => undefined); }
  }

  async read(reference: unknown): Promise<ResolvedPublicAsset | null> {
    if (typeof reference !== "string" || !reference || reference.length > 2048) return null;
    if (reference.startsWith("//") || reference.includes("\\") || reference.includes("\0") || /^[a-z][a-z0-9+.-]*:/i.test(reference)) return null;
    let decoded: string;
    try { decoded = decodeURIComponent(reference); } catch { return null; }
    if (decoded.includes("\\") || decoded.includes("\0") || decoded.includes("?") || decoded.includes("#")) return null;
    // Accept site-root references (for example /images/a.jpg) and explicit relative paths only.
    const relativeRef = decoded.startsWith("/") ? decoded.slice(1) : decoded.startsWith("./") ? decoded.slice(2) : null;
    if (!relativeRef || !relativeRef || relativeRef.startsWith("/") || relativeRef.split("/").some((part) => !part || part === "." || part === "..")) return null;

    let rootRealPath: string;
    let targetRealPath: string;
    try {
      rootRealPath = await realpath(this.publicRoot);
      const lexicalTarget = resolve(rootRealPath, relativeRef);
      const lexicalRelative = relative(rootRealPath, lexicalTarget);
      if (!lexicalRelative || lexicalRelative === ".." || lexicalRelative.startsWith(`..${sep}`) || isAbsolute(lexicalRelative)) return null;
      targetRealPath = await realpath(lexicalTarget);
    } catch { return null; }

    const resolvedRelative = relative(rootRealPath, targetRealPath);
    if (!resolvedRelative || resolvedRelative === ".." || resolvedRelative.startsWith(`..${sep}`) || isAbsolute(resolvedRelative)) return null;
    let handle;
    try {
      // Open the canonical path with O_NOFOLLOW and verify the opened inode is a bounded regular file.
      handle = await open(targetRealPath, fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW ?? 0));
      const stat = await handle.stat();
      const reopenedPath = await realpath(targetRealPath);
      const reopenedStat = await handle.stat();
      if (reopenedPath !== targetRealPath || !reopenedStat.isFile() || !stat.isFile() || stat.size <= 0 || stat.size > MAX_MEDIA_BYTES || stat.dev !== reopenedStat.dev || stat.ino !== reopenedStat.ino) return null;
      const chunks: Buffer[] = [];
      let total = 0, position = 0;
      while (total <= MAX_MEDIA_BYTES) {
        const chunk = Buffer.allocUnsafe(Math.min(64 * 1024, MAX_MEDIA_BYTES + 1 - total));
        const { bytesRead } = await handle.read(chunk, 0, chunk.length, position);
        if (!bytesRead) break;
        total += bytesRead; position += bytesRead;
        if (total > MAX_MEDIA_BYTES) return null;
        chunks.push(chunk.subarray(0, bytesRead));
      }
      const bytes = Buffer.concat(chunks, total);
      const finalStat = await handle.stat();
      if (finalStat.dev !== stat.dev || finalStat.ino !== stat.ino || finalStat.size !== stat.size || total !== finalStat.size || finalStat.mtimeMs !== stat.mtimeMs || finalStat.ctimeMs !== stat.ctimeMs) return null;
      if (!bytes.length) return null;
      const mimeType = sniffMimeType(bytes);
      if (!mimeType) return null;
      return { bytes, mimeType, byteSize: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex"), filename: basename(resolvedRelative) };
    } catch { return null; }
    finally { await handle?.close().catch(() => undefined); }
  }
}
