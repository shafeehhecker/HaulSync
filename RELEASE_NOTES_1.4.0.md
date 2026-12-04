Release Notes
Version: 1.4.0
Date: November 2026

⚠️ Upgrading from 1.3? Back up your database and follow docs/UPGRADING-1.4.md before deploying. Existing databases need a one-time migration baseline step (see "Database migrations were missing" below).

🔴 Critical Fixes
Database migrations were missing — fresh installs had no tables
The repository shipped without a prisma/migrations folder, so the documented setup step `prisma migrate deploy` did nothing on a new install and the app had no tables to work with. Two migrations are now committed: a baseline that reproduces the 1.3 schema exactly, and the 1.4 changes. The backend container now applies migrations automatically on start. Existing 1.3 databases mark the baseline as applied once (one command) and then upgrade normally.

Proof of Delivery files could never be opened
Uploads were written to a path relative to the process's working directory, but the download endpoint read from a different absolute path, so stored PODs were never found. The UI also linked straight to /uploads, which the server deliberately does not serve. Both sides now use a single upload directory (configurable via UPLOAD_DIR), and the shipment page loads POD images through the authenticated download endpoint.

Seeded demo companies rejected on every form
Validators required company IDs to be UUIDs, but the seed data uses readable IDs such as seed-trans-001. Adding a driver for a seeded transporter, or a shipment, vehicle or invoice that used a seeded company, returned 422. IDs are now validated by format (letters, digits, - and _), which accepts both UUIDs and seed IDs.

🔴 Data Integrity Fixes
Tracking events could move shipments backwards
Any tracking event mapped straight to a status, so a late DEPARTED or RESUMED event could flip a delivered or arrived shipment back to IN_TRANSIT. Status transitions are now forward-only along the shipment lifecycle, and cancelled or delivered shipments are never changed by tracking events.

Vehicle document expiry dates could never be saved
Insurance, PUC, fitness and permit expiry fields existed in the schema but were stripped by the fleet create and update routes, and the form had no inputs for them. All four now save from the API and the new vehicle edit dialog.

RFQ bidding closed after the first quote
The first quote set the RFQ to QUOTED, and the quote endpoint only accepted OPEN RFQs, so every other transporter was locked out. RFQs now accept quotes while OPEN or QUOTED, expired RFQs reject new quotes, and an RFQ can no longer be awarded twice (409).

Updating an RFQ with notes crashed
The update route wrote a notes field that doesn't exist on the RFQ model, returning 500. Notes are now saved to the RFQ description.

Invoice and shipment statuses were not validated
Any string was accepted as a status. Both are now checked against the allowed values, and setting an invoice to PAID stamps paidDate automatically.

Company types BROKER and CONSIGNEE rejected
The schema supports them, but the validator only allowed SHIPPER, TRANSPORTER and BOTH.

Duplicate shipment numbers under load
Shipment numbers used only the last 6 digits of the timestamp. A random suffix now prevents collisions when shipments are created at the same moment.

🟡 Functional Fixes
"Resumed" tracking event always failed
The shipment page offered RESUMED, but the API's allowlist didn't include it, so it returned 422.

On-Time Rate on the dashboard was fake
The card was hard-coded to "92%, +3% vs last month". It now shows the real on-time delivery percentage for the last 30 days, compared with the previous 30.

Revenue trend grouped by exact timestamp
The 7-day revenue query grouped invoices by createdAt to the millisecond, producing one bucket per invoice. It now returns 7 calendar-day totals.

Add Vehicle failed when no company was selected
An empty dropdown sent "", which failed UUID validation. Empty optional fields are now treated as "not set".

Search boxes and filters stretched full width
The global input style overrode Tailwind width classes, so fixed-width search boxes and filters filled the whole row. Width utilities now apply.

Rate limit too low for normal use
200 requests per 15 minutes per IP was easy to hit in a busy office behind one IP. Raised to 600 (configurable). Integrations get their own per-key limits.

