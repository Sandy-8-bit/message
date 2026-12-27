# WhatsApp Bulk Messaging — Final Project Requirements for Codex

**Version:** 1.0 · **Status:** Approved functional scope; provider credentials and sample workbook to be supplied during setup.

## 1. Instructions to Codex

Implement the complete production-ready application inside the existing latest Next.js project. Do not initialize another project, change the selected package manager, downgrade framework versions, or replace working configuration unnecessarily. Inspect package.json, the existing source structure and environment first. Follow these requirements as the source of truth. Implement all screens, APIs, database migrations, authentication, Fast2SMS integration, reliable dispatch, tracking, error states, and deployment instructions. Do not stop at a static mockup. Never use fabricated production responses or mark an integration complete without a real test; use explicit fixtures only in development and tests. Do not send real messages or spend wallet balance without admin confirmation.

### Allowed stack (strict)
- Existing Next.js (App Router), React, TypeScript; use Next.js route handlers for backend APIs.
- Tailwind CSS exclusively for styling; use native HTML controls and small reusable React components.
- TanStack Query for server-state fetching, mutations, polling and cache invalidation; React local state for UI-only state.
- Supabase PostgreSQL, Supabase Auth, Supabase Storage only when required for message media, and Supabase database-native extensions for durable dispatch.
- Official Supabase JS/SSR packages, an approved Excel reader/writer (prefer one maintained ExcelJS dependency for .xlsx), native fetch and Node.js standard APIs.
- Vercel for deployment; Fast2SMS WhatsApp API as the sole messaging provider.
- No Shadcn, MUI, Bootstrap, Redux, Zustand, Prisma, Drizzle, Express, Redis, external queue services, separate server, extra UI kits, chart libraries or unnecessary packages. Do not add dependencies unless essential and explicitly justified. No AI functionality.

## 2. Product scope

A single admin imports an Excel customer list, chooses a Meta-approved WhatsApp template, selects the recipients (normally everyone), previews personalized content, confirms and sends immediately via Fast2SMS. Delivery and read statuses are tracked per recipient. New approved templates automatically appear after synchronization, with local variable mappings configurable in a Master panel. No code edits for supported new templates.

**Included:** email/password login, Excel import, selection, search/filter/sort, template synchronization and local configurations, text/images/PDF documents/buttons, immediate send of up to 5,000 rows, dispatch progress, campaign and recipient-level history, retry of eligible failures, provider webhook and delivery-report reconciliation.

**Excluded:** public signup, multiple admins/roles, customer portal, CRM/contact directory, permanent storage of original workbooks, SMS fallback, scheduled campaigns, inbox/chat, analytics beyond operational counts, automated payment collection, template approval bypass. No requirement to create or edit Meta templates remotely: add new templates in Meta/Fast2SMS, get approval, and then sync/configure them here. An app-local Master configuration is not a Meta approval.

## 3. Application layout and UI standard

Clean, professional, desktop-first utility dashboard; responsive on smaller screens.
- Left sidebar: Send Messages (default landing), History, Master Templates. Logout and a small connection/health indicator if useful.
- Header contains page title and relevant actions only. Neutral surfaces, restrained accent, readable table, consistent spacing, minimal decoration. Avoid marketing-style hero sections, decorative badges, heavy gradients, excess cards or animations.
- Use native accessible dropdowns/dialogs where practical, clear keyboard navigation, labels, focus states, visible feedback and sufficient contrast.
- Use skeletons for initial loading, localized button loading for actions, informative empty/error states and success/failure feedback. Keep existing rows visible during query refresh where appropriate.
- No dashboard page unrelated to sending. All controls must work; no fake data in production.

## 4. Authentication and access

