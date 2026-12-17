import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { closeSync, ftruncateSync, openSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createHash } from "node:crypto";
import { MAX_MEDIA_BYTES } from "../src/services/mediaStorageService.js";
import {
  assertTargetDatabase,
  diagnoseCompatibleOutput,
  hasFastStartMp4,
  inspectCompatibleOutput,
  processLookbookPlaybackCandidates,
  selectLookbookPlaybackCandidates,
} from "../scripts/build-lookbook-playback-variants.js";

const mediaId = "media-safe-test";
const storageKey = "11111111-1111-4111-8111-111111111111";
function sha256(bytes: Buffer) { return createHash("sha256").update(bytes).digest("hex"); }
function box(type: string, payload = Buffer.alloc(4)) {
  const result = Buffer.alloc(8 + payload.length);
  result.writeUInt32BE(result.length, 0);
  result.write(type, 4, "ascii");
  payload.copy(result, 8);
  return result;
}
function fakeMp4(faststart = true) {
  const ftyp = box("ftyp", Buffer.from("isom"));
  const moov = box("moov");
  const mdat = box("mdat", Buffer.from("video"));
  return faststart ? Buffer.concat([ftyp, moov, mdat]) : Buffer.concat([ftyp, mdat, moov]);
}
const sourceInfo = { streams: [{ codec_type: "video", codec_name: "hevc", profile: "Main 10", pix_fmt: "yuv420p10le", width: 2560, height: 1440 }], format: { format_name: "mov,mp4,m4a,3gp,3g2,mj2", duration: "3.5" } };
const compatibleInfo = { streams: [{ codec_type: "video", codec_name: "h264", profile: "High", pix_fmt: "yuv420p", bits_per_raw_sample: "8", width: 1920, height: 1080 }, { codec_type: "audio", codec_name: "aac" }], format: { format_name: "mov,mp4,m4a,3gp,3g2,mj2", duration: "3.5" } };
function snapshot(overrides: Record<string, unknown> = {}) {
  const entry = { id: "lookbook-safe-test", mediaType: "video", videoMediaId: mediaId };
  const asset = { id: mediaId, storageKey, mimeType: "video/mp4", byteSize: BigInt(fakeMp4().length), sha256: sha256(fakeMp4()), isPublic: true, everPublic: true };
  return {
    videoLookbooks: [entry], relatedLookbooks: [entry], assets: [asset],
    usages: [{ mediaId, entityType: "lookbook", entityId: entry.id, field: "video" }],
    privateHistory: [], quarantinedStorageKeys: [], ...overrides,
  } as any;
}
function mockStorage(source: Buffer = fakeMp4()) {
  const derivatives = new Map<string, Buffer>();
  const writes: Array<{ key: string; bytes: Buffer }> = [];
  let reads = 0;
  return {
    derivatives, writes, get reads() { return reads; },
    async get(_key: string) { reads++; return Buffer.from(source); },
    async getPlayback(key: string) { const value = derivatives.get(key); return value ? Buffer.from(value) : null; },
    async putPlayback(key: string, bytes: Buffer) {
      if (derivatives.has(key)) throw new Error("create-if-absent collision");
      derivatives.set(key, Buffer.from(bytes)); writes.push({ key, bytes: Buffer.from(bytes) });
      return { storageKey: key, byteSize: bytes.length, sha256: sha256(bytes) };
    },
  };
}
function mockTools(overrides: Record<string, unknown> = {}) {
  let transcodes = 0;
  let probes = 0;
  return {
    get transcodes() { return transcodes; }, get probes() { return probes; },
    probe(path: string) { probes++; return path.endsWith("source.bin") ? sourceInfo : compatibleInfo; },
    transcode(_source: string, destination: string) { transcodes++; writeFileSync(destination, fakeMp4()); },
    ...overrides,
  } as any;
}

test("database safety guard accepts only salon_dev", () => {
  assert.doesNotThrow(() => assertTargetDatabase("salon_dev"));
  assert.throws(() => assertTargetDatabase("production"), /restricted to the salon_dev database/);
  assert.throws(() => assertTargetDatabase(undefined), /restricted to the salon_dev database/);
});

test("dry-run identifies eligible missing variants without calling ffmpeg or writing derivatives", async () => {
  const storage = mockStorage();
  const tools = mockTools();
  const result = await processLookbookPlaybackCandidates({ snapshot: snapshot(), storage, apply: false, tools });
  assert.equal(result.candidates, 1);
  assert.equal(result.ready, 1);
  assert.equal(result.succeeded, 0);
  assert.equal(tools.transcodes, 0);
  assert.equal(storage.writes.length, 0);
});

test("valid existing derivative is validated and reused without overwrite", async () => {
  const storage = mockStorage();
  const originalDerivative = fakeMp4();
  storage.derivatives.set(storageKey, originalDerivative);
  const tools = mockTools();
  const result = await processLookbookPlaybackCandidates({ snapshot: snapshot(), storage, apply: true, tools });
  assert.equal(result.reused, 1);
  assert.equal(result.succeeded, 0);
  assert.deepEqual(storage.derivatives.get(storageKey), originalDerivative);
  assert.equal(storage.writes.length, 0);
  assert.equal(tools.transcodes, 0);
});

