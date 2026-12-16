# Browser backup PostgreSQL preview — dry run only

## Scope and security boundary

`POST /api/admin/migration-preview` accepts the version 1 `salon2-browser-data-backup` JSON document produced by the browser exporter. The authenticated AdminPanel reads a selected `.json` file locally and posts its contents to this first-party, same-origin API only after explicit admin action. The backend processes the parsed request in memory and returns a privacy-reduced report. It does not save the request body, create temp files, access analytics, or contact any media URL. The interface warns against sending the confidential file to third parties.

The endpoint is protected by the existing exact-origin admin guard, HttpOnly admin session, and session CSRF token. It is `Cache-Control: no-store`, has an 8 MiB request limit, and has safe response handling for malformed JSON, invalid schema, oversize payloads, and database errors. Fastify request-body redaction remains enabled by the backend server logger configuration; this route never logs the body or caught database exception. Error responses contain only fixed messages and error codes.

Validation requires the format/application marker, schema version, envelope shape, exporter inventory/count consistency, supported LocalStorage key names, raw-string data values, and known value shapes. Each provided value is UTF-8 length and array-count checked against its integrity entry; every non-null SHA-256 is verified. A mismatched digest or length rejects the backup. A null digest is accepted only as unverifiable and explicitly downgrades validation status. Auth state and display-preference values cannot appear in the data payload. The preview never uses LocalStorage, IndexedDB, cookies, or an importer.

The report never returns customer names, phone numbers, emails, passwords, full media URLs, file names, raw record IDs, or raw differing values. Record references in comparison details are non-sensitive order-based labels; media reference labels are one-request random opaque tokens. Field conflict details name fields only. Unknown LocalStorage keys are counted, not echoed. Unknown property names are restricted to conservative identifier characters and values are never returned.

## Supported-key inventory and entity mapping plan

The supported key list is derived from the committed browser exporter contract: all 15 declared `STORAGE_KEYS` entries except `salon_auth_v2` (14 supported keys). The two direct UI preferences `salon-quality` and `solene-cinematic` are known omissions and are never included. Missing supported keys are valid and are reported; they are not treated as empty instructions to delete or replace database rows. Values present in the backup are raw JSON strings and are parsed only in transient memory for validation/comparison.