Single admin Supabase email/password account, created manually in the Supabase dashboard. Disable public registration; no sign-up route. Configure the authorized admin UUID server-side (ADMIN_USER_ID); check authenticated user identity and exact UUID on every protected API and page. Use SSR-compatible session cookies, secure login/logout, protected layouts and API authorization; do not rely on hiding UI or middleware alone. Unauthorized visitors go to login; return 401/403 for APIs. Password reset may use official Supabase recovery or dashboard admin recovery, not a custom password store.

Enable RLS on all exposed tables; only the configured admin may read allowed records; route handlers perform privileged changes after authorization. Worker, webhook and reconciliation endpoints use separate machine authentication, never public admin bypass. Service role and provider secret must never be sent to browser.

## 5. Send Messages screen

### 5.1 Fixed Excel contract

Proposed fixed v1 columns (confirm exact business headers with the supplied real Excel; use these defaults until then). Header matching is case-insensitive, trims whitespace and accepts only documented aliases. Do not auto-guess arbitrary columns or generate a different database schema per workbook.

| Canonical field | Excel header | Rules |
|---|---|---|
| name | Name | Required, nonblank text |
| phone | Mobile Number | Required; accept agreed aliases Phone/Phone Number/Mobile |
| amount | Amount | Optional unless template uses it; nonnegative decimal, INR |
| due_date | Due Date | Optional unless template uses it; valid Excel date or unambiguous YYYY-MM-DD/DD-MM-YYYY |
| customer_id | Customer ID | Optional text; preserve leading zeros when provided as text |
| media_url | Media URL | Optional HTTPS direct image/PDF link, only when mapped |
| button_value | Button Value | Optional text for dynamic approved URL suffix/quick-reply payload |
| opt_in | Opt In | Optional consent evidence flag, YES/NO; NO is blocked |

Require Name and Mobile Number headers. Other fixed columns may be absent unless the active template requires them. Provide downloadable .xlsx sample with those headers and clearly synthetic rows; phone examples should not be treated as real sends. Allow one worksheet, select sheet when multiple exist, accept .xlsx only in v1 (display supported format). Limit to 5,000 populated data rows and a reasonable configurable file-size cap (default 5 MB); reject excess rather than silently truncating. Ignore completely blank rows. Report header problems, unsupported/corrupt files, invalid rows with original row numbers, duplicate phones and missing mapped values. Do not evaluate macros or formulas; prefer values and reject missing/unsupported cached formula results. Do not process external links in workbook. Handle Excel serial dates and currency carefully, using decimal-safe amount formatting. Normalize Indian mobile numbers: accepted 10-digit starting 6–9, 91 prefix or +91; store E.164 (+91...). Reject malformed, ambiguous and unsupported numbers.

Parse and preview in browser memory; validate again on server for selected recipients. No upload of the original workbook to Supabase/Vercel, no permanent customer table, no unnecessary PII in logs or localStorage. For large payloads send selected rows to staging in bounded chunks (e.g. 100–250), with campaign draft ID, chunk ID and expected row count; draft is not dispatchable until complete and explicitly confirmed. Store only minimum selected message data for sending/history, and clean abandoned drafts (proposed 24 hours). Unselected rows are never persisted.

### 5.2 Selection and preview

Layout:
- Upload control / replace file and download sample, import summary (total, valid, invalid, duplicates).
- Toolbar: customer name/mobile/ID search, filters (valid/invalid, selected/not selected, amount/due date where populated), selected count, template dropdown on top right. Sort by name/mobile/amount/due date; paginate locally (50/100 rows).
- Table columns: selection, original row number, name, mobile, amount, due date, optional customer ID and validation status. Row selection persists across pages and filters.
- Initially select all valid, unique, consent-eligible rows; invalid/duplicate/opt-out rows disabled. Clearly distinguish Select all eligible rows vs Select all filtered rows vs current page. Show count across entire workbook. Revalidate and preserve allowed selection when template changes. Reset when file is replaced.
- Dropdown lists synchronized approved, enabled, configured and compatible templates; explain why templates are unavailable. Includes language and template name/display label.
- Preview one selected row and allow navigation to another; render header, body, footer and buttons with resolved parameters. Show sample media link/filename; never allow arbitrary HTML/script. Display actual personalized message, not AI-generated text. Any missing mapping or unresolved parameter blocks send for that row.
- Send button opens confirmation with template, sender, total eligible/selected/excluded, explicit confirmation of legitimate recipient opt-in and cost warning (paid Fast2SMS messages; do not invent price). No auto-send on Excel upload or template selection. Disable double submission. On confirm, create immutable campaign and return quickly; navigate to History detail showing progress. Start sending immediately, do not offer scheduling.

