import { createHash, randomUUID } from "node:crypto";
import { chmod, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import { ApiError } from "../domain/errors.js";

export const MAX_MEDIA_BYTES = 25 * 1024 * 1024;
const MIME_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/avif", "image/heic", "video/mp4", "video/quicktime", "video/webm"]);

export function safeOriginalFilename(value: string): string {
  const clean = basename(value.replace(/\\/g, "/")).replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 180);
  return clean || "upload";
}

export function verifyMediaSignature(bytes: Buffer, mimeType: string): boolean {
  if (!MIME_TYPES.has(mimeType) || bytes.length < 12) return false;
  if (mimeType === "image/jpeg") return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (mimeType === "image/png") return bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  if (mimeType === "image/webp") return bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP";
  if (mimeType === "image/avif") return bytes.toString("ascii", 4, 8) === "ftyp" && /^(avif|avis)$/.test(bytes.toString("ascii", 8, 12));
  if (mimeType === "image/heic") return bytes.toString("ascii", 4, 8) === "ftyp" && /^(heic|heix|hevc|hevx|mif1|msf1)$/.test(bytes.toString("ascii", 8, 12));
  if (mimeType === "video/quicktime") return bytes.toString("ascii", 4, 8) === "ftyp" && bytes.toString("ascii", 8, 12) === "qt  ";
  if (mimeType === "video/mp4") return bytes.toString("ascii", 4, 8) === "ftyp" && bytes.toString("ascii", 8, 12) !== "qt  ";
  if (mimeType === "video/webm") return bytes.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]));
  return false;
}

export type StoredObject = { storageKey: string; byteSize: number; sha256: string };

export class LocalMediaStorageService {
  private readonly root: string;
  constructor(directory = process.env.MEDIA_STORAGE_DIR || join(process.cwd(), "media-objects")) {
    this.root = resolve(directory);
  }

  private objectPath(key: string) {
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(key)) throw new ApiError(404, "MEDIA_NOT_FOUND", "فایل یافت نشد.");
    const path = resolve(this.root, key);
    if (!path.startsWith(`${this.root}/`)) throw new ApiError(404, "MEDIA_NOT_FOUND", "فایل یافت نشد.");
    return path;
  }

  async put(bytes: Buffer): Promise<StoredObject> {
    if (!Buffer.isBuffer(bytes) || bytes.length === 0) throw new ApiError(400, "EMPTY_MEDIA", "فایل خالی است.");
    if (bytes.length > MAX_MEDIA_BYTES) throw new ApiError(413, "MEDIA_TOO_LARGE", "حداکثر اندازه فایل ۲۵ مگابایت است.");
    const storageKey = randomUUID();
    const target = this.objectPath(storageKey);
    try {
      await mkdir(this.root, { recursive: true, mode: 0o700 });
      await chmod(this.root, 0o700);
      await writeFile(target, bytes, { flag: "wx", mode: 0o600 });
      return { storageKey, byteSize: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex") };
    } catch (error) {
      // A failed write must not leave an untracked partial object behind.
      await rm(target, { force: true }).catch(() => undefined);
      throw error;
    }
  }

  get(storageKey: string) { return readFile(this.objectPath(storageKey)); }
  async remove(storageKey: string) { await rm(this.objectPath(storageKey), { force: true }); }

  async restore(storageKey: string, bytes: Buffer) {
    await mkdir(this.root, { recursive: true, mode: 0o700 });
    await chmod(this.root, 0o700);
    const temp = `${this.objectPath(storageKey)}.${randomUUID()}.tmp`;
    await writeFile(temp, bytes, { flag: "wx", mode: 0o600 });
    await rename(temp, this.objectPath(storageKey));
  }
}
