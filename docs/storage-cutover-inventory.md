# Browser-data import and PostgreSQL cutover inventory

**Current status:** the application’s durable business state is read from PostgreSQL APIs and the administrator has a digest-bound, review/confirmation-gated, insert-only import workflow for validated browser backups. No user backup has been imported by this work. The checked-in migrations and the PostgreSQL integration suite run only against the disposable CI database. Never apply them, seed, or import against a user database without separate operational approval and a verified backup.

## Runtime source of truth

`src/context/DataContext.tsx` loads catalog, Lookbook, CMS, settings and authenticated customer/admin projections from APIs. It does not read/write durable business data through localStorage or fall back to seeds when the API is unavailable. Mutations update React state only after the API returns successfully. The category and specialist mutation methods that previously changed only DataContext arrays were removed; their AdminPanel editors use authenticated API endpoints. Booking creation uses the booking API; administrator status changes, customer-profile writes, history, media, CMS, holidays and settings use server APIs. Open forms, selected tabs, navigation and booking drafts remain transient in-memory UI state.

Authentication uses the customer/admin API sessions; `salon_auth_v2` is excluded from backup/import and legacy role/password snapshots are not trusted. The only app-owned localStorage preferences retained are `salon-quality` and `solene-cinematic` (display/performance preferences, not business records).

## Source-key inventory and import disposition

| Browser source | Database destination | Current disposition and conditions |
|---|---|---|
| `salon_categories_v2` | `ServiceCategory` | Importable when IDs/slugs are unique, fields valid and parent is an existing or planned top-level category. Category images accept only safe bundled `/images/...` paths. Existing rows are never overwritten. |
| `salon_services_v2` | `LegacyService` | Importable as a distinct legacy collection, not converted into bookable categories. Optional category FK must exist. This preserves service identity without inventing booking semantics. |
| `salon_customers_v2` | `CustomerProfile` | Importable only for valid customer records with unique exact ID/phone/email. `password` is ignored and never becomes a credential; any non-customer role is unsupported. Avatar can only be a safe bundled image path. No phone/name/email-based identity merge occurs. |
| `salon_specialists_v2` | `Specialist`, `SpecialistCategory`, `WorkingHour`, `WorkingBreak`, `SpecialistDayOff` | Importable with exact category IDs, seven valid weekdays, valid times/breaks and valid distinct ISO day-off dates. Image paths are limited to safe bundled `/images/...` assets. |
| `salon_bookings_v2` | `Booking` | Importable only when root category, exact child (if present), `serviceId`, specialist, monetary values, date and schedule fields validate. `serviceId` must equal the selected subcategory, or the root category when no subcategory is selected. A profile link is set only through an exact customer-profile ID; unresolved/guest identity remains unlinked. |
| `salon_history_v2` | `CustomerServiceHistory` | Importable with an exact customer and valid category/specialist. A `bookingId` is accepted only when that exact booking exists (or is a planned candidate), its `customerProfileId` exactly equals the history customer, dates match, any supplied specialist matches, and the history category/service is one of that booking’s exact root/subcategory/service IDs. Guest bookings cannot validate customer history. Before/after media must have an exact private, never-public media relation. |
| `salon_lookbook_v2` | `LookbookEntry`, `MediaAsset`, `MediaUsage` | Importable for `single`, `beforeAfter` and `video` items when the root category and exact child relation are valid. Image, before/after, thumbnail and video media require exact media IDs and public/ever-public policy; video media is stored in `LookbookEntry.videoMediaId`. URL-only or external content is not inferred as an uploaded asset. |
| `salon_media_v2` | `MediaAsset` | Importable only when the source contains strict base64 bytes, allowed/verified MIME signature, size bounds, explicit `isPublic` and `everPublic`, and a configured durable storage service. Media without bytes or visibility history is unsupported. Existing imported media links are registered in `MediaUsage`. |
| `salon_sections_v2` and `salon_cms_v2.sections` | `CmsSection`, `MediaUsage` | Importable when IDs/keys and supported fields validate. Duplicate copies are deduplicated only when identical; differing copies are reported as conflicts. Public image/video fields require exact public media IDs. |
| `salon_settings_v2` and `salon_cms_v2.settings` | `SiteConfiguration`, `SitePhone`, `SiteSocialLink`, `SalonSettings`, `Holiday` | Importable when settings shapes, child fields and ISO holiday dates validate. Conflicting duplicate settings representations are not resolved by precedence. Existing settings/holiday conflicts are not overwritten. |
| `salon_cms_v2.hero` | `CmsHero`, `MediaUsage` | Importable when supported hero fields validate and referenced image/video media is exact, public and historically public. |
| `salon_notifications_v2` | `CustomerNotification` | Importable only for an exact existing or planned customer-profile ID. No reassignment by contact details. |
| `salon_audit_v2` | `ActivityLog` | Importable as legacy audit entries while retaining the source `userId` only as legacy provenance; it is never elevated to an admin/customer actor FK. New server-side import audit entries are separate. |
| `salon_auth_v2` | None | Excluded. No browser session, role, password or token import. |
| `salon_non_brow_subs_cleanup_v1` | None | Boolean migration marker only; never an instruction to delete or mutate records. |
| `salon-quality`, `solene-cinematic` | None | Local UI preferences; not business data and not part of the import manifest. |
| `sessionStorage`, IndexedDB values, cookies, Cache Storage/service-worker data | None | Session values and IndexedDB contents are not read/imported. Inventory may report names/status only. HttpOnly auth cookies remain server-managed. |