### 5.3 Consent and duplicate rules

Admin must confirm prior recipient opt-in for WhatsApp communications; explicit NO and locally suppressed numbers are always excluded. Provide minimal admin opt-out/suppression controls in History or Master; allow manual opt-out and handle clearly supported inbound opt-out events if verified. Store only phone/suppression timestamp and reason necessary to enforce it. Check suppression server-side again immediately before dispatch. Use approved templates appropriate to purpose. Detect duplicate normalized phone numbers within a file/campaign; default first eligible row wins and subsequent duplicates are excluded. Never automatically send repeated copies.

## 6. Master Templates

### 6.1 Automatic sync

Use Fast2SMS to fetch connected WhatsApp account/sender and Meta-approved template metadata:
- GET https://www.fast2sms.com/dev/dlt_manager/whatsapp?type=number
- GET https://www.fast2sms.com/dev/dlt_manager/whatsapp?type=template (optionally filter by phone_number_id).
- Authorization header uses server-only Fast2SMS API key.
- Persist provider Message ID (Fast2SMS), Meta template ID, template name, exact language, WABA ID, phone number ID, sender number, category, status, variable count and full component definitions as JSONB. Store identifiers as text without numeric precision loss. Distinguish provider Message ID from Meta Template ID.
- Sync on first setup, on Master open if stale (e.g. >5 minutes), on Send screen if stale, and periodically via Supabase Cron (e.g. every 15 minutes). Include Sync Templates button, last successful sync and errors. Avoid overlapping syncs. Handle pagination if documented; validate full responses. Upsert stable provider identity (sender + template ID or documented stable key + language), preserve local config. Never wipe templates on failed/partial response. Mark missing/disabled/rejected/paused templates unavailable only after a successful complete sync; approved but unsupported types cannot send.
- Template edits in Meta can introduce new variables or change components. Compare definition hash, mark incompatible mapping as needs review, require reconfiguration before reuse. Preserve historical snapshots. Sync does not automatically enable newly imported templates without sufficient mappings.

### 6.2 Master list and edit

Show template name/local label, Message ID, Meta ID, sender, language, category, provider approval, mapping status, Active toggle, last sync, Edit/Preview. Allow search/filter by language/type/category/approval/sender. Select a configured connected sender on setup (single default sender; store sender ID per template/campaign).

In editor:
- Remotely synchronized body/header/footer/button definitions are read-only. Local display name, enable/disable, default values, media choices, mapping and formatting editable.
- Detect parameter keys by component, position/key, button index/subtype. Support multiple variables, repeated keys and distinct header/body/button positions. Mapping is either fixed Excel field, constant value, or approved derived formatting of amount/date. Do not infer variables only from body count; use real component definitions. Header and body plain text, image/PDF media, static and dynamic URL CTA, phone CTA and quick reply buttons as supported by provider. Static buttons display without injected parameters. Dynamic URL uses only approved suffix/parameter, never replaces whole allowed URL. Quick-reply use actual provider-supported payload. Unsupported button/header types fail closed with explicit explanation, no silent dropping.
- Media header can use campaign-wide approved HTTPS URL, Excel Media URL per recipient or file upload to private Supabase Storage; validate file type/size against provider and use sufficiently long-lived signed direct links or officially supported upload/media IDs. Do not use a permanently public bucket for personal files. Retain media only through necessary delivery/reconciliation window, then remove temporary objects; do not record signed tokens in history/logs. Avoid server-side arbitrary URL fetching (SSRF); enforce approved host allowlist or provider-safe upload route. Never upload raw Excel to Storage.
- Preview with synthetic values or selected row. Validate required mappings before activation. No hardcoded template text or IDs in code. Support new templates by sync, map, enable. If provider lacks an approved template in API response, explain the need to connect/sync it in Fast2SMS dashboard instead of inventing IDs.
- Example mapping for a payment reminder: BODY {{1}} -> Name, BODY {{2}} -> Amount (formatted), BODY {{3}} -> configured constant GPay number, or BODY variables -> Due Date if template needs it. This is an example, not mandatory template content.