| Browser key | PostgreSQL comparison target | Explicit field/relationship plan | Dry-run limitation / no-write rule |
|---|---|---|---|
| `salon_categories_v2` | `ServiceCategory` | ID match; compare slug, Persian/English labels and descriptions, image/icon, parent, order/sortOrder, active/color, prices, duration and deposit fields. Check parent IDs against source and database category IDs. Also check unique slug conflicts. | Existing PostgreSQL catalog remains authoritative. Differences and IDs are reported without values; no update or insert proposed. |
| `salon_services_v2` | `LegacyService` | Validate explicit IDs and supported name/category/price/duration fields; preserve the legacy collection without inventing a conversion to a bookable category. | The dry-run compares/report fields without writing; importer mapping is insert-only and keeps this separate from `ServiceCategory`. |
| `salon_specialists_v2` | `Specialist`, `SpecialistCategory`, `WorkingHour`, `WorkingBreak`, `SpecialistDayOff` | Match explicit specialist ID; compare profile fields and category links. Compare weekly days, active state, clock strings against database minute values, breaks, and day-off ISO dates. Check category references. | Clock conversion is only a comparison normalization; no schedule/catalog mutation is proposed. Field conflicts identify field names only. |
| `salon_lookbook_v2` | `LookbookEntry` and related `MediaAsset` references | Match explicit ID; compare title/description, category/subcategory IDs, media type, image/before/after/video/thumbnail refs, featured/active flags and order. Check category refs, duplicate IDs and media fields. | A browser URL is not a media ID and does not prove bytes are in PostgreSQL storage. Unmapped URL-to-media relationships need review; no visibility changes or writes. |
| `salon_bookings_v2` | `Booking` | Compare `customerId` to legacy `Booking.customerId`; category/subcategory/service/specialist IDs; ISO date to PostgreSQL `date`; Jalali date, time slot, duration, status, total/deposit/remaining amounts, payment status, customer name/phone/email, notes, createdAt and updatedAt. | PII is compared only in memory. Every omitted source field is unverified; conflicts show field names only. No phone-based identity inference. |
| `salon_customers_v2` | `CustomerProfile` and `CustomerCredential` in the separate import workflow | Compare fullName, name, familyName, phone, email, avatar→avatarUrl, notes and createdAt. Check phone/email uniqueness collisions internally. | Read-only preview never compares plaintext with a hash or returns its value. Explicit import accepts only a supported customer role and non-empty password up to 1024 characters, then hashes it with the production salted scrypt format inside Commit. Never merge on name/phone/email. |
| `salon_history_v2` | `CustomerServiceHistory`, optional `Booking`, `ServiceCategory`, `Specialist`, private `MediaAsset` | Compare customer/booking/category/specialist IDs, ISO and Jalali dates, specialist/service names, description, pricePaid→pricePaidToman and status. beforeImage/afterImage compare URL strings to beforeImageUrl/afterImageUrl only. | Matching media URL strings do not verify stored bytes. Unmapped or absent source fields remain unverified. Empty list does not delete history; private visibility is never changed. |
| `salon_media_v2` | `MediaAsset`, `MediaUsage` | Match ID; filename→originalName, mimeType, altText and uploadedAt→createdAt are compared. | Browser URL has no trustworthy direct `MediaAsset` field; `sizeLabel` has no reliable byteSize conversion; `usedIn` labels do not encode MediaUsage tuples. All three are explicitly unverified; URL equality never asserts byte equality. No file access or visibility changes. |
| `salon_sections_v2` | `CmsSection` | Match ID and unique `key`; compare supported title/content, image/video refs, button, sort order, active/mode and background fields. Validate media paths. | Any media relationship needing ID-based storage resolution remains review-only. No CMS write. |
| `salon_settings_v2` | `SiteConfiguration`, `SitePhone`, `SiteSocialLink`, `SalonSettings`, `Holiday` | Compare each present top-level field. Scalar brand/location/SEO/WhatsApp/currency/work-hours-note fields map to `SiteConfiguration`; `phones[]` maps `label/value/tel/wa` to `SitePhone`; `socialLinks[]` maps platform/url/icon; global deposit fields map to `SalonSettings`; `holidays[]` maps ISO dates to `Holiday`. | Unknown fields and conflicting fields are reported by safe field name only. No field is silently discarded or written. |
| `salon_notifications_v2` | `CustomerNotification` | Match IDs, compare title/message/read/type fields, check customer ID dependencies. | Empty source is informational and does not remove PostgreSQL notifications. |
| `salon_audit_v2` | `ActivityLog` | Match IDs and compare action, entity, entityId, detail and timestamp→createdAt. Sensitive `detail` is compared in memory but never returned. | `userId` cannot be mapped reliably to actorAdminId versus actorCustomerId, so it is unverified. No raw detail/user identifiers in reports. Local audit history is not treated as a complete server log; empty source does not delete logs. |
| `salon_cms_v2` | `CmsSection`, site settings components, and `CmsHero` | Legacy sections are compared to `CmsSection`; settings use the mapping above; hero fields compare with `CmsHero`. Unknown compound/nested fields are listed by field name. | Import deduplicates identical section copies and reports disagreements as conflicts; differing settings sources are not resolved by precedence. Import remains a separate explicit operation. |
| `salon_non_brow_subs_cleanup_v1` | None | Validate boolean and report presence/type as provenance. | Not a business record and is never an instruction to clean database rows. |
| `salon_auth_v2` | None | Auth key is absent from the exporter data set and must remain absent in this API payload. | Authentication sessions/cookies and current-user state are never previewed or returned. |

The current `SiteSettings` type and the preview do not assume a fixed field count. Counts and unknown fields are derived from the selected JSON. Phone, social-link and holiday child counts are separately compared. This handles optional and unknown properties without hard-coding values from any one browser profile.

### Comparison status semantics

Every ID-matched entity report distinguishes:

