import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmod, mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { MAX_MEDIA_BYTES } from "../src/services/mediaStorageService.js";
import { hasFastStartMp4, transcodeCompatiblePlayback } from "../scripts/build-lookbook-playback-variants.js";

type Probe = {
  streams: Array<{
    codec_type: string;
    codec_name?: string;
    pix_fmt?: string;
    color_range?: string;
    bits_per_raw_sample?: string;
    width?: number;
    height?: number;
  }>;
  format: { format_name: string; duration: string };
};

function ffmpeg(args: string[]) {
  try {
    execFileSync("ffmpeg", ["-nostdin", "-hide_banner", "-loglevel", "error", ...args], { encoding: "utf8", timeout: 60_000, maxBuffer: 2 * 1024 * 1024 });
  } catch {
    // Do not leak temp paths or process arguments in CI logs.
    throw new Error("Required synthetic FFmpeg regression operation failed");
  }
}
function ffprobe(path: string): Probe {
  try {
    const text = execFileSync("ffprobe", ["-v", "error", "-show_streams", "-show_format", "-of", "json", path], { encoding: "utf8", timeout: 30_000, maxBuffer: 2 * 1024 * 1024 });
    return JSON.parse(text) as Probe;
  } catch {
    throw new Error("Required synthetic FFprobe regression inspection failed");
  }
}

test("production playback conversion maps synthetic full-range yuvj420p to limited-range compatible MP4", async () => {
  const directory = await mkdtemp(join(tmpdir(), "salon2-ffmpeg-range-regression-"));
  await chmod(directory, 0o700);
  const source = join(directory, "synthetic-full-range.avi");
  const output = join(directory, "synthetic-limited-playback.mp4");
  try {
    // The source contains only synthetic test pattern and tone; no salon asset is involved.
    ffmpeg([
      "-f", "lavfi", "-i", "testsrc2=size=640x360:rate=24",
      "-f", "lavfi", "-i", "sine=frequency=1000:sample_rate=48000",
      "-t", "1", "-vf", "format=yuvj420p", "-c:v", "mjpeg", "-q:v", "3", "-color_range", "pc",
      "-c:a", "pcm_s16le", "-shortest", "-y", source,
    ]);

    const sourceProbe = ffprobe(source);
    const sourceVideo = sourceProbe.streams.find((stream) => stream.codec_type === "video");
    assert.equal(sourceVideo?.pix_fmt, "yuvj420p", "synthetic source must exercise the deprecated full-range pixel format");
    assert.equal(sourceVideo?.color_range, "pc", "synthetic source must be explicitly full/JPEG range");

    // This is the exact exported converter wired into the production variant builder.
    transcodeCompatiblePlayback(source, output);

    const outputProbe = ffprobe(output);
    const outputVideo = outputProbe.streams.find((stream) => stream.codec_type === "video");
    const outputAudio = outputProbe.streams.find((stream) => stream.codec_type === "audio");
    assert.equal(outputVideo?.codec_name, "h264");
    assert.equal(outputVideo?.pix_fmt, "yuv420p");
    assert.equal(outputVideo?.color_range, "tv");
    assert.ok(!outputVideo?.bits_per_raw_sample || Number(outputVideo.bits_per_raw_sample) === 8, "output must be 8-bit");
    assert.ok(Number(outputVideo?.width) > 0 && Number(outputVideo?.width) <= 1920);
    assert.ok(Number(outputVideo?.height) > 0 && Number(outputVideo?.height) <= 1920);
    assert.equal(outputAudio?.codec_name, "aac");
    assert.ok(outputProbe.format.format_name.split(",").includes("mp4"));
    assert.ok(Number(outputProbe.format.duration) > 0);
    assert.ok(hasFastStartMp4(await readFile(output)));
    assert.ok((await stat(output)).size > 0);
    assert.ok((await stat(output)).size <= MAX_MEDIA_BYTES);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
