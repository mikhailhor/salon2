import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { buildApp } from "../src/app.ts";
import { SalonService } from "../src/services/salonService.ts";
import { BrowserBackupMediaAuditService, classifyMediaAuditReference } from "../src/services/browserBackupMediaAuditService.ts";
import { BACKUP_KEYS, SUPPORTED_BACKUP_KEYS } from "../src/services/browserBackupPreviewService.ts";

const sourceBytes = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]);
const source = {
  sha256: createHash("sha256").update(sourceBytes).digest("hex"),
  byteSize: sourceBytes.length,
  mimeType: "image/jpeg",
};
function candidate(overrides: Record<string, unknown> = {}) {
  return {
    id: "asset-exact-1", sha256: source.sha256, byteSize: source.byteSize, mimeType: source.mimeType,
    storedBytesStatus: "available" as const, storedHash: source.sha256, storedByteSize: source.byteSize,
    storedMimeType: source.mimeType, visibilityFlagsPresent: true, ...overrides,
  };
}
function classify(overrides: Record<string, unknown> = {}) {
  return classifyMediaAuditReference({ source, candidates: [candidate()], currentFk: null, usageMediaIds: [], ...overrides } as Parameters<typeof classifyMediaAuditReference>[0]);
}

test("byte-for-byte exact media match is only a candidate when FK and usages are empty", () => {
  assert.deepEqual(classify(), { status: "exact-match-safe-link-candidate", exactCandidateIds: ["asset-exact-1"], conflict: false });
});

test("same stored metadata with different actual hash is hash-mismatch", () => {
  const result = classify({ candidates: [candidate({ storedHash: "f".repeat(64) })] });
  assert.equal(result.status, "hash-mismatch");
});

test("missing source file is reported without claiming an asset match", () => {
  const result = classify({ source: null, sourceMissing: true });
  assert.equal(result.status, "source-file-missing");
});

test("more than one exact asset is ambiguous", () => {
  const result = classify({ candidates: [candidate(), candidate({ id: "asset-exact-2" })] });
  assert.equal(result.status, "multiple-exact-candidates");
  assert.deepEqual(result.exactCandidateIds, ["asset-exact-1", "asset-exact-2"]);
});

test("exact media already linked is reported separately from an unlinked candidate", () => {
  assert.equal(classify({ currentFk: "asset-exact-1" }).status, "exact-match-already-linked");
});

test("existing non-empty FK is never proposed for replacement", () => {
  const result = classify({ currentFk: "asset-other" });
  assert.equal(result.status, "existing-relation-conflict");
  assert.equal(result.conflict, true);
});

test("MediaUsage without the matching FK is treated as a relation conflict", () => {
  const result = classify({ usageMediaIds: ["asset-exact-1"] });
  assert.equal(result.status, "existing-relation-conflict");
});

test("MediaUsage pointing at a different asset is a relation conflict", () => {
  const result = classify({ currentFk: "asset-exact-1", usageMediaIds: ["asset-other"] });
  assert.equal(result.status, "existing-relation-conflict");
});

test("external URL is never fetched or classified as a verified match", () => {
  const result = classify({ external: true });
  assert.equal(result.status, "external-url-not-verified");
  assert.deepEqual(result.exactCandidateIds, []);
});

test("exact bytes with absent explicit visibility flags remain visibility-unknown", () => {
  const result = classify({ candidates: [candidate({ visibilityFlagsPresent: false })] });
  assert.equal(result.status, "visibility-unknown");
});

test("exact content with inconsistent MediaAsset metadata is not an exact match", () => {
  const result = classify({ candidates: [candidate({ mimeType: "image/png" })] });
  assert.equal(result.status, "metadata-mismatch");
});

test("missing MediaAsset record is distinguished from missing stored bytes", () => {
  assert.equal(classify({ candidates: [] }).status, "asset-record-missing");
  assert.equal(classify({ candidates: [candidate({ storedBytesStatus: "missing" })] }).status, "stored-bytes-missing");
});