- `exactFieldMatchCount`: only records where every declared source field is present, explicitly mapped, reliably comparable, and equal. It excludes any row with a conflict or an unverified field.
- `idMatchWithFieldConflictsCount`: ID matches with at least one mapped value mismatch.
- `idMatchIncompleteCount`: ID matches with omitted, unmapped, unsupported, or unverifiable fields. A row may have both conflicts and incompleteness; `comparisonStatusCounts` makes the overlap explicit.
- `missingIdCount`, `duplicateIdentifierCount`, and separate customer `identityConflictCount`; reference violations are reported separately in `references`.
- `unverifiedFields` plus opaque per-record `incompleteComparisons`; these contain field labels and generated record references only, never values.

Optional source properties that are absent are not presumed equal to PostgreSQL. Media path fields may produce a direct string conflict if URLs differ, but even identical URLs remain incomplete for byte equality. Customer `role` and legacy `password`, media `url/sizeLabel/usedIn`, and audit `userId` are deliberately unverified. Services and compound CMS data are explicitly unsupported/unmapped. All entities retain `importability: "not-assessed"` regardless of match status.

## Media and path inspection

The analyzer only examines strings in known image/video/thumbnail/media/url properties. It classifies data URLs, HTTP(S) URLs, app-relative paths, unsafe paths, and other strings. External URLs are never fetched. Data URL bytes are never decoded or uploaded. App-relative paths are checked only beneath the configured `public/` static-asset root (when available), with percent-decoding checks, traversal rejection, lexical containment, and real-path containment to prevent symlink escape. For local video references only, Preview performs bounded read-only metadata/header inspection: regular-file check, the 25 MiB import size bound, and up to 12 signature bytes to distinguish missing/unreadable, oversized, invalid-signature, and image-vs-video mismatches. It never returns file names or paths. No arbitrary filesystem locations are searched and no files are changed. `/api/media/:id` references are checked against matching PostgreSQL media IDs, but even a found ID does not prove stored bytes are intact or importable.

Responses show aggregate counts and opaque references for unsafe/missing paths, never path strings or full URLs. Private-history media is not made public. The report's visibility/upload/change counts remain zero because the preview has no media mutation methods.

## Anonymized actionable diagnostics

Role diagnostics are row-ordinal only. The backup validator permits `customer` or `admin`; the insert-only importer accepts a missing role (the source is already the customer collection) or exact `customer`, and rejects exact `admin` as `untrusted-role-not-imported`. No role alias is mapped and an admin identity is never demoted to a customer.

For media rows missing explicit `isPublic`/`everPublic`, Preview associates only exact source URL or media-ID references from supported content relationships. It reports anonymous media ordinals and safe evidence classes (`public`, `private`, or mixed), but deliberately does not infer flags: current public use cannot establish historical `everPublic`, and private-only use cannot prove `neverPublic`. Such rows stay unsupported until explicit policy is provided.

Local Lookbook/CMS/Hero video paths get anonymous collection/row/field references plus reason codes such as `public-static-file-not-found`, `media-signature-invalid`, `media-exceeds-size-limit`, `media-kind-mismatch-video-expected`, or `external-url-not-fetched`. Paths, URLs, filenames, identifiers and byte content are not included in diagnostics. Unsupported legacy standalone services get an ordinal and `no-direct-postgres-service-model`; this collection has no direct model and is not reinterpreted as current category data.

Settings show field-comparison conflicts separately from the computed count of independent source children that have no existing exact counterpart. Existing settings remain authoritative; Preview proposes no writes, and Plan/Commit remain separate explicit operations.

## Report contract

The structured response contains:

- `validation`: format/version, verified/unverifiable SHA-256 counts and validation status.
- `sourceCounts`, `auxiliarySourceCounts`, and `existingPostgresCounts`: derived from the submitted backup and read-only PostgreSQL counts.
- `entities`: ID matches, field conflict names, missing IDs, duplicate IDs, unique-field collisions, empty-source policy, no-import marker, and not-assessed importability per entity.
- `references`: aggregate unresolved dependency/reference counts by safe field label.
- `customerIdentityConflicts` and `passwordMigration`: opaque references and counts only; plaintext is never returned.
- `mediaPathAnalysis`: aggregate path classes, allowed static existence checks, unresolved/missing counts, and no-network/no-upload/no-visibility-change counters.
- `unknownFields`, `unknownLocalStorageKeyCount`, and `recordsCannotYetBeSafelyMapped` for explicit manual review.
- `noImportProposed: true`, `noDatabaseWritesPerformed: true`, and confirmation text `No database writes performed`.

