import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createPrismaClient } from "../src/db.js";
import { LocalMediaStorageService, MAX_MEDIA_BYTES, verifyMediaSignature } from "../src/services/mediaStorageService.js";

const EXPECTED_FILENAMES = [
  "bon-process.mp4",
  "color-bob-blonde.mp4",
  "color-ash-lengths.mp4",
  "color-silver-profile.mp4",
  "color-silver-streaks.mp4",
  "color-wavy-silver.mp4",
] as const;

function sha256(bytes: Buffer) {
  return createHash("sha256").update(bytes).digest("hex");
}

function probe(path: string): any {
  const output = execFileSync("ffprobe", [
    "-v", "error", "-show_streams", "-show_format", "-of", "json", path,
  ], { encoding: "utf8", timeout: 60_000, maxBuffer: 2 * 1024 * 1024 });
  return JSON.parse(output);
}

function assertCompatiblePlayback(info: any, filename: string) {
  const video = info.streams?.find((stream: any) => stream.codec_type === "video");
  const formatNames = String(info.format?.format_name ?? "").split(",");
  if (!video || video.codec_name !== "h264" || video.pix_fmt !== "yuv420p" || /10/.test(String(video.profile ?? "")) || Number(video.width) > 1920 || Number(video.height) > 1920 || !formatNames.includes("mp4")) {
    throw new Error(`Playback output for ${filename} is not compatible H.264 8-bit MP4 (yuv420p, max dimension 1920).`);
  }
}

async function main() {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not configured; run this through the backend npm script.");
  const prisma = await createPrismaClient();
  const storage = new LocalMediaStorageService();
  const tempRoot = await mkdtemp(join(tmpdir(), "salon2-video-playback-"));
  try {
    const databases = await prisma.$queryRaw`SELECT current_database() AS name` as Array<{ name: string }>;
    if (databases[0]?.name !== "salon_dev") throw new Error("Safety stop: this generator is restricted to the salon_dev database.");

    const rows = await prisma.mediaAsset.findMany({
      where: { mimeType: "video/mp4", originalName: { in: [...EXPECTED_FILENAMES] } },
      select: { id: true, storageKey: true, originalName: true, mimeType: true, byteSize: true, sha256: true },
      orderBy: { originalName: "asc" },
    });
    const counts = new Map<string, number>();
    for (const row of rows) counts.set(row.originalName, (counts.get(row.originalName) ?? 0) + 1);
    const missingOrDuplicate = EXPECTED_FILENAMES.filter((name) => counts.get(name) !== 1);
    if (rows.length !== EXPECTED_FILENAMES.length || missingOrDuplicate.length) {
      throw new Error(`Safety stop: expected exactly the six approved videos once each. Check: ${missingOrDuplicate.join(", ") || "unexpected rows"}. No playback files were generated.`);
    }

    const candidates: Array<{ row: any; sourcePath: string; existingPath: string | null }> = [];
    for (let index = 0; index < rows.length; index++) {
      const row = rows[index];
      const sourceBytes = await storage.get(row.storageKey);
      if (sourceBytes.length !== Number(row.byteSize) || sha256(sourceBytes) !== row.sha256) {
        throw new Error(`Original integrity check failed for ${row.originalName}; no derivative was generated for this item.`);
      }
      const sourcePath = join(tempRoot, `source-${index}.mp4`);
      await writeFile(sourcePath, sourceBytes, { flag: "wx", mode: 0o600 });
      const originalVideo = probe(sourcePath).streams?.find((stream: any) => stream.codec_type === "video");
      if (originalVideo?.codec_name !== "h264" || originalVideo?.profile !== "High 10" || originalVideo?.pix_fmt !== "yuv420p10le") {
        throw new Error(`The source ${row.originalName} no longer matches the approved H.264 High 10/yuv420p10le source. No playback files were generated.`);
      }

      const existing = await storage.getPlayback(row.storageKey);
      let existingPath: string | null = null;
      if (existing) {
        existingPath = join(tempRoot, `existing-${index}.mp4`);
        await writeFile(existingPath, existing, { flag: "wx", mode: 0o600 });
        assertCompatiblePlayback(probe(existingPath), row.originalName);
      }
      candidates.push({ row, sourcePath, existingPath });
      console.log(`بررسی شد: ${row.originalName} — فایل اصلی ${sourceBytes.length.toLocaleString("en-US")} bytes؛ SHA-256 اصلی مطابق دیتابیس است.`);
    }

    let created = 0;
    let reused = 0;
    for (let index = 0; index < candidates.length; index++) {
      const { row, sourcePath, existingPath } = candidates[index];
      if (existingPath) {
        reused++;
        console.log(`نسخهٔ پخش معتبر از قبل وجود دارد؛ بدون بازنویسی: ${row.originalName}`);
        continue;
      }

      const outputPath = join(tempRoot, `playback-${index}.mp4`);
      try {
        execFileSync("ffmpeg", [
          "-nostdin", "-hide_banner", "-loglevel", "error", "-y",
          "-i", sourcePath,
          "-map", "0:v:0", "-map", "0:a?",
          "-vf", "scale=w='min(1920,iw)':h='min(1920,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2,format=yuv420p",
          "-c:v", "libx264", "-preset", "medium", "-crf", "24", "-pix_fmt", "yuv420p", "-profile:v", "high",
          "-c:a", "copy", "-map_metadata", "-1", "-map_chapters", "-1", "-sn", "-dn",
          "-movflags", "+faststart", "-tag:v", "avc1", "-f", "mp4", outputPath,
        ], { encoding: "utf8", timeout: 15 * 60 * 1000, maxBuffer: 4 * 1024 * 1024 });
      } catch (error) {
        const detail = typeof error === "object" && error !== null && "stderr" in error ? String(error.stderr) : String(error);
        throw new Error(`FFmpeg could not create the playback copy for ${row.originalName}: ${detail}`);
      }

      const outputInfo = probe(outputPath);
      assertCompatiblePlayback(outputInfo, row.originalName);
      const playbackBytes = await readFile(outputPath);
      if (!playbackBytes.length || playbackBytes.length > MAX_MEDIA_BYTES || !verifyMediaSignature(playbackBytes, "video/mp4")) {
        throw new Error(`Generated playback MP4 for ${row.originalName} is empty, oversized, or has an invalid MP4 signature.`);
      }

      const stored = await storage.putPlayback(row.storageKey, playbackBytes);
      created++;
      console.log(`نسخهٔ پخش ساخته شد: ${row.originalName} — ${stored.byteSize.toLocaleString("en-US")} bytes؛ SHA-256: ${stored.sha256}`);
    }

    console.log(`
پایان: ${created} نسخهٔ جدید ساخته شد؛ ${reused} نسخهٔ معتبر قبلی بدون تغییر باقی ماند.`);
    console.log("فایل‌های اصلی، نام‌ها، اندازه‌ها و SHA-256 آن‌ها تغییر نکردند. هیچ رکورد دیتابیسی نیز نوشته یا به‌روزرسانی نشد.");
  } finally {
    await rm(tempRoot, { recursive: true, force: true });
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error("ساخت نسخه‌های پخش کامل نشد:", error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