function makeBackup(image: string) {
  const values: Record<string, unknown> = Object.fromEntries(SUPPORTED_BACKUP_KEYS.map((key) => [key, []]));
  values[BACKUP_KEYS.settings] = {};
  values[BACKUP_KEYS.cmsContent] = {};
  values[BACKUP_KEYS.cleanupMarker] = true;
  values[BACKUP_KEYS.lookbook] = [{ id: "lookbook-fixture-1", titleFa: "Fixture", categoryId: "fixture-category", mediaType: "single", image }];
  const localStorage = Object.fromEntries(Object.entries(values).map(([key, value]) => [key, JSON.stringify(value)]));
  const exportedKeys = Object.keys(localStorage);
  const integrity = Object.fromEntries(exportedKeys.map((key) => {
    const raw = localStorage[key], parsed = JSON.parse(raw);
    return [key, { byteLength: Buffer.byteLength(raw), topLevelArrayCount: Array.isArray(parsed) ? parsed.length : null, sha256: createHash("sha256").update(raw).digest("hex") }];
  }));
  const excludedKeys = [BACKUP_KEYS.auth, "salon-quality", "solene-cinematic"];
  return {
    format: "salon2-browser-data-backup", schemaVersion: 1,
    metadata: { application: "salon2", exportedAt: "2036-01-02T03:04:05.000Z", applicationVersion: null, commitId: null, readOnly: true },
    data: { localStorage },
    inventory: {
      localStorage: { supportedKeys: [...SUPPORTED_BACKUP_KEYS], exportedKeys, missingKeys: [], excludedKeys: excludedKeys.map((key) => ({ key, present: false, reason: "Fixture omission." })), unresolvedKeys: [] },
      sessionStorage: { inspected: true, observedKeyNames: [], excludedValuesReason: "Values not read." },
      indexedDB: { status: "not-present", databaseNames: [], excludedDataReason: "Contents not opened." },
      otherBrowserSources: [],
    },
    counts: { supportedStorageKeys: SUPPORTED_BACKUP_KEYS.length, exportedStorageKeys: exportedKeys.length, missingStorageKeys: 0, excludedStorageKeys: excludedKeys.length, unresolvedStorageKeys: 0 },
    integrity, warnings: [],
  };
}

test("service hashes actual source and MediaAsset bytes, emits no path, and performs only reads", async () => {
  const readCalls: string[] = [];
  const sourceReader = { async read(path: unknown) { readCalls.push(String(path)); return { bytes: sourceBytes, sha256: source.sha256, byteSize: source.byteSize, mimeType: source.mimeType, filename: "private-name.jpg" }; } };
  const storage = { async get(key: string) { assert.equal(key, "storage-fixture"); return sourceBytes; } };
  const repository = {
    async readSnapshot(refs: any[], sourceHashes: string[]) {
      assert.equal(refs.length, 1);
      assert.deepEqual(sourceHashes, [source.sha256]);
      return {
        lookbook: [{ id: "lookbook-fixture-1", imageMediaId: null }], sections: [], hero: null,
        assets: [{ id: "asset-exact-1", storageKey: "storage-fixture", sha256: source.sha256, byteSize: BigInt(source.byteSize), mimeType: source.mimeType, isPublic: false, everPublic: false }],
        usages: [], assetScanComplete: true, assetScanReason: null,
      };
    },
  };
  const report = await new BrowserBackupMediaAuditService(repository, storage, sourceReader).audit(makeBackup("/private/path/photo.jpg"));
  assert.equal(report.details[0].status, "exact-match-safe-link-candidate");
  assert.equal(report.databaseWritesPerformed, false);
  assert.equal(report.sourceBackupStored, false);
  assert.equal(report.externalNetworkRequestsMade, 0);
  assert.deepEqual(readCalls, ["/private/path/photo.jpg"]);
  const serialized = JSON.stringify(report);
  assert.equal(serialized.includes("/private/path/photo.jpg"), false);
  assert.equal(serialized.includes("private-name.jpg"), false);
});

test("media audit endpoint enforces CSRF origin and admin authentication before examining a backup", async () => {
  let audits = 0;
  const app = buildApp(new SalonService({} as never), {
    adminAuth: { async authenticate() { return null; } } as never,
    browserBackupMediaAudit: { async audit() { audits++; throw new Error("must not run unauthenticated"); } } as never,
    allowedAdminOrigins: ["https://admin.example.test"],
  });
  try {
    const originBlocked = await app.inject({ method: "POST", url: "/api/admin/media-reference-audit", headers: { "content-type": "application/json" }, payload: "{}" });
    assert.equal(originBlocked.statusCode, 403);
    const response = await app.inject({ method: "POST", url: "/api/admin/media-reference-audit", headers: { origin: "https://admin.example.test", "content-type": "application/json" }, payload: "{}" });
    assert.equal(response.statusCode, 401);
    assert.equal(audits, 0);
    assert.equal(response.headers["cache-control"], "no-store");
  } finally { await app.close(); }
});

test("service does not call the source reader for external URLs", async () => {
  let sourceReads = 0;
  const repository = { async readSnapshot() { return { lookbook: [{ id: "lookbook-fixture-1", imageMediaId: null }], sections: [], hero: null, assets: [], usages: [], assetScanComplete: true, assetScanReason: null }; } };
  const service = new BrowserBackupMediaAuditService(repository, { async get() { throw new Error("must not be called"); } }, { async read() { sourceReads++; return null; } });
  const report = await service.audit(makeBackup("https://example.invalid/private.jpg"));
  assert.equal(sourceReads, 0);
  assert.equal(report.details[0].status, "external-url-not-verified");
  assert.equal(JSON.stringify(report).includes("https://example.invalid/private.jpg"), false);
});