Matching an ID is solely a comparison result. No item receives an “import-safe” status. Existing PostgreSQL rows remain authoritative until a separately reviewed migration phase.

## Synthetic report excerpt and evidence of no writes

The following is a shape-only example built exclusively from synthetic fixtures; it is not a real backup or a claim about any deployed database:

```json
{
  "sourceCounts": { "categories": 1, "specialists": 1, "bookings": 0, "customers": 1, "history": 0 },
  "existingPostgresCounts": { "categories": 1, "specialists": 1, "bookings": 7, "customers": 3, "history": 2 },
  "entities": {
    "categories": { "idMatchCount": 1, "exactFieldMatchCount": 0, "idMatchIncompleteCount": 1, "unverifiedFields": ["imageAssetBytes"], "fieldConflictCount": 0, "missingIdCount": 0, "duplicateIdentifierCount": 0, "noImportProposed": true },
    "bookings": { "idMatchCount": 0, "exactFieldMatchCount": 0, "fieldConflictCount": 0, "missingIdCount": 0, "emptySource": true, "emptySourceIsNotDeleteInstruction": true, "noImportProposed": true },
    "customers": { "identityConflictCount": 0, "exactFieldMatchCount": 0, "idMatchIncompleteCount": 1, "unverifiedFields": ["password", "role"], "eligibleCredentialRecordCount": 1, "credentialValuesReturned": false, "automaticMergeProposed": false }
  },
  "mediaPathAnalysis": { "externalNetworkRequestsMade": 0, "fileUploadsMade": 0, "visibilityChangesProposed": 0 },
  "noImportProposed": true,
  "noDatabaseWritesPerformed": true,
  "confirmation": "No database writes performed"
}
```

Synthetic automated evidence: `backend/tests/browserBackupPreview.test.ts` asserts `noDatabaseWritesPerformed`, the fixed confirmation string, and zero write attempts in the repository fixture. `backend/tests/browserBackupPreview.postgres.integration.test.ts` runs only when `CI=true` and `TEST_DATABASE_URL` targets a disposable PostgreSQL database; it wraps Prisma to reject write methods and asserts database counts are unchanged after preview. This audit did not run tests or contact a database; CI is the required disposable-PostgreSQL integration gate. Endpoint tests additionally exercise synthetic origin/admin/CSRF, error redaction, no-store and body-size behavior.

## Owner-review items that remain

1. The importer preserves supported legacy services separately from bookable categories; unsupported or conflicting compound CMS shapes need owner review rather than precedence guesses.
2. An export captures current raw browser values and cannot reconstruct pre-export values already transformed by an older app version.
3. Browser media URLs and `MediaItem.usedIn` labels do not prove PostgreSQL `MediaUsage` or durable asset bytes. External/unavailable URLs and absent local files need owner decisions; no external fetch is attempted.
4. Specialist clock strings, Jalali/ISO booking dates, amounts, categories, seed/demo rows, and browser/server IDs are validated against explicit mapping rules; unresolved records remain unsupported/conflicted rather than being forced in.
5. Customer phone/email matches can be shared or stale. No ownership inference, identity merge, or admin elevation is permitted; supported customer credentials are salted-scrypt hashed only during explicit Commit.
6. `SiteSettings` and legacy CMS values may not cover all server configuration fields; unsupported or conflicting optional data requires owner review.
7. LocalStorage has no atomic cross-tab snapshot. Preserve the original profile and avoid concurrent writes during export where practical.
8. No actual browser backup is embedded in tests or source control. Preview/Plan counts derive from the exact selected upload.

## No-write guarantee

The **dry-run preview operation** uses only Prisma `count`, `findMany`, and `findUnique` reads. It calls no `create`, `update`, `delete`, `upsert`, raw execution, transaction, migration or seed APIs and never writes the selected file to disk or LocalStorage/IndexedDB. Import is provided by a distinct authenticated, CSRF-protected, exact-origin, digest-bound, confirmation-gated endpoint; it is insert-only, transactional, idempotent, hashes eligible credentials, preserves media visibility policy, and stores post-commit verification status. No user backup or production import is part of these tests. A real profile is not migrated until its authorized Commit response reports `verification.status === "verified"`; empty-source/no-op plans are not completion.
