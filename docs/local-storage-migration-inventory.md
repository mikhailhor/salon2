# Browser backup and storage inventory

## Current source-of-truth status

This document describes the current application and the legacy browser backup format; it is not evidence about any user's browser profile. The audited business UI is API-backed: `src/context/DataContext.tsx` reads durable state from PostgreSQL APIs and reports API failure rather than hydrating domain state from LocalStorage or falling back to seeds. Current `AuthContext` is also server-session/API backed. The old LocalStorage collections remain relevant as possible historical browser backups, but are not the current persistence path. `storage.ts` still declares their key names and generic read/write helpers; their declaration alone does not establish active usage. Two presentation preferences remain in LocalStorage: `salon-quality` and `solene-cinematic`.

## Export contract

`src/lib/browserDataExport.ts` and `tests/browserDataExport.test.ts` define the exporter. On an explicit administrator action it reads supported LocalStorage values as raw strings, without parsing or rewriting values in the payload, and downloads a JSON file locally. Per-key UTF-8 byte length, optional top-level array count, and optional SHA-256 are metadata; unavailable Web Crypto produces a warning rather than changing the raw value. The export is not an atomic cross-key snapshot.

The exporter includes all keys declared in `STORAGE_KEYS` except `salon_auth_v2`. It never reads that auth value. `salon-quality` and `solene-cinematic` are recognized exclusions; their values are not read. Unknown LocalStorage values are not read/exported; only key names and safe reason codes are reported. It enumerates sessionStorage key names without reading values, and may enumerate IndexedDB database names without opening databases. Cookies, in-memory auth state, and Cache Storage are not exported. Keep the original browser profile intact; compare repeated exports if concurrent tabs may be changing data.

**Confidentiality:** `salon_customers_v2` is among the supported legacy keys. Its raw JSON may contain plaintext legacy passwords and customer PII. Treat the resulting backup as highly confidential, encrypt it in transit/at rest, restrict access, and retain it only under the owner's approved policy. The importer does not return or persist plaintext credentials; eligible passwords are hashed during explicit Phase 1 Commit. Never send backup contents to third parties or attach them to tickets.

## Legacy source-key inventory

The key list below is an export-format inventory, not a statement that current React contexts read/write these keys. Exact key names originate in `src/lib/storage.ts`; export inclusion/exclusion is derived in `browserDataExport.ts`.

| Key | Legacy contents / migration note |
|---|---|
| `salon_categories_v2` | Legacy category records and parent/category references. Exact IDs and relations require validation. |
| `salon_services_v2` | Legacy service collection. It is preserved as a distinct legacy collection when supported; it is not reinterpreted as bookable categories. |
| `salon_specialists_v2` | Specialist profiles and category/schedule references. IDs and normalized schedule fields require validation. |
| `salon_lookbook_v2` | Lookbook content and image/video references. URLs do not prove bytes are in durable media storage. |
| `salon_bookings_v2` | Booking/customer contact, category, specialist, schedule and payment fields. No ownership inference by name/phone/email. |
| `salon_customers_v2` | Customer profiles and possibly legacy plaintext passwords. Highly confidential; only safe customer identities and credentials are importable. No administrator elevation. |
| `salon_history_v2` | Customer/booking/category/specialist and media relations. Exact foreign keys and private-media policy must validate. |
| `salon_media_v2` | Legacy media metadata and URL/data-URL references. Only verified bytes and explicit visibility policy are eligible in Phase 1; unknown visibility is handled separately by Phase 2. |
| `salon_sections_v2` | Legacy CMS section records and media references. |
| `salon_settings_v2` | Legacy settings. Import planning reports component counts and does not expose values. |
| `salon_notifications_v2` | Notifications; exact customer profile IDs required. |
| `salon_audit_v2` | Legacy audit entries; user identity is retained only as provenance, not elevated to a server actor. |
| `salon_auth_v2` | Excluded. The value is never read or exported. |
| `salon_cms_v2` | Legacy compound CMS shape, if present; handled only through supported field mappings. |
| `salon_non_brow_subs_cleanup_v1` | Legacy migration marker; included as raw provenance if present. |

## Safety boundary and evidence

- Export is local-only: no fetch/upload, no storage writes/deletes, no LocalStorage mutation, and no backup persistence by the exporter.
- Preview and Plan are distinct, authenticated, read-only server operations. Phase 1 Commit and Phase 2 Commit are separate explicit administrator actions, each bound to the exact selected backup digest and confirmation phrase. Both are insert-only; existing rows are never overwritten or deleted to resolve conflicts.
- Phase 1 verification is a durable read-back result. Phase 2 requires a verified Phase 1 ledger for the same backup digest and has its own recovery ledger and checks.
- The repository has no actual browser backup. Synthetic fixtures and passing tests can establish implementation behavior only; they cannot establish that a particular profile was exported, imported, or verified.

See [`storage-cutover-inventory.md`](./storage-cutover-inventory.md) for field-level mapping, schema constraints and current API-backed application state; [`browser-backup-dry-run-preview.md`](./browser-backup-dry-run-preview.md) for Preview semantics; and [`phase2-media-preservation.md`](./phase2-media-preservation.md) for the separate media workflow.
