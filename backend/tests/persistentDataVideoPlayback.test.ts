import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { ApiError } from "../src/domain/errors.js";
import { LocalMediaStorageService } from "../src/services/mediaStorageService.js";
import { PersistentDataService } from "../src/services/persistentDataService.js";

function mp4(marker: string): Buffer {
  const bytes = Buffer.alloc(24);
  bytes.writeUInt32BE(bytes.length, 0);
  bytes.write("ftyp", 4, "ascii");
  bytes.write("isom", 8, "ascii");
  bytes.write(marker, 12, "ascii");
  return bytes;
}
function quicktime(): Buffer {
  const bytes = Buffer.alloc(24);
  bytes.writeUInt32BE(bytes.length, 0);
  bytes.write("ftyp", 4, "ascii");
  bytes.write("qt  ", 8, "ascii");
  bytes.write("ORIGINAL", 12, "ascii");
  return bytes;
}

test("explicit compatible playback uses an isolated MP4 derivative and never silently falls back to original", async () => {
  const directory = await mkdtemp(join(tmpdir(), "salon2-public-playback-"));
  try {
    const storage = new LocalMediaStorageService(directory);
    const original = quicktime();
    const source = await storage.put(original);
    const derivative = mp4("PLAYBACK");
    await storage.putPlayback(source.storageKey, derivative);

    let current = { id: "public-video", storageKey: source.storageKey, mimeType: "video/quicktime", byteSize: original.length, isPublic: true };
    const tx = {
      async $queryRaw() { return []; },
      mediaAsset: { async findUnique() { return current; } },
      customerServiceHistory: { async count() { return 0; } },
    };
    const prisma = { async $transaction(callback: (value: typeof tx) => unknown) { return callback(tx); } };
    const data = new PersistentDataService(prisma as never, storage);

    const compatible = await data.mediaForPublic(current.id, "compat-h264-8bit-v1");
    assert.equal(compatible.mimeType, "video/mp4");
    assert.equal(compatible.byteSize, derivative.length);
    assert.deepEqual(compatible.bytes, derivative);
    assert.deepEqual(await storage.get(source.storageKey), original, "the original remains byte-for-byte unchanged");

    const missingSource = await storage.put(quicktime());
    current = { ...current, id: "public-video-without-variant", storageKey: missingSource.storageKey };
    await assert.rejects(
      () => data.mediaForPublic(current.id, "compat-h264-8bit-v1"),
      (error: unknown) => error instanceof ApiError && error.code === "MEDIA_PLAYBACK_NOT_FOUND",
    );
    const legacyResponse = await data.mediaForPublic(current.id);
    assert.equal(legacyResponse.mimeType, "video/quicktime");
    assert.deepEqual(legacyResponse.bytes, await storage.get(missingSource.storageKey));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
