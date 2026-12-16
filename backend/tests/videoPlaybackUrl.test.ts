import assert from "node:assert/strict";
import { test } from "node:test";
import { versionVideoPlaybackUrl } from "../src/services/persistentDataService.js";

test("compatible video URLs preserve existing API query parameters without changing image URLs", () => {
  assert.equal(
    versionVideoPlaybackUrl("/api/media/asset?id=stable", "video/mp4"),
    "/api/media/asset?id=stable&variant=compat-h264-8bit-v1",
  );
  assert.equal(
    versionVideoPlaybackUrl("/api/media/asset?variant=old&token=opaque#player", "video/webm"),
    "/api/media/asset?variant=compat-h264-8bit-v1&token=opaque#player",
  );
  assert.equal(versionVideoPlaybackUrl("/api/media/image?size=large", "image/jpeg"), "/api/media/image?size=large");
});