## 7. Fast2SMS integration

Implement a server-only provider adapter using native fetch with timeout, runtime validation of untrusted responses, typed normalized outcomes, redacted errors, configurable base URL fixed to official production host (no user-supplied destinations), API version and rate settings. Never expose API key in query strings, client bundle or screenshots; use Authorization header. Do not call Meta directly.

### Dispatch strategy
Use Fast2SMS's advanced Meta-format POST endpoint for personalized messages with full components:
POST https://www.fast2sms.com/dev/whatsapp/{version}/{phone_number_id}/messages

Build the documented template request from snapshot: messaging_product whatsapp, recipient type individual, normalized recipient number, template name, language code, and validated component parameters. This format supports image/document headers, dynamic body parameters and interactive/button payloads. Store the provider API version in environment; Codex must verify current version, parameter types and payload for each component using official docs and the user's actual provider sample. Do not assume Meta-only support implies Fast2SMS support. A simpler approved template can optionally use Fast2SMS's POST https://www.fast2sms.com/dev/whatsapp with Message ID, phone number ID, numbers, ordered variables_values and media_url when required; only if verified and necessary for account compatibility. Keep adapter behavior deterministic: select one proven send route by component capability before sending, never fall back to a second route after an ambiguous outcome. One recipient per request by default, avoiding accidental sharing of another recipient's variables and ensuring individual status correlation.

Save both Fast2SMS request_id and Meta-format message ID (wamid) if returned. Check documented response success fields, not HTTP status alone. API accepted is not delivered. Store sanitized error codes/messages and tracking metadata. Verify the real provider payload and account limits during setup; do not invent rate limit numbers or credentials. Start with conservative worker defaults (e.g. concurrency 3, configurable request rate within approved account limits) and honor provider Retry-After and rate limits. Pause dispatch on auth, insufficient wallet funds, disconnected sender, disabled template or systemic errors; show reason and resume after correction if safe. Never automatically switch to SMS.

### Delivery reports and webhooks
- GET https://www.fast2sms.com/dev/whatsapp/{REQUEST_ID} (Fast2SMS request ID, not Meta template ID). Use returned report rows and recipient/sender/message identifiers to reconcile.
- Configure Fast2SMS WhatsApp webhook in provider dashboard to HTTPS POST JSON (documented Standard or META DIRECT format matching adapter). Receive sent/delivered/read/failed and optional opt-out events. Confirm actual provider webhook format and authentication method before enabling production. If provider supports signature/header secret, use it; otherwise use a high-entropy server-only URL path secret, constant-time verification, redact path from application logs where possible and reconcile events with authenticated delivery API. Do not assume Meta signatures or GET challenge are available through Fast2SMS. Keep webhook secret separate from API key. Reject malformed, unauthorized/oversized payloads and unknown cross-account events.
- Persist incoming status event before acknowledging; idempotently correlate by provider request ID + normalized recipient + sender or unique wamid. Only use UDF tracking IDs if documented for chosen endpoint. Handle webhook preceding send-response storage by retaining unmatched events and retry matching, never guess based on phone alone. Store normalized status/time and minimal correlation data; use received time if no provider timestamp and label appropriately. Deduplicate by stable event ID or canonical fingerprint; process transactional updates, protect monotonic successful states from late events. Do not regress read/delivered because of old sent/accepted or conflicting failure events; record anomalous events for reconciliation. Return success for valid duplicate events.
- Reconcile recent accepted/sent/unknown messages using report API on bounded background batches and a manual Refresh Status action. Back off provider/report failures and avoid excessive polling. Only verify statuses that provider actually reports; do not synthesize timestamps or assume read receipts exist. Mark unknown/stale as such rather than falsely failed. No inbox feature.

