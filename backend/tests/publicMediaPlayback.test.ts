import assert from "node:assert/strict";
import test from "node:test";
import { buildApp } from "../src/app.js";
import { SalonService } from "../src/services/salonService.js";

const mediaId = "123e4567-e89b-42d3-a456-426614174000";

test("public video media endpoint serves the selected playback bytes with valid range headers", async () => {
  const playbackBytes = Buffer.from("compatible-playback-variant");
  const calls: Array<[string, string | undefined]> = [];
  const persistentData = {
    async mediaForPublic(id: string, variant?: string) {
      calls.push([id, variant]);
      return { id, mimeType: "video/mp4", bytes: playbackBytes };
    },
  };
  const app = buildApp({} as SalonService, { persistentData: persistentData as never, logger: false });
  try {
    const response = await app.inject({
      method: "GET",
      url: `/api/media/${mediaId}?variant=compat-h264-8bit-v1`,
      headers: { range: "bytes=2-8" },
    });
    assert.equal(response.statusCode, 206);
    assert.equal(response.headers["content-type"], "video/mp4");
    assert.equal(response.headers["content-range"], `bytes 2-8/${playbackBytes.length}`);
    assert.equal(response.headers["content-length"], "7");
    assert.equal(response.headers["accept-ranges"], "bytes");
    assert.equal(response.body, playbackBytes.subarray(2, 9).toString());
    assert.deepEqual(calls, [[mediaId, "compat-h264-8bit-v1"]], "the requested derivative is selected only after public asset authorization");
  } finally {
    await app.close();
  }
});

test("public image media remains a full non-range response", async () => {
  const imageBytes = Buffer.from([0xff, 0xd8, 0xff, 0x00]);
  const persistentData = { async mediaForPublic(id: string) { return { id, mimeType: "image/jpeg", bytes: imageBytes }; } };
  const app = buildApp({} as SalonService, { persistentData: persistentData as never, logger: false });
  try {
    const response = await app.inject({ method: "GET", url: `/api/media/${mediaId}`, headers: { range: "bytes=1-2" } });
    assert.equal(response.statusCode, 200);
    assert.equal(response.headers["content-type"], "image/jpeg");
    assert.equal(response.headers["content-length"], String(imageBytes.length));
    assert.equal(response.headers["content-range"], undefined);
    assert.deepEqual(response.rawPayload, imageBytes);
  } finally {
    await app.close();
  }
});