All entities are insert-only. Malformed, unknown-field, duplicate, conflicting, dangling or unsupported rows stay out of the transaction and are classified in the plan. The import never overwrites/deletes existing rows, resolves guest ownership by guess, creates credentials, or treats a URL as media bytes.

## Relationship checks and transaction boundaries

Planning reads the database and reports candidates without writes. In addition to FK existence, it checks category-root/subcategory parentage, booking service selection, and history-to-booking customer profile, date, specialist and category/service identity. These checks are repeated inside the serializable commit transaction after row locks on relevant existing categories, specialists, customers and bookings. If a database relation changes after planning, the commit aborts and rolls back rather than inserting a stale relation. Media visibility is also locked and revalidated. The transaction is idempotent by backup SHA-256 and writes an import ledger/audit row only after successful inserts.

## UI/API mutation audit

- Category create/update/deactivate/reorder UI invokes authenticated category APIs; the React list is updated from server responses only after success.
- Specialist profile, category assignment, activation, schedule and days-off UI invokes authenticated specialist APIs and uses returned database records.
- Booking submission uses the public booking API; admin state transitions use the authenticated transition API. No amount/payment mutation or booking deletion is exposed through DataContext.
- Customer account/profile and dossier reads are scoped to the authenticated customer/admin APIs. Profile and notes writes use the respective customer/admin endpoints.
- Lookbook, history, media, section ordering/content, site configuration and holiday mutations use authenticated API endpoints. File content is uploaded as bytes and referenced by server media IDs; history media is private.
- The removed category/specialist-only DataContext mutations had no remaining consumers; no local-only mutation method is exported for those entities.

## Deliberately unsupported or deferred

- Admin/customer browser auth snapshots, plaintext passwords, session tokens and role elevation.
- Unknown keys/fields, malformed values, IndexedDB data, sessionStorage values, cookies and third-party browser state.
- External media URLs, local paths outside the allow-listed bundled `/images/` paths, data URLs without proven bytes, MIME-signature mismatches, missing visibility history, and media whose ownership/privacy relationship is ambiguous.
- Guest-booking-to-customer inference or history linked to a guest, mismatched customer/date/specialist/category/service relations, and subcategories whose `parentId` does not equal the selected root.
- Legacy service rows are kept in `LegacyService`; they are not silently recast as bookable `ServiceCategory` rows.
- No overwrite, delete, automatic merge or rollback of pre-existing database rows is part of this import flow.

## Safety and verification

CI provisions an ephemeral PostgreSQL service, applies the repository migrations only to that disposable database, runs PostgreSQL integration tests, and fails if any backend test is skipped. It also performs both TypeScript checks, both production builds and whitespace validation. The CI summary is the evidence for the final test counts on the current commit. Local developer test runs without `TEST_DATABASE_URL` are not evidence that PostgreSQL integration tests ran.

No user database, local migration/seed command, real browser import or localStorage mutation is part of this code change. The plan/commit endpoints are administrator-session, CSRF and exact-origin protected; import remains explicit and confirmation-gated.