## 8. Database and dispatch architecture

Use Supabase SQL migrations and generated TypeScript database types. UUID PKs, timestamptz UTC, foreign keys, constraints, immutable historical snapshots and transactional RPCs for critical operations. Display dates in Asia/Kolkata (IST).

Tables (exact names can be adapted to existing project):
- admin_config: admin_user_id, default_sender_id, nonsecret settings, timestamps.
- whatsapp_senders: provider phone_number_id, waba_id, display number, connection state, metadata, synced_at.
- templates: unique stable provider identity, sender_id, meta_template_id, fast2sms_message_id, name, local_label, language, category, approval_status, components JSONB, definition_hash, mapping_state, is_active, synced_at.
- template_mappings: template_id, component/key/position/button index, source type, fixed field/value, formatter, constraints. Unique per parameter.
- campaigns: UUID, creator, template_id, immutable template and mapping snapshots, filename label optional, counts, state, unique client_submission_id, created/confirmed/started/finished times, pause reason.
- messages: UUID, campaign_id, normalized_phone, minimal name, resolved component parameters or safe rendered snapshot, status, attempt count, next_attempt_at, claim token/lease_until, provider_request_id, wamid, timestamps, sanitized failure code/message, idempotency key. Unique campaign_id + phone and unique logical dispatch key.
- message_attempts: message_id, attempt_no, claim token, state, provider request ID/wamid, safe errors, timestamps. Unique message_id+attempt_no. Keep attempt history on retry; status correlation belongs to attempt, not just phone.
- message_events: dedup fingerprint/provider_event_id, sender/request/wamid/recipient, message or attempt link when matched, normalized status, provider timestamp, received time, minimal sanitized event metadata.
- suppressed_recipients: E.164 unique, reason, created_at; not a contact database.

Indexes: campaigns(created_at DESC, state), messages(campaign_id,status), messages(status,next_attempt_at,lease_until) partial for claimable jobs, provider IDs (unique wamid where justified; request+recipient+sender composite), history date and phone, event dedup and unmatched event lookup, templates(sender_id,approval_status,is_active). Add only indexes supported by actual query plans; use server-side pagination and avoid N+1. Restrict event/worker table privileges and SECURITY DEFINER RPC execute rights, set safe search_path, do not grant machine functions to anon/authenticated. Never include credentials, entire raw workbook or unnecessary fields in persisted rows.

### 8.1 Durable immediate dispatch using existing services

