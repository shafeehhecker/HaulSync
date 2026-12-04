# Changelog

All notable changes to HaulSync are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/).

## [1.4.0] — 2026-11-28 · "Connected Freight"

1.4 opens HaulSync up to the rest of a logistics stack (ERP, WMS, GPS/telematics,
Slack and Teams), automates exception management, and fixes several 1.3 defects.
**Upgrading from 1.3? Read [docs/UPGRADING-1.4.md](docs/UPGRADING-1.4.md) first** —
it covers a one-time database baseline step.

### Added — Integrations
- **Outbound webhooks.** Subscribe any HTTPS endpoint to 13 domain events
  (`shipment.*`, `tracking.event_added`, `pod.uploaded`, `rfq.*`, `invoice.*`,
  `compliance.expiring`). Includes HMAC-SHA256 signatures (`X-HaulSync-Signature`,
  Stripe-style `t=…,v1=…` with replay window), a persisted delivery log, automatic
  retries with exponential backoff (1m → 12h, 7 attempts), manual redelivery,
  secret rotation, and auto-disable after 20 consecutive failures.
- **Slack and Microsoft Teams** delivery formats. Pick a format per webhook and it
  sends a readable chat message instead of the raw JSON.
- **API keys** for system-to-system access (`X-API-Key`). Seven scopes, optional
  expiry, optional binding to one company, and last-used tracking. Keys are stored
  only as SHA-256 hashes and shown once. The policy is default-deny: keys never reach
  admin, user or integration-management endpoints.
- **GPS / telematics ingestion** at `POST /api/v1/integrations/telematics/ping`,
  single or batched up to 500 pings. Vehicles are matched by registration number or
  GPS device ID. It stores the vehicle's last position, auto-creates `DEPARTED`
  events, throttles GPS tracking events (one per 15 min per shipment, configurable),
  and detects **geofence arrival** at the destination.
- **Versioned API prefix `/api/v1`** and an **OpenAPI 3.1 spec** at
  `/api/openapi.json`.
- **Idempotent shipment creation** via `externalRef`, so an ERP can safely retry
  the same create call.
- **Integrations admin page**: webhooks, API keys, delivery logs and a developer
  guide.

### Added — Operations
- **Notification center**: in-app bell with live Socket.io push, read/unread state
  and deep links. Optional **email** through any SMTP relay. Covers delays,
  deliveries, PODs, new RFQs for transporters, quotes, awards, disputed invoices
  and compliance.
- **Automatic delay detection**: shipments past their ETA are flagged, alerted
  once, and filterable ("Delayed only").
- **Compliance center**: expiry tracking for vehicle insurance, PUC, fitness and
  permit, driver licences, and e-way bills on moving shipments. Alerts go out at
  30/7/1/0 days. Transporters see only their own fleet.
- **Public tracking links**: a revocable, read-only page for consignees at
  `/track/:token`. It shows status, ETA, journey and last GPS fix, and never shows
  prices, phone numbers or notes. The registration number is masked.
- **Audit log** (admin): logins, password changes, user/vehicle/driver changes,
  API key and webhook management, exports and imports, plus every domain event.
  Each entry records the IP and the API key used.
- **CSV import** for vehicles and drivers: dry-run validation with per-line errors,
  all-or-nothing writes, and upsert by registration/licence number.
  **Server-side CSV export** of all rows (not just the visible page) for shipments,
  vehicles, drivers and invoices, with formula-injection protection.
- **Real KPIs** (`GET /api/analytics/kpis`): on-time delivery %, average transit
  days, freight spend, cost per km and per tonne-km, and procurement metrics (quotes
  per RFQ, award rate, savings vs base price), each compared with the prior period.
- **Live shipment page**: updates over Socket.io, POD upload from the UI, a GPS
  last-seen panel with a map link, and an event source badge (GPS/API).
- Fleet: document expiry fields, GPS device ID, last-seen indicator and an edit
  dialog. Drivers: licence expiry.

