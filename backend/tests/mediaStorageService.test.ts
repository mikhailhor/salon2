import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { LocalMediaStorageService } from "../src/services/mediaStorageService.js";

function fakeMp4(marker: string): Buffer {
  const bytes = Buffer.alloc(24);
  bytes.writeUInt32BE(bytes.length, 0);
  bytes.write("ftyp", 4, "ascii");
  bytes.write("isom", 8, "ascii");
  bytes.write(marker, 12, "ascii");
  return bytes;
}

test("playback variants are stored separately, never overwrite an existing variant, and are removed with their source", async () => {
  const directory = await mkdtemp(join(tmpdir(), "salon2-media-storage-"));
  try {
    const storage = new LocalMediaStorageService(directory);
    const source = fakeMp4("ORIGINAL");
    const playback = fakeMp4("PLAYBACK");
    const original = await storage.put(source);

    const savedPlayback = await storage.putPlayback(original.storageKey, playback);
    assert.equal(savedPlayback.storageKey, original.storageKey);
    assert.equal(savedPlayback.byteSize, playback.length);
    assert.deepEqual(await storage.get(original.storageKey), source);
    assert.deepEqual(await storage.getPlayback(original.storageKey), playback);

    await assert.rejects(() => storage.putPlayback(original.storageKey, fakeMp4("REPLACE")));
    assert.deepEqual(await storage.get(original.storageKey), source);
    assert.deepEqual(await storage.getPlayback(original.storageKey), playback);

    await storage.remove(original.storageKey);
    assert.equal(await storage.getPlayback(original.storageKey), null);
    await assert.rejects(() => storage.get(original.storageKey));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
