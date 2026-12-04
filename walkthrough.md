# Security Summary

## Authentication, Request Verification & Tenant Isolation
- **Exact Origin Check**: Mutating requests under `/api` validate exact origin hostname equality against the expected server host (or require the custom `X-Requested-With: XMLHttpRequest` header), blocking subdomain or host-prefix spoofing such as `host.evil.com`.
- **Clean Auth vs. Resource Error Separation**: Route guards return `401` strictly for missing or invalid authentication credentials, while missing or malformed resource IDs return `404` instead of leaking `500` database errors or misreporting them as session failures.
- **Strict Cross-Tenant Scoping**: Calendars, Memory Walls, invitations, member lists, themes, and custom backgrounds are resolved strictly from authenticated user ownership or active resource membership—never falling back to another tenant's default calendar when a user has zero calendars.
- **Safe Ownership Transfer**: Ownership transfers for both Calendars and Memory Walls separate UUID lookup from case-insensitive email lookup, cleanly remove stale collaborator records for the incoming owner, and demote the previous owner to collaborator editor.
- **Per-Resource Family Session Binding**: Invitation and family passphrase sessions are strictly bound to their target resource ID, verified live against revocation/expiration/access-mode state on every request, and immediately invalidated when revoked or switched away from passphrase mode.

## Invitations, Collaboration & Global Appearance Separation
- **Atomic Concurrency & Re-Accept Role Synchronization**: Invitation acceptance runs transactionally (row-locked PostgreSQL function in Supabase; serialized lock in local mode), enforces numeric `max_uses` caps under concurrent load, supports `NULL` Unlimited links, and updates existing collaborator permissions (clearing custom theme privileges if downgraded to `viewer`).
- **Global Appearance Isolation**: Platform-wide Brand Studio endpoints require platform `admin` role (`403` for standard users) and remain isolated from per-calendar and per-memory-wall themes.

## Private Media Delivery & Upload Hardening
- **Magic-Byte Inspection & Format Enforcement**: Uploaded photos and custom backgrounds are validated by binary file signature across all 9 supported image formats (JPEG, PNG, WebP, AVIF, HEIC, HEIF, GIF, BMP, TIFF) up to 20 MB (`413` on oversize, `400` on invalid/spoofed files), with animated GIF and WebP frames preserved cleanly.
- **Private Bucket & Signed Responsive Variants**: Private media URLs and generated responsive image tiers (`thumb_320`, `small_640`, `mobile_1080`, `tablet_1440`, `desktop_1920`) use HMAC-signed URLs and serve true `Content-Type` headers, while future-dated locked days strip all photo URLs and `variants` (`null`) on public responses and return `403` if queried directly.

---

## PoC Verification

1. **Automated Multi-Tenant & Security Suite (`npx tsx tests/audit-multi-tenant.mts`)**
   - Ran against an isolated Express API instance (`createApiApp()`) backed by a temporary local data directory (`/tmp/lm-audit-*`, cleaned up after completion) without modifying production Supabase records:
     - **CSRF Spoofing**: Verified `POST /api/calendars` without `X-Requested-With` or with spoofed `Origin: http://127.0.0.1:<port>.evil.example` returned `403`.
     - **Empty Personal Workspace**: Verified newly signed-up user with zero resources received `200 { noCalendar: true, settings: null }` on `/api/admin/overview` and could not read/modify another user's Calendar or Memory Wall (`403`).
     - **Malformed Identifiers**: Verified invalid UUIDs on `/api/public/calendar?calendarId=not-a-uuid`, `/api/memory-walls/not-a-uuid`, and `/api/admin/overview?calendarId=not-a-uuid` returned `404`, and `POST /api/admin/days/NaN/photo` returned `400`.
     - **RBAC & Transfer**: Verified `viewer` cannot edit/customize theme (`403`), `editor` can edit content but needs owner permission toggle (`can_customize_theme`) for theme changes, re-accepting a `viewer` invite clears prior `can_customize_theme`, member/link revocation immediately blocks access, and email/ID ownership transfer switches owner controls on both Calendars and Memory Walls.
     - **Invitation Concurrency & Unlimited**: Verified 4 concurrent accepts against `max_uses: 2` yielded exactly 2 `200` and 2 `409`; Unlimited (`max_uses: null`) accepted multiple users, skipped blank display name safely, returned `403` when revoked, and `410` when expired.
     - **Media & Locked Days**: Verified text payload claiming `image/jpeg` returned `400`, >20 MB returned `413`, 1200x900 PNG generated `thumb_320`/`mobile_1080` WebP+AVIF variants returning `200` with matching `Content-Type` (and `403` on tampered signature), animated 2-frame GIF served `image/gif`, BMP custom background succeeded (`201`), and future-dated Day 24 returned `photo_url: null`, `variants: null` on public endpoint and `403` if queried via public media URL.

2. **TypeScript, Production Build & Live Read-Only Checks**
   - `npm run build` (`vite build`) and `npm run lint` (`tsc --noEmit`) both exited cleanly with zero errors.
   - Read-only HTTP checks against the restarted local dev server (`http://127.0.0.1:3000`, connected to live Supabase) confirmed: `/api/health` (`200`, `storage: supabase`), `/api/public/calendar` (`200`, `requires_access: true`), `/api/admin/overview` unauthenticated (`401`), `/api/admin/global-appearance` unauthenticated (`401`), `/api/memory-walls/not-a-uuid` (`404`), and `POST /api/calendars` missing CSRF header (`403`).