### Added — Platform
- `/ready` readiness probe (checks the DB) next to the `/health` liveness probe.
  Request IDs (`X-Request-Id`), structured JSON logs in production, graceful
  SIGTERM shutdown, and a fail-fast check on weak `JWT_SECRET` in production.
- Background scheduler with **PostgreSQL advisory locks**, so it is safe with
  multiple API replicas.
- **Prisma migrations are now committed** (1.3 had none, so
  `prisma migrate deploy` was a no-op). The backend container applies them on
  start.
- Unit test suite (`npm test`, 19 tests). CI now runs the tests, applies
  migrations to a real PostgreSQL, checks for schema drift, and checks that the
  seed is idempotent.
- Hardened images: Node 20 LTS (Node 18 is end-of-life), a non-root user, tini
  for signal handling, a `HEALTHCHECK`, and nginx security headers.
- Vendor chunk splitting in the frontend build: the main bundle went from 818 kB
  to 151 kB.

### Changed
- Tracking events only move shipment status **forward**. A late `RESUMED` or
  `IN_TRANSIT` event no longer pulls an arrived or delivered shipment backwards.
- RFQs stay open for bids while `QUOTED`. In 1.3 the first quote closed bidding
  to every other transporter. Expired RFQs reject new quotes, and an RFQ can no
  longer be awarded twice.
- Setting an invoice to `PAID` stamps `paidDate` automatically. Invoice and
  shipment statuses are validated.
- Rate limits: 600 requests per 15 min per user IP (was 200). API keys get their
  own buckets, and telematics has a dedicated per-minute limiter.
- Shipment numbers include a random suffix to avoid collisions under load.

### Fixed
- **POD files could not be viewed.** The upload and download paths resolved to
  different directories, and the UI linked to an unserved `/uploads` URL. Both now
  use one `UPLOAD_DIR`, and the UI fetches PODs through the authenticated endpoint.
- **Seeded companies could not be used**: drivers, vehicles, shipments and
  invoices rejected IDs like `seed-trans-001` because validators required UUIDs.
- The "Add Vehicle" form failed when no company was selected (an empty string
  failed UUID validation).
- Updating an RFQ with `notes` crashed with a 500 (the field doesn't exist; it now
  maps to `description`).
- The `RESUMED` tracking event offered in the UI was rejected by the API.
- The dashboard "On-Time Rate" was hard-coded to 92%.
- The 7-day revenue trend grouped by exact timestamp (one bucket per invoice).
  It now groups by calendar day.
- Vehicle insurance, PUC, fitness and permit dates could not be set through the
  API or UI.
- Company types `BROKER` and `CONSIGNEE` were rejected by validation even though
  the schema supports them.
- Tailwind width utilities on inputs were overridden, so search boxes and filters
  stretched full-width.
- Viewers could post tracking events. Tracking is now limited to operators and
  above, plus transporters.

### Security
- SSRF protection for webhooks: https only in production, and private, loopback
  and link-local targets are blocked unless `WEBHOOK_ALLOW_PRIVATE=true`.
- API keys are blocked from all admin surfaces. Share links and notifications
  require an interactive session.
- Socket.io authenticates in middleware, and each user gets a private
  notification room.

## [1.3.0]
- Baseline for 1.4. No published release notes; see git history.

## [1.1.0] — 2026-06
- **Critical:** a safe parse of `localStorage` stops the startup crash, the missing
  login/me/change-password handlers were restored, and a shared Prisma client ends
  connection-pool exhaustion.
- **Data integrity:** `shipperCompanyId` mismatch (RFQ and shipment create returned
  422), company GSTIN/contact not saved, driver address fields dropped, empty-string
  foreign keys.
- **Functional:** tracking event allowlist, `location` default, status mapping for
  all event types, pagination limit raised to 200, 401 redirect storm, network-error
  message.
- **New:** invoice printing, Reports page (invoice and shipment reports with CSV
  export), Settings page (profile and change password).