Do not send 5,000 messages in one server request. Do not use browser loops, in-memory queues, unawaited promises or an always-on process on Vercel. Use messages table as a durable PostgreSQL job queue; Next.js worker route handler executes finite batches.
1. Create draft campaign with unique submission ID; append validated selected rows in idempotent bounded chunks. Record completeness, count and definition version. Revalidate approval, mappings, consent and duplicate rules on confirm. Atomically freeze snapshot, transition campaign to queued and create/activate queued jobs (no more than 5,000).
2. Trigger immediate worker asynchronously via Supabase pg_net from a privileged, transactional function after campaign confirmation (request only after commit).
3. Supabase Cron + pg_net calls a protected Vercel worker endpoint every minute as recovery/continuation. Use Supabase Vault for worker secret and production URL; restrict net/vault/cron privileges to appropriate backend role. Worker route authenticates dedicated bearer secret independent of browser. Run only on production, not preview. Confirm plan supports Cron/extensions and Vercel function limits; configure bounded duration and batch size. This is internal queue recovery, not a scheduled-campaign feature; no extra service needed.
4. Atomically claim small batches using FOR UPDATE SKIP LOCKED with lease/claim token, capped concurrency and time budget (e.g. 30–60 seconds per invocation). Validate current template and suppression before calling provider. Never let multiple workers process same job. Maintain documented per-account rate limit with shared database throttling or one globally leased worker. Continue while budget remains; rely on next Cron invocation after deadline or failure. Ensure browser can close without interrupting confirmed campaign.
5. Persist attempt before external call; distinguish safe unstarted lease recovery from ambiguous in-flight attempt. On timeout/crash after possible provider acceptance, mark unknown and reconcile; do not blindly retry (external exactly-once is impossible without provider idempotency). Reconcile webhook/report by known IDs; if no ID, use provider logs/manual confirmation when available. Automatic retry ONLY on explicitly safe transient rejection, with bounded exponential backoff/jitter and max attempts (default 3), respect Retry-After. Permanent failed/invalid/opt-out no auto-retry. Allow manual retry only confirmed unsent eligible failures, with explicit confirmation and recorded new attempt. Keep duplicate prevention even on concurrent confirm/retry clicks.
6. Campaign dispatch states: draft, queued, processing, paused, completed, completed_with_errors. Mark dispatch complete when all jobs are accepted or terminal/unknown; delivery reports may arrive much later. Compute summary counts without double-counting concurrent updates. Reconcile active recent messages on another bounded job or shared worker budget. Protect API from repeated job triggers. Clean abandoned drafts and temporary payload/media on configurable retention schedule.

## 9. History screen

Two levels:
- Campaign list: date/time, template, sender, selected count, queued, accepted/sent, delivered, read, failed, unknown, progress, dispatch state. Search/filter by template, date range and state; server-side pagination.
- Campaign detail: same summary plus table of each recipient: name, masked/full mobile as appropriate for authorized admin, template, current status, accepted/sent/delivered/read/failed timestamps, error reason, retry eligible, attempt history. Search name/phone, filter status, paginate, sort by timestamp. Row detail shows rendered personalized content and normalized status timeline, without signed URLs or secrets. Provide manual status refresh and retry only eligible failures. Allow return to send screen to start a new campaign; do not re-import entire historic workbook.

Message state semantics:
- Queued/Pending: persisted, not yet accepted.
- Processing: claimed/in-flight.
- Accepted: provider accepted request but no sent event yet.
- Sent: confirmed provider sent status.
- Delivered: recipient device delivery confirmed.
- Read (Seen): reported read receipt.
- Failed: confirmed failure/rejection.
- Unknown: uncertain send outcome, needs verification; no blind resend.
- Skipped: suppression/validation after enqueue; not sent.
- Status counters are mutually exclusive current states or explicitly labeled cumulative (e.g. read included in delivered). Avoid misleading totals. Campaign progress = terminal dispatch dispositions divided by confirmed count; not same as delivery percentage.

TanStack Query: poll active campaign every 3–5 seconds (configurable); slow/stop polling finished inactive pages, offer refresh for later reports. Use targeted invalidation for send/template sync/retry. Server responses return paginated data and aggregates; don't fetch all 5,000 records every few seconds. Use date range filters and debounced search. Avoid full-page refreshes.

## 10. Backend API contract (suggested App Router endpoints)