test("an invalid existing derivative is reported for manual review and is never replaced", async () => {
  const storage = mockStorage();
  const badBytes = fakeMp4(false);
  storage.derivatives.set(storageKey, badBytes);
  const tools = mockTools();
  const result = await processLookbookPlaybackCandidates({ snapshot: snapshot(), storage, apply: true, tools });
  assert.equal(result.skipped, 1);
  assert.equal(result.skipReasons.existing_derivative_requires_manual_review, 1);
  assert.deepEqual(storage.derivatives.get(storageKey), badBytes);
  assert.equal(storage.writes.length, 0);
  assert.equal(tools.transcodes, 0);
});

test("missing derivative is generated only in apply mode and stored separately", async () => {
  const original = fakeMp4();
  const storage = mockStorage(original);
  const tools = mockTools();
  const result = await processLookbookPlaybackCandidates({ snapshot: snapshot(), storage, apply: true, tools });
  assert.equal(result.succeeded, 1);
  assert.equal(storage.writes.length, 1);
  assert.equal(storage.writes[0].key, storageKey);
  assert.deepEqual(await storage.get(storageKey), original);
  assert.ok(hasFastStartMp4(storage.writes[0].bytes));
});

test("corrupt original, metadata size mismatch, and changed SHA are skipped before conversion", async () => {
  for (const [source, change] of [
    [Buffer.from("not a video"), {}],
    [fakeMp4(), { assets: [{ ...snapshot().assets[0], byteSize: BigInt(fakeMp4().length + 1) }] }],
    [fakeMp4(), { assets: [{ ...snapshot().assets[0], sha256: "0".repeat(64) }] }],
  ] as Array<[Buffer, Record<string, unknown>]>) {
    const storage = mockStorage(source);
    const tools = mockTools();
    const result = await processLookbookPlaybackCandidates({ snapshot: snapshot(change), storage, apply: true, tools });
    assert.equal(result.skipped, 1);
    assert.equal(result.succeeded, 0);
    assert.equal(tools.transcodes, 0);
  }
});

test("selection rejects private, non-public, never-public, quarantined, and contradictory relations before file reads", async () => {
  const base = snapshot();
  const variants = [
    snapshot({ assets: [{ ...base.assets[0], isPublic: false }] }),
    snapshot({ assets: [{ ...base.assets[0], everPublic: false }] }),
    snapshot({ privateHistory: [{ beforeMediaId: mediaId, afterMediaId: null }] }),
    snapshot({ usages: [{ mediaId, entityType: "lookbook", entityId: "lookbook-safe-test", field: "video" }, { mediaId, entityType: "customerHistory", entityId: "private-history-test", field: "before" }] }),
    snapshot({ quarantinedStorageKeys: [storageKey] }),
    snapshot({ usages: [] }),
    snapshot({ usages: [{ mediaId: "different-media", entityType: "lookbook", entityId: "lookbook-safe-test", field: "video" }] }),
    snapshot({ relatedLookbooks: [{ ...base.relatedLookbooks[0], mediaType: "single" }] }),
  ];
  for (const value of variants) {
    const selected = selectLookbookPlaybackCandidates(value);
    assert.equal(selected.candidates.length, 0);
    assert.equal(selected.skipped.length, 1);
  }
  const visibilityStorage = mockStorage();
  const visibilityResult = await processLookbookPlaybackCandidates({ snapshot: variants[0], storage: visibilityStorage, apply: true, tools: mockTools() });
  assert.equal(visibilityStorage.reads, 0);
  assert.equal(visibilityResult.skipped, 1);
  const quarantineStorage = mockStorage();
  const quarantineResult = await processLookbookPlaybackCandidates({ snapshot: variants[4], storage: quarantineStorage, apply: true, tools: mockTools() });
  assert.equal(quarantineStorage.reads, 0, "quarantined media storage keys never reach original-file reads");
  assert.equal(quarantineResult.skipped, 1);
});

test("ffmpeg failure and oversized derivative are errors and are never stored", async () => {
  const storage = mockStorage();
  const ffmpegTools = mockTools({ transcode() { throw new Error("ffmpeg failed"); } });
  const ffmpegResult = await processLookbookPlaybackCandidates({ snapshot: snapshot(), storage, apply: true, tools: ffmpegTools });
  assert.equal(ffmpegResult.errors, 1);
  assert.equal(storage.writes.length, 0);

  const oversizedTools = mockTools({ transcode(_source: string, destination: string) { const fd = openSync(destination, "w"); try { ftruncateSync(fd, MAX_MEDIA_BYTES + 1); } finally { closeSync(fd); } } });
  const sizeResult = await processLookbookPlaybackCandidates({ snapshot: snapshot(), storage, apply: true, tools: oversizedTools });
  assert.equal(sizeResult.errors, 1);
  assert.equal(storage.writes.length, 0);
});