✨ New Features
Integrations: Webhooks, Slack and Microsoft Teams
New Integrations page (admins). Subscribe any endpoint to 13 events: shipment created, status changed, delayed, delivered, tracking update, POD uploaded, RFQ created/quoted/awarded/cancelled, invoice created/status changed, and compliance expiring. Every delivery is signed (HMAC-SHA256) so receivers can verify it, retried automatically from 1 minute up to 12 hours, and logged with a one-click retry. Choose Slack or Teams format to post readable messages straight into a channel.

API Keys
Connect ERP, WMS or GPS systems with scoped API keys (X-API-Key header). Seven permission scopes, optional expiry, optional restriction to one company, and last-used tracking. Keys are shown once and stored only as a hash. Anything a key isn't explicitly allowed to do is denied, including all admin pages. Integrations use the stable /api/v1 prefix, and a full OpenAPI 3.1 spec is served at /api/openapi.json. Shipments created with your own externalRef are never duplicated, so ERP retries are safe.

GPS / Telematics Tracking
GPS devices and fleet platforms can push vehicle positions (single or up to 500 per request). HaulSync stores each vehicle's last position, marks shipments as departed when the vehicle starts moving, adds a tracking update every 15 minutes, and detects arrival automatically within 2 km of the destination. Fleet shows a live "last seen" indicator with a map link.

Notification Center
A bell in the top bar with live updates and unread count. Managers are alerted to delayed shipments, disputed invoices and expiring documents. Transporters are told about new RFQs and awards. Shipment creators hear about deliveries and PODs. Optional email through any SMTP provider.

Automatic Delay Detection
Shipments that pass their expected delivery date are flagged and alerted once. A "Delayed only" filter and a Delayed badge appear on the shipments list.

Compliance Center
New sidebar page listing vehicle insurance, PUC, fitness and permit, driver licences, and e-way bills on moving shipments that are expired or due soon. Managers and the owning transporter are notified at 30, 7 and 1 day before expiry and on expiry. Transporters only see their own fleet.

Public Tracking Links
Share a read-only tracking page with your consignee from any shipment. It shows status, ETA, journey and last GPS position, and never shows prices, phone numbers or notes. Links can be revoked or regenerated at any time.

Audit Log
New admin page recording logins, password changes, user, vehicle and driver changes, API key and webhook management, exports and imports, and every shipment, RFQ and invoice event, with the user, IP address and API key used.

CSV Import and Export
Bulk-import vehicles and drivers from CSV with a validation preview that lists errors by line. Nothing is saved unless every row is valid, and existing records are updated rather than duplicated. Export the full shipment, vehicle, driver and invoice lists (not just the visible page), with protection against spreadsheet formula injection.

Real KPIs on the Dashboard
New cards for delayed shipments, compliance alerts, average transit days and freight spend with cost per km and per tonne-km. A new KPI endpoint adds procurement metrics: quotes per RFQ, award rate and savings vs base price.

Live Shipment Page
Shipment details update in real time while open, with a Live indicator. Upload PODs directly from the page, see the vehicle's last GPS fix, and see whether each tracking event came from a person, the API or GPS.

🔒 Security
Viewers could post tracking events
Any logged-in user, including read-only viewers, could add tracking events. Tracking is now limited to operators and above, plus transporters.

Webhook SSRF protection
In production, webhook URLs must use https, and addresses on private, loopback or cloud-metadata networks are blocked unless an administrator explicitly allows them.

Weak JWT secret accepted in production
The API now refuses to start in production if JWT_SECRET is missing or shorter than 32 characters.

🛠 Platform
Health checks: /ready now checks the database, alongside /health. Every response carries a request ID, logs are structured JSON in production, and the server shuts down cleanly on SIGTERM.
Background jobs (webhook retries, delay detection, compliance scans) are safe to run on multiple API replicas.
Node.js 20 LTS (Node 18 is end-of-life). Containers run as a non-root user with a built-in health check, and nginx sends security headers.
New unit test suite. CI now runs the tests, applies migrations to a real PostgreSQL, checks for schema drift, and checks that the seed can run twice.
The frontend main bundle shrank from 818 kB to 151 kB by splitting out vendor libraries.

📚 Documentation
CHANGELOG.md, docs/UPGRADING-1.4.md (upgrade steps), docs/INTEGRATIONS.md (webhooks, API keys, GPS, email, public links, with signature-verification code for Node.js and Python), and the new endpoints in docs/API.md.