- GET /api/config — sanitized settings/sender state.
- GET /api/templates — approved metadata + mapping state; filter/search.
- POST /api/templates/sync — sync provider metadata.
- PATCH /api/templates/[id] — local settings and mappings; transactional validation.
- POST /api/campaigns — create draft with idempotency key.
- POST /api/campaigns/[id]/recipients — append selected row chunk idempotently.
- POST /api/campaigns/[id]/confirm — finalize and enqueue; verify draft complete and client-confirmed count.
- GET /api/campaigns — history list, pagination/filter.
- GET /api/campaigns/[id] — overview.
- GET /api/campaigns/[id]/messages — filtered paginated records.
- GET /api/messages/[id] — details and attempts.
- POST /api/messages/[id]/retry — only confirmed eligible failure.
- POST /api/campaigns/[id]/refresh-status — schedule bounded reconciliation.
- POST /api/campaigns/[id]/resume — resume safely paused dispatch after issue fixed.
- GET/POST /api/suppressions — admin manage suppression.
- POST /api/internal/worker — machine authenticated, bounded dispatch.
- POST /api/internal/sync — machine authenticated template sync; cleanup/reconciliation can be in worker or separate protected endpoint.
- POST /api/webhooks/fast2sms/[secret] — provider event receiver, authentication as documented or secret route fallback.
- Optional private media upload endpoint via Supabase signed upload.

Use consistent JSON response/error shape, appropriate status codes, no raw provider secrets, request schema validation and CSRF/origin protection for cookie-authenticated mutation routes. JSON/body limits, rate limiting of sensitive endpoints, and server-side authorization always. Use server APIs from TanStack Query, no service-role browser client. Exact file structure adapted to existing repo; separate features, route handlers, server-only auth/db/provider modules, shared types, UI components and query keys.

## 11. Deployment and configuration

Provide .env.example (placeholder values only) and README with exact required setup steps.
- NEXT_PUBLIC_SUPABASE_URL
- NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY (or documented existing anon key convention)
- SUPABASE_SERVICE_ROLE_KEY (server only; use appropriate current Supabase privileged key)
- ADMIN_USER_ID
- FAST2SMS_API_KEY
- FAST2SMS_API_VERSION (verify account-supported version)
- FAST2SMS_WEBHOOK_SECRET
- INTERNAL_WORKER_SECRET
- APP_URL (production HTTPS base)
- Configure rate limits, batch size, lease time, media/retention policy through documented safe defaults and approved env settings.
- No Meta API token required for standard Fast2SMS integration; store only provider credentials. Do not put real API sample secrets in repository or this document.
- Use Vercel Node runtime for provider/worker handlers. Establish production URL, set env vars for production, apply Supabase migrations, configure Supabase Auth redirect URLs, create admin, configure private Storage if needed, install Cron/pg_net/Vault jobs with secret via secure setup, configure webhook in Fast2SMS dashboard, connect sending number, confirm wallet balance, run sync and map approved template, then with explicit permission run one controlled live test to a consenting number. Verify read/delivery callback plus report reconciliation. Disable demo/mock mode in production. Document error/health checks and how to debug failed/unknown sends, rotate keys and pause jobs.
- Confirm provider account supports required media and dynamic button types; if unsupported, don't silently simulate. Show actionable limitation in app/README. Unknown live credentials are setup inputs, not implementation blockers. 
- Retention: only message history + minimum operational config/suppression/temporary queue records. Keep history until admin's configured retention/deletion policy; do not retain original Excel or unselected contacts. Propose a 90-day history default only if admin confirms; otherwise avoid silent automatic history deletion. Redact logs and sanitize failures.

## 12. Performance and acceptance criteria