test("create-if-absent conflict preserves the concurrently written derivative", async () => {
  const storage = mockStorage();
  const concurrentDerivative = fakeMp4();
  const put = storage.putPlayback;
  storage.putPlayback = async (key: string, bytes: Buffer) => {
    storage.derivatives.set(key, Buffer.from(concurrentDerivative));
    return put(key, bytes);
  };
  const result = await processLookbookPlaybackCandidates({ snapshot: snapshot(), storage, apply: true, tools: mockTools() });
  assert.equal(result.errors, 1);
  assert.deepEqual(storage.derivatives.get(storageKey), concurrentDerivative);
  assert.equal(storage.writes.length, 0);
});

test("derivative validation returns a safe technical report for a valid H.264 8-bit MP4", () => {
  const report = diagnoseCompatibleOutput(compatibleInfo);
  assert.equal(report.valid, true);
  assert.deepEqual(report.reasons, []);
  assert.deepEqual(report.metadata, {
    videoCodec: "h264", pixelFormat: "yuv420p", bitDepth: 8, bitDepthSource: "ffprobe", profile: "High",
    width: 1920, height: 1080, formatNames: ["mov", "mp4", "m4a", "3gp", "3g2", "mj2"],
    audioCodecs: ["aac"], durationSeconds: 3.5,
  });
  assert.equal(hasFastStartMp4(fakeMp4()), true);
  assert.equal(hasFastStartMp4(fakeMp4(false)), false);
});

test("derivative diagnostics identify each compatibility predicate without leaking file identifiers", () => {
  const video = compatibleInfo.streams[0];
  const cases: Array<[string, any]> = [
    ["video_codec_not_h264", { ...compatibleInfo, streams: [{ ...video, codec_name: "hevc" }] }],
    ["pixel_format_not_yuv420p", { ...compatibleInfo, streams: [{ ...video, pix_fmt: "yuv420p10le" }] }],
    ["bit_depth_not_8_or_unknown", { ...compatibleInfo, streams: [{ ...video, bits_per_raw_sample: "10" }] }],
    ["profile_10_bit_incompatible", { ...compatibleInfo, streams: [{ ...video, profile: "High 10" }] }],
    ["dimensions_invalid_or_over_1920", { ...compatibleInfo, streams: [{ ...video, width: 2048 }] }],
    ["mp4_format_missing", { ...compatibleInfo, format: { ...compatibleInfo.format, format_name: "matroska,webm" } }],
    ["audio_codec_not_aac", { ...compatibleInfo, streams: [...compatibleInfo.streams.slice(0, 1), { codec_type: "audio", codec_name: "opus" }] }],
    ["duration_invalid_or_missing", { ...compatibleInfo, format: { ...compatibleInfo.format, duration: "N/A" } }],
    ["video_codec_not_h264", { streams: [{ codec_type: "audio", codec_name: "aac" }], format: compatibleInfo.format }],
  ];
  for (const [expectedReason, info] of cases) {
    const report = diagnoseCompatibleOutput(info);
    assert.equal(report.valid, false);
    assert.ok(report.reasons.includes(expectedReason), `expected ${expectedReason}; got ${report.reasons.join(",")}`);
    assert.doesNotMatch(JSON.stringify(report), /path|filename|storageKey|sha256|url|customer|database/i);
  }
  const derivedBitDepth = diagnoseCompatibleOutput({ ...compatibleInfo, streams: [{ ...video, bits_per_raw_sample: undefined }] });
  assert.equal(derivedBitDepth.metadata.bitDepth, 8);
  assert.equal(derivedBitDepth.metadata.bitDepthSource, "pixel_format");
  assert.equal(derivedBitDepth.valid, true, "the exact yuv420p output pixel format establishes 8-bit depth when ffprobe omits raw sample depth");
});

test("probe failure summary contains only technical metadata and validation reason codes", async () => {
  const storage = mockStorage();
  const invalidOutput = { ...compatibleInfo, streams: [{ ...compatibleInfo.streams[0], codec_name: "hevc", pix_fmt: "yuv420p10le", bits_per_raw_sample: "10" }, compatibleInfo.streams[1]] };
  const tools = mockTools({ probe(path: string) { return path.endsWith("source.bin") ? sourceInfo : invalidOutput; } });
  const result = await processLookbookPlaybackCandidates({ snapshot: snapshot(), storage, apply: true, tools });
  assert.equal(result.errors, 1);
  assert.equal(result.probeFailures.length, 1);
  assert.equal(result.probeFailures[0].stage, "generated_output");
  assert.deepEqual(result.probeFailures[0].reasons, ["video_codec_not_h264", "pixel_format_not_yuv420p", "bit_depth_not_8_or_unknown"]);
  assert.deepEqual(result.probeFailures[0].metadata, {
    videoCodec: "hevc", pixelFormat: "yuv420p10le", bitDepth: 10, bitDepthSource: "ffprobe", profile: "High",
    width: 1920, height: 1080, formatNames: ["mov", "mp4", "m4a", "3gp", "3g2", "mj2"],
    audioCodecs: ["aac"], durationSeconds: 3.5,
  });
  assert.doesNotMatch(JSON.stringify(result.probeFailures), /path|filename|storageKey|sha256|url|customer|database/i);
  assert.equal(storage.writes.length, 0);
});
