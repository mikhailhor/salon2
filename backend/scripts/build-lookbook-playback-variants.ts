import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { chmod, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { createPrismaClient } from "../src/db.js";
import { MAX_MEDIA_BYTES, LocalMediaStorageService, verifyMediaSignature } from "../src/services/mediaStorageService.js";

const PLAYBACK_VARIANT = "compat-h264-8bit-v1";
const ACCEPTED_INPUT_CONTAINERS: Record<string, string[]> = {
  "video/mp4": ["mp4", "mov"],
  "video/quicktime": ["mov"],
  "video/webm": ["webm", "matroska"],
};

type LookbookRow = { id: string; mediaType: string; videoMediaId: string | null };
type AssetRow = { id: string; storageKey: string; mimeType: string; byteSize: bigint | number; sha256: string; isPublic: boolean; everPublic: boolean };
type UsageRow = { mediaId: string; entityType: string; entityId: string; field: string };
type HistoryRow = { beforeMediaId: string | null; afterMediaId: string | null };
type CandidateSnapshot = {
  videoLookbooks: LookbookRow[];
  relatedLookbooks: LookbookRow[];
  assets: AssetRow[];
  usages: UsageRow[];
  privateHistory: HistoryRow[];
  quarantinedStorageKeys: string[];
};
type Candidate = { asset: AssetRow; lookbookIds: string[] };
type Skipped = { reason: string };
type ProbeFailure = { stage: "existing_derivative" | "generated_output"; reasons: string[]; metadata: CompatibleOutputDiagnostics["metadata"] };
type Summary = { candidates: number; ready: number; succeeded: number; reused: number; skipped: number; errors: number; skipReasons: Record<string, number>; probeFailures: ProbeFailure[] };
type ProbeInfo = {
  streams?: Array<{ codec_type?: string; codec_name?: string; profile?: string; pix_fmt?: string; bits_per_raw_sample?: string | number; width?: number; height?: number }>;
  format?: { format_name?: string; duration?: string | number };
};
type MediaTools = {
  probe(path: string): ProbeInfo;
  transcode(source: string, destination: string): void;
};
type RunOptions = {
  snapshot: CandidateSnapshot;
  storage: Pick<LocalMediaStorageService, "get" | "getPlayback" | "putPlayback">;
  apply: boolean;
  tools: MediaTools;
  onStatus?: (status: "ready" | "reused" | "created" | "skipped" | "error", reason?: string) => void;
};

function sha256(bytes: Buffer) { return createHash("sha256").update(bytes).digest("hex"); }
function asSize(value: bigint | number) {
  const size = typeof value === "bigint" ? Number(value) : value;
  return Number.isSafeInteger(size) && size >= 0 ? size : null;
}
function bump(counts: Record<string, number>, key: string) { counts[key] = (counts[key] ?? 0) + 1; }

export function assertTargetDatabase(name: string | undefined) {
  if (name !== "salon_dev") throw new Error("Safety stop: playback build is restricted to the salon_dev database.");
}

/** Pure relation gate. Quarantined storage keys are metadata-only exclusions; their bytes are never read. */
export function selectLookbookPlaybackCandidates(snapshot: CandidateSnapshot): { candidates: Candidate[]; skipped: Skipped[] } {
  const assetById = new Map(snapshot.assets.map((asset) => [asset.id, asset]));
  const lookbookById = new Map(snapshot.relatedLookbooks.map((row) => [row.id, row]));
  const quarantined = new Set(snapshot.quarantinedStorageKeys.filter(Boolean));
  const usageByMedia = new Map<string, UsageRow[]>();
  const usageByEntry = new Map<string, UsageRow[]>();
  for (const usage of snapshot.usages) {
    usageByMedia.set(usage.mediaId, [...(usageByMedia.get(usage.mediaId) ?? []), usage]);
    if (usage.entityType === "lookbook") usageByEntry.set(usage.entityId, [...(usageByEntry.get(usage.entityId) ?? []), usage]);
  }
  const historyMedia = new Set(snapshot.privateHistory.flatMap((row) => [row.beforeMediaId, row.afterMediaId].filter((id): id is string => Boolean(id))));
  const skipped: Skipped[] = [];
  const selected = new Map<string, Candidate>();

  for (const lookbook of snapshot.videoLookbooks) {
    const mediaId = lookbook.videoMediaId;
    if (!mediaId) { skipped.push({ reason: "missing_video_media_id" }); continue; }
    const asset = assetById.get(mediaId);
    if (!asset) { skipped.push({ reason: "missing_media_asset" }); continue; }
    if (quarantined.has(asset.storageKey)) { skipped.push({ reason: "quarantined_storage_key" }); continue; }
    if (lookbook.mediaType !== "video") { skipped.push({ reason: "inconsistent_lookbook_type" }); continue; }
    if (!asset.isPublic || !asset.everPublic) { skipped.push({ reason: "visibility_not_public_history" }); continue; }
    if (!asset.mimeType.startsWith("video/") || !ACCEPTED_INPUT_CONTAINERS[asset.mimeType]) { skipped.push({ reason: "unsupported_mime" }); continue; }
    const exactUsage = snapshot.usages.filter((usage) => usage.mediaId === mediaId && usage.entityType === "lookbook" && usage.entityId === lookbook.id && usage.field === "video");
    if (exactUsage.length !== 1) { skipped.push({ reason: "missing_or_duplicate_video_usage" }); continue; }

    const assetUsages = usageByMedia.get(mediaId) ?? [];
    const relatedEntries = snapshot.relatedLookbooks.filter((row) => row.videoMediaId === mediaId);
    const badDirectRelation = relatedEntries.some((referenced) => {
      const usagesForEntry = (usageByEntry.get(referenced.id) ?? []).filter((usage) => usage.field === "video");
      return referenced.mediaType !== "video" || usagesForEntry.length !== 1 || usagesForEntry[0]?.mediaId !== mediaId;
    });
    const badLookbookUsage = assetUsages.some((usage) => {
      if (usage.entityType !== "lookbook" || usage.field !== "video") return false;
      const referenced = lookbookById.get(usage.entityId);
      return !referenced || referenced.mediaType !== "video" || referenced.videoMediaId !== mediaId;
    });
    if (badDirectRelation || badLookbookUsage) { skipped.push({ reason: "contradictory_lookbook_usage" }); continue; }
    const targetVideoUsages = (usageByEntry.get(lookbook.id) ?? []).filter((usage) => usage.field === "video");
    if (targetVideoUsages.length !== 1 || targetVideoUsages[0]?.mediaId !== mediaId) { skipped.push({ reason: "contradictory_entry_usage" }); continue; }
    if (historyMedia.has(mediaId) || assetUsages.some((usage) => usage.entityType === "customerHistory")) { skipped.push({ reason: "private_history_use" }); continue; }

    const existing = selected.get(mediaId);
    if (existing) existing.lookbookIds.push(lookbook.id);
    else selected.set(mediaId, { asset, lookbookIds: [lookbook.id] });
  }
  return { candidates: [...selected.values()], skipped };
}

export type CompatibleOutputDiagnostics = {
  valid: boolean;
  reasons: string[];
  metadata: {
    videoCodec: string | null;
    pixelFormat: string | null;
    bitDepth: number | null;
    bitDepthSource: "ffprobe" | "pixel_format" | "unknown";
    profile: string | null;
    width: number | null;
    height: number | null;
    formatNames: string[];
    audioCodecs: string[];
    durationSeconds: number | null;
  };
};

/** Return only allowlisted technical metadata and stable reason codes (never paths or file/database identifiers). */
export function diagnoseCompatibleOutput(info: ProbeInfo): CompatibleOutputDiagnostics {
  const streams = info.streams ?? [];
  const video = streams.find((stream) => stream.codec_type === "video");
  const audio = streams.filter((stream) => stream.codec_type === "audio");
  const formatNames = String(info.format?.format_name ?? "").split(",").filter(Boolean);
  const rawBitDepth = video?.bits_per_raw_sample === undefined ? null : Number(video.bits_per_raw_sample);
  const reportedBitDepth = rawBitDepth !== null && Number.isInteger(rawBitDepth) && rawBitDepth > 0 ? rawBitDepth : null;
  const inferredBitDepth = video?.pix_fmt === "yuv420p" ? 8 : null;
  const bitDepth = reportedBitDepth ?? inferredBitDepth;
  const bitDepthSource: CompatibleOutputDiagnostics["metadata"]["bitDepthSource"] = reportedBitDepth !== null ? "ffprobe" : inferredBitDepth !== null ? "pixel_format" : "unknown";
  const width = Number.isInteger(video?.width) ? Number(video?.width) : null;
  const height = Number.isInteger(video?.height) ? Number(video?.height) : null;
  const durationValue = Number(info.format?.duration);
  const durationSeconds = Number.isFinite(durationValue) && durationValue > 0 ? durationValue : null;
  const reasons: string[] = [];

  if (!video || video.codec_name !== "h264") reasons.push("video_codec_not_h264");
  if (video?.pix_fmt !== "yuv420p") reasons.push("pixel_format_not_yuv420p");
  if (bitDepth !== 8) reasons.push("bit_depth_not_8_or_unknown");
  if (video?.profile && /10/i.test(video.profile)) reasons.push("profile_10_bit_incompatible");
  if (width === null || height === null || width <= 0 || height <= 0 || width > 1920 || height > 1920) reasons.push("dimensions_invalid_or_over_1920");
  if (!formatNames.includes("mp4")) reasons.push("mp4_format_missing");
  if (audio.some((stream) => stream.codec_name !== "aac")) reasons.push("audio_codec_not_aac");
  if (durationSeconds === null) reasons.push("duration_invalid_or_missing");

  return {
    valid: reasons.length === 0,
    reasons,
    metadata: {
      videoCodec: video?.codec_name ?? null,
      pixelFormat: video?.pix_fmt ?? null,
      bitDepth,
      bitDepthSource,
      profile: video?.profile ?? null,
      width,
      height,
      formatNames,
      audioCodecs: audio.map((stream) => stream.codec_name ?? "unknown"),
      durationSeconds,
    },
  };
}

export function inspectCompatibleOutput(info: ProbeInfo): boolean {
  return diagnoseCompatibleOutput(info).valid;
}

export function hasFastStartMp4(bytes: Buffer): boolean {
  let offset = 0;
  let moovOffset = -1;
  let mdatOffset = -1;
  while (offset + 8 <= bytes.length) {
    let boxSize = bytes.readUInt32BE(offset);
    const boxType = bytes.toString("ascii", offset + 4, offset + 8);
    let headerSize = 8;
    if (boxSize === 1) {
      if (offset + 16 > bytes.length) return false;
      const extended = bytes.readBigUInt64BE(offset + 8);
      if (extended > BigInt(Number.MAX_SAFE_INTEGER)) return false;
      boxSize = Number(extended);
      headerSize = 16;
    } else if (boxSize === 0) boxSize = bytes.length - offset;
    if (boxSize < headerSize || offset + boxSize > bytes.length) return false;
    if (boxType === "moov") moovOffset = offset;
    if (boxType === "mdat") mdatOffset = offset;
    offset += boxSize;
  }
  return offset === bytes.length && moovOffset >= 0 && mdatOffset >= 0 && moovOffset < mdatOffset;
}

function inspectSource(info: ProbeInfo, mimeType: string): boolean {
  const streams = info.streams ?? [];
  const video = streams.find((stream) => stream.codec_type === "video");
  const audio = streams.filter((stream) => stream.codec_type === "audio");
  const formats = String(info.format?.format_name ?? "").split(",");
  const allowed = ACCEPTED_INPUT_CONTAINERS[mimeType] ?? [];
  return Boolean(video?.codec_name && video.pix_fmt && allowed.some((container) => formats.includes(container)) && Number(video.width) > 0 && Number(video.height) > 0 && Number(info.format?.duration) > 0 && audio.every((stream) => stream.codec_name));
}

export function transcodeCompatiblePlayback(source: string, destination: string): void {
  execFileSync("ffmpeg", [
    "-nostdin", "-hide_banner", "-loglevel", "error", "-y", "-i", source,
    "-map", "0:v:0", "-map", "0:a?",
    "-vf", "scale=w='min(1920,iw)':h='min(1920,ih)':in_range=auto:out_range=tv:force_original_aspect_ratio=decrease:force_divisible_by=2,format=yuv420p",
    "-c:v", "libx264", "-preset", "medium", "-crf", "24", "-pix_fmt", "yuv420p", "-profile:v", "high", "-color_range", "tv",
    "-c:a", "aac", "-b:a", "128k", "-map_metadata", "-1", "-map_chapters", "-1", "-sn", "-dn",
    "-movflags", "+faststart", "-tag:v", "avc1", "-fs", String(MAX_MEDIA_BYTES), "-f", "mp4", destination,
  ], { encoding: "utf8", timeout: 15 * 60 * 1000, maxBuffer: 4 * 1024 * 1024 });
}

function defaultTools(): MediaTools {
  return {
    probe(path) {
      const output = execFileSync("ffprobe", ["-v", "error", "-show_streams", "-show_format", "-of", "json", path], { encoding: "utf8", timeout: 60_000, maxBuffer: 2 * 1024 * 1024 });
      return JSON.parse(output) as ProbeInfo;
    },
    transcode: transcodeCompatiblePlayback,
  };
}

export async function processLookbookPlaybackCandidates(options: RunOptions): Promise<Summary> {
  const selection = selectLookbookPlaybackCandidates(options.snapshot);
  const summary: Summary = { candidates: options.snapshot.videoLookbooks.length, ready: 0, succeeded: 0, reused: 0, skipped: selection.skipped.length, errors: 0, skipReasons: {}, probeFailures: [] };
  for (const item of selection.skipped) bump(summary.skipReasons, item.reason);
  for (const candidate of selection.candidates) {
    const { asset } = candidate;
    const originalSize = asSize(asset.byteSize);
    if (!originalSize || originalSize > MAX_MEDIA_BYTES) {
      summary.skipped++; bump(summary.skipReasons, "invalid_original_size"); options.onStatus?.("skipped", "invalid_original_size"); continue;
    }
    let original: Buffer;
    try { original = await options.storage.get(asset.storageKey); }
    catch { summary.skipped++; bump(summary.skipReasons, "original_missing"); options.onStatus?.("skipped", "original_missing"); continue; }
    if (original.length !== originalSize) {
      summary.skipped++; bump(summary.skipReasons, "original_size_mismatch"); options.onStatus?.("skipped", "original_size_mismatch"); continue;
    }
    if (sha256(original) !== asset.sha256) {
      summary.skipped++; bump(summary.skipReasons, "original_sha256_mismatch"); options.onStatus?.("skipped", "original_sha256_mismatch"); continue;
    }
    if (!verifyMediaSignature(original, asset.mimeType)) {
      summary.skipped++; bump(summary.skipReasons, "original_mime_signature_mismatch"); options.onStatus?.("skipped", "original_mime_signature_mismatch"); continue;
    }

    const workspace = await mkdtemp(join(tmpdir(), "salon2-lookbook-playback-"));
    try {
      await chmod(workspace, 0o700);
      const sourcePath = join(workspace, "source.bin");
      await writeFile(sourcePath, original, { flag: "wx", mode: 0o600 });
      let sourceInfo: ProbeInfo;
      try { sourceInfo = options.tools.probe(sourcePath); }
      catch { summary.errors++; options.onStatus?.("error", "source_probe_failed"); continue; }
      if (!inspectSource(sourceInfo, asset.mimeType)) {
        summary.skipped++; bump(summary.skipReasons, "source_container_or_metadata_invalid"); options.onStatus?.("skipped", "source_container_or_metadata_invalid"); continue;
      }

      let existing: Buffer | null;
      try { existing = await options.storage.getPlayback(asset.storageKey); }
      catch { summary.errors++; options.onStatus?.("error", "existing_derivative_read_failed"); continue; }
      if (existing) {
        if (existing.length > MAX_MEDIA_BYTES || !verifyMediaSignature(existing, "video/mp4") || !hasFastStartMp4(existing)) {
          summary.skipped++; bump(summary.skipReasons, "existing_derivative_requires_manual_review"); options.onStatus?.("skipped", "existing_derivative_requires_manual_review"); continue;
        }
        const existingPath = join(workspace, "existing.mp4");
        await writeFile(existingPath, existing, { flag: "wx", mode: 0o600 });
        let existingDiagnostics: CompatibleOutputDiagnostics | null = null;
        try { existingDiagnostics = diagnoseCompatibleOutput(options.tools.probe(existingPath)); } catch { /* Corrupt/unsupported derivatives are never replaced. */ }
        if (existingDiagnostics?.valid) { summary.reused++; options.onStatus?.("reused"); }
        else {
          summary.skipped++; bump(summary.skipReasons, "existing_derivative_requires_manual_review");
          if (existingDiagnostics) summary.probeFailures.push({ stage: "existing_derivative", reasons: existingDiagnostics.reasons, metadata: existingDiagnostics.metadata });
          options.onStatus?.("skipped", "existing_derivative_requires_manual_review");
        }
        continue;
      }

      summary.ready++;
      options.onStatus?.("ready");
      if (!options.apply) continue;
      const outputPath = join(workspace, "playback.mp4");
      try { options.tools.transcode(sourcePath, outputPath); }
      catch { summary.errors++; options.onStatus?.("error", "ffmpeg_failed"); continue; }
      let outputStat;
      try { outputStat = await stat(outputPath); }
      catch { summary.errors++; options.onStatus?.("error", "ffmpeg_output_missing"); continue; }
      if (!outputStat.isFile() || outputStat.size <= 0 || outputStat.size > MAX_MEDIA_BYTES) {
        summary.errors++; options.onStatus?.("error", "derivative_size_limit"); continue;
      }
      const derivative = await readFile(outputPath);
      if (!verifyMediaSignature(derivative, "video/mp4") || !hasFastStartMp4(derivative)) {
        summary.errors++; options.onStatus?.("error", "derivative_signature_invalid"); continue;
      }
      let outputDiagnostics: CompatibleOutputDiagnostics | null = null;
      try { outputDiagnostics = diagnoseCompatibleOutput(options.tools.probe(outputPath)); } catch { /* Report as invalid output below without leaking low-level diagnostics. */ }
      if (!outputDiagnostics?.valid) {
        summary.errors++;
        if (outputDiagnostics) summary.probeFailures.push({ stage: "generated_output", reasons: outputDiagnostics.reasons, metadata: outputDiagnostics.metadata });
        else summary.probeFailures.push({ stage: "generated_output", reasons: ["ffprobe_failed_or_invalid_json"], metadata: { videoCodec: null, pixelFormat: null, bitDepth: null, bitDepthSource: "unknown", profile: null, width: null, height: null, formatNames: [], audioCodecs: [], durationSeconds: null } });
        options.onStatus?.("error", "derivative_probe_invalid"); continue;
      }
      try {
        await options.storage.putPlayback(asset.storageKey, derivative);
        summary.succeeded++; options.onStatus?.("created");
      } catch {
        // putPlayback uses atomic create-if-absent; an existing derivative is never overwritten.
        summary.errors++; options.onStatus?.("error", "derivative_create_conflict_or_storage_failure");
      }
    } finally {
      await rm(workspace, { recursive: true, force: true });
    }
  }
  return summary;
}

async function readDatabaseSnapshot(prisma: any): Promise<CandidateSnapshot> {
  return prisma.$transaction(async (tx: any) => {
    const videoLookbooks = await tx.lookbookEntry.findMany({ where: { mediaType: "video" }, select: { id: true, mediaType: true, videoMediaId: true }, orderBy: { id: "asc" } }) as LookbookRow[];
    const entryIds = videoLookbooks.map((row) => row.id);
    const mediaIds = [...new Set(videoLookbooks.map((row) => row.videoMediaId).filter((id): id is string => Boolean(id)))];
    const [assets, usages, relatedLookbooks, privateHistory, quarantined] = mediaIds.length
      ? await Promise.all([
        tx.mediaAsset.findMany({ where: { id: { in: mediaIds } }, select: { id: true, storageKey: true, mimeType: true, byteSize: true, sha256: true, isPublic: true, everPublic: true } }),
        tx.mediaUsage.findMany({ where: { OR: [{ mediaId: { in: mediaIds } }, ...(entryIds.length ? [{ entityType: "lookbook", entityId: { in: entryIds } }] : [])] }, select: { mediaId: true, entityType: true, entityId: true, field: true } }),
        tx.lookbookEntry.findMany({ where: { OR: [{ videoMediaId: { in: mediaIds } }, ...(entryIds.length ? [{ id: { in: entryIds } }] : [])] }, select: { id: true, mediaType: true, videoMediaId: true } }),
        tx.customerServiceHistory.findMany({ where: { OR: [{ beforeMediaId: { in: mediaIds } }, { afterMediaId: { in: mediaIds } }] }, select: { beforeMediaId: true, afterMediaId: true } }),
        // Select only opaque storage keys to ensure quarantined objects are excluded before any file I/O.
        tx.quarantinedMediaAsset.findMany({ where: { storageKey: { not: null } }, select: { storageKey: true } }),
      ])
      : [[], [], [], [], await tx.quarantinedMediaAsset.findMany({ where: { storageKey: { not: null } }, select: { storageKey: true } })];
    return { videoLookbooks, assets, usages, relatedLookbooks, privateHistory, quarantinedStorageKeys: quarantined.map((row: { storageKey: string }) => row.storageKey) };
  }, { isolationLevel: "RepeatableRead", timeout: 30_000 });
}

async function main() {
  const args = process.argv.slice(2);
  if (args.some((arg) => arg !== "--apply") || args.filter((arg) => arg === "--apply").length > 1) throw new Error("Only the optional --apply flag is supported.");
  const apply = args.includes("--apply");
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL must be provided in the process environment; no env file is loaded.");
  const prisma = await createPrismaClient();
  try {
    const databases = await prisma.$queryRaw`SELECT current_database() AS name` as Array<{ name: string }>;
    assertTargetDatabase(databases[0]?.name);
    const snapshot = await readDatabaseSnapshot(prisma);
    const storage = new LocalMediaStorageService();
    const summary = await processLookbookPlaybackCandidates({ snapshot, storage, apply, tools: defaultTools(), onStatus(status, reason) {
      if (reason) console.log(`${status}: ${reason}`);
    } });
    console.log(JSON.stringify({ mode: apply ? "apply" : "dry-run", variant: PLAYBACK_VARIANT, ...summary }, null, 2));
    if (!apply) console.log("Dry-run only: no derivative was generated or stored. Re-run with --apply to create eligible derivatives.");
    console.log("No database rows or visibility settings are changed; originals are read-only and derivatives use create-if-absent storage.");
  } finally {
    await prisma.$disconnect();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(() => {
    // Do not echo ORM/ffmpeg diagnostics: a lower-level error can contain connection details or paths.
    console.error("Playback variant job stopped safely. No database records were changed; review runtime configuration privately.");
    process.exitCode = 1;
  });
}