- Import and preview 5,000-row valid workbook without server upload; show row validation and duplicate count.
- Search/sort/filter responsive with memoized derivations and pagination; no uncontrolled rendering of thousands of rows. Preserve selections across filters/pages; full/filtered select correct.
- Admin-only login, no self-signup; direct API access with invalid session forbidden. RLS tests reject anonymous/other users and privilege escalation. No secrets in browser assets.
- Automatically sync new approved templates, then configure mappings through Master without code change; refresh incompatible changed definitions and block until reviewed.
- Preview and send text, image, PDF and supported static/dynamic CTA/quick reply templates using data-driven mappings. Validate media and button values. Confirm exact provider contract using sample API responses; run live tests only with authorization.
- Create a 5,000-job campaign via chunked import, simulate provider responses without paid calls, close browser, restart worker, verify jobs resume and do not send unconfirmed draft. Demonstrate concurrent claims, bounded concurrency, rate-limit backoff, idempotent confirms, crash handling and no duplicate send for uncertain outcomes.
- Verify webhook auth, malformed payload rejection, duplicate/out-of-order events, early unmatched events, correlation per sender/recipient/attempt, read/delivery progression and reports after missing callback. No fake delivery events.
- History filters/pagination, error reason, exact status/count semantics, safe retry, suppression and no stored raw workbook.
- Mobile/tablet usability; accessible actions; loading, empty and failure states.
- Run lint (project's actual configured command), TypeScript check and production build. Add unit/integration tests using existing tooling or native node:test where feasible (no large new test dependencies). Include representative provider fixtures and setup instructions. Test without making paid calls by default.
- Report completed scope, commands/results, known limitations, exact remaining configuration steps. Do not claim production integration verified if credentials or live permission are missing.

## 13. Implementation order

1. Inspect existing project, package manager, dependencies; preserve working code.
2. Create Supabase schema/RLS/indexes/RPC migrations, admin authorization and environment handling.
3. Build reusable Tailwind app shell, login and TanStack Query setup.
4. Implement Fast2SMS adapter and template sync/editor with mock fixtures for development testing only.
5. Build Excel sample/parser, validation, selection, filters and personalized preview.
6. Implement draft chunking, confirm and durable queue worker, consent checks and retry safety.
7. Configure webhook normalization/reconciliation and history UI.
8. Validate security, performance, error flows, run tests/build, document Vercel/Supabase/Fast2SMS setup.
9. Finish with complete working code and a concise README. Ask only for external credentials, exact workbook headers, real template details or account-specific limits when needed; never hardcode them.

## 14. Provider documentation (verify latest contracts before implementation)

- Fast2SMS WABA and template details: https://docs.fast2sms.com/reference/get-waba-template-details
- Simple send: https://docs.fast2sms.com/reference/send-template-message and https://www.fast2sms.com/help/whatsapp-api-send-template/
- Advanced text: https://docs.fast2sms.com/reference/sendtemplatewithvariable
- Advanced interactive media: https://docs.fast2sms.com/reference/sendinteractivetemplate
- Media headers: https://docs.fast2sms.com/reference/sendmediatemplate and https://www.fast2sms.com/help/whatsapp-api-media-template/
- Dynamic CTA: https://docs.fast2sms.com/reference/sendtemplatectabutton
- WhatsApp webhook: https://docs.fast2sms.com/reference/whatsapp-webhook
- WhatsApp reports: https://docs.fast2sms.com/reference/fetch-reports-manually
- Supabase Cron: https://supabase.com/docs/guides/cron
- Supabase pg_net: https://supabase.com/docs/guides/database/extensions/pg_net
- Vercel function duration: https://vercel.com/docs/functions/configuring-functions/duration

## 15. Owner inputs remaining (setup, not new feature decisions)

- Actual Excel sample and exact required headers (fixed schema above is proposed).
- Fast2SMS API key via secure env, connected sender number/Phone Number ID, message/template IDs and sanitized sample API code, wallet and sending limits.
- The user's real approved template(s) and variable meaning, including media/button use.
- Confirm preferred message-history retention and any media provider limitations.
- Production Supabase project credentials, admin identity and Vercel URL.
- Explicit permission for one real WhatsApp test and the consenting test recipient.

Do not request secrets in plain chat or commit credentials. Use local .env.local or Vercel secure environment variables. Continue implementing all non-blocked scope using the documented contracts and realistic test fixtures.
