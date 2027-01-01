# Relay · WhatsApp Messaging

A single-admin Next.js application for sending approved WhatsApp templates through Fast2SMS. Send Messages imports and previews Excel locally. History tracks dispatch, receipts and attempts. Master Templates manages the connected sender, mappings, activation, private media and suppressions. The schema in [PROJECT_REQUIREMENTS.md](PROJECT_REQUIREMENTS.md) is the business default pending review of a real workbook.

## Install and configure

1. Use Node.js 22.14 or newer and npm. Run `npm ci`. Copy [.env.example](.env.example) to `.env.local`. Use separate development and production projects. Keep production provider, worker and database credentials out of preview deployments.
2. Create a dedicated Supabase project. Disable signups in Auth, create one email/password user manually, copy their UUID to `ADMIN_USER_ID`, and configure Auth site URL and allowed redirects for your exact origin. Set `APP_URL` to that origin with scheme and no trailing slash. Use dashboard account recovery. Set `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` and the server-only `SUPABASE_SERVICE_ROLE_KEY`. Set the API row limit to at least 500. The browser uses same-origin APIs. All public application tables have RLS and deny direct browser access. Even the administrator uses checked routes. Disable other Auth providers and review any pre-existing Storage policies.
3. Enable pg_cron, pg_net and Vault on the Supabase plan. Apply the SQL files in [supabase/migrations](supabase/migrations), in numbered order, once through the SQL editor as migration owner. Keep the private `headers` bucket private. The cron jobs are inert until Vault is configured. The server checks the administrator UUID in the environment on every request.
4. Set `FAST2SMS_API_KEY` in secure server settings. The example API version is the current documented advanced-send default. Confirm it, available components and the account's rate and wallet limits with Fast2SMS. Set `FAST2SMS_API_VERSION` accordingly. Generate two different 32-byte random hex values using a password manager for `INTERNAL_WORKER_SECRET` and `FAST2SMS_WEBHOOK_SECRET`. Keep both separate from the API key.
5. Run `npm run dev` at the configured origin. Sign in and open Settings. Verify the sender and WABA in Fast2SMS. Sync; when exactly one sender is connected, it is selected automatically. Review the exact template language, IDs and components, map each slot and activate. Missing or changed definitions require verification. Unsupported formats and named variables are blocked. Review failed sync errors and fix the provider connection. No integration fixtures run in the application.

For local development, `npm run dev` also checks the worker every minute when `APP_URL` is an HTTP localhost address and `INTERNAL_WORKER_SECRET` is configured. Keep the development server running until the queue is finished; the browser can be closed. Restart the server after changing these settings. Production continuation uses Supabase Cron as described below.

## Deploy

1. Import this npm project into Vercel with the Next.js preset. Use the production HTTPS origin for `APP_URL` and production Auth settings, set all production variables before building, and deploy. The catch-all route uses the default Node runtime with a 60-second budget. Confirm the function and plan support it. Worker and sync POSTs must reach production through Vercel deployment protection.
2. In Supabase Vault create `app_url` with the exact HTTPS origin and `worker_secret` with the same value as `INTERNAL_WORKER_SECRET`. Run [production.sql](supabase/production.sql) in the SQL editor. It validates Vault, requests a catalog sync and lists the jobs. Check `cron.job_run_details` and the status codes in `net._http_response`. Both `/api/internal/worker` and `/api/internal/sync` expect POST with a dedicated Bearer token. Verify the endpoints reject missing tokens. Confirm pg_net can reach these endpoints before confirming a campaign. The app queues work durably even if the immediate wake is unavailable.
3. Configure Fast2SMS for WhatsApp **META DIRECT**, HTTPS POST JSON to `https://YOUR-PRODUCTION-HOST/api/webhooks/fast2sms/WEBHOOK_SECRET`. Substitute the path secret. Treat the full URL as a credential and redact that path at any proxy or log drain. Account-specific signature support needs verification. This adapter uses the secret path, sender and WABA checks, per-attempt correlation and authenticated reports. Exact inbound STOP, UNSUBSCRIBE and OPT OUT texts or button labels suppress the mobile on a verified account. Configure delivery callbacks and test the provider dashboard's actual format before launch.
4. Compare redacted live catalog, header types, URL and reply button parameters, send response identifiers and report fields with [server/fast.ts](server/fast.ts), [lib/model.ts](lib/model.ts) and [tests/core.test.mts](tests/core.test.mts). Confirm the approved recipient format, request rate, media size caps and credentials. Only after explicit owner authorization, use an opted-in test number, confirm one paid message in the UI, then verify receipt and report timestamps in History. Confirm supported variations individually before bulk use. Verify the disabled account and a non-admin receive 401/403. Recheck connection status, wallet and suppression list.

## Import and mapping

In Master Templates, save a default image and up to two GPay numbers under Message defaults. New image-header mappings use the saved image automatically; existing mappings can select it in the editor. Choose GPay No 1 or GPay No 2 in a text variable's source dropdown. Template mappings retain their saved values when defaults change; reselect a GPay source and save the template to use a changed number. Default images remain in private storage until manually removed, including replaced images that may still be used by saved templates or campaigns.

Use Download sample for the headers. Synthetic examples have invalid mobiles and negative opt-in. Choose one sheet, at most 5,000 populated data rows. The first populated row contains headings. Keep identifiers and mobile numbers as text. Use a plain workbook with values or supported cached results. Formula evaluation and external links are excluded. Dates use YYYY-MM-DD, DD-MM-YYYY or Excel dates. Monetary amounts use decimal notation up to two decimal places.

| Header | Requirement |
| --- | --- |
| Name | Required text |
| Mobile Number | Required Indian mobile. Also accepts Phone, Phone Number or Mobile. Use 10 digits starting 6–9, 91 or +91 prefix. |
| Amount | Nonnegative INR |
| Due Date | Valid date |
| Customer ID | Text preserves leading zeroes |
| Media URL | Direct allowlisted HTTPS file |
| Button Value | Approved URL suffix or quick reply payload |
| Opt In | YES or NO. NO always excludes the row. Confirm consent separately. |

Select a template before final review. Selection is workbook-wide. The checkbox in the table header acts on the visible page. Use the toolbar for all eligible or filtered rows. Resolve issues before sending. Excel stays in the browser. The server receives only the selected rows in batches of 100 and keeps the name, normalized number and the data needed to send and review the message. A duplicate normalized phone fails the database constraint even across chunks. Confirming freezes the selection and starts a paid operation. If confirmation is interrupted, check History and reuse the same submission within the dialog.

Media uses a trusted static origin from `MEDIA_HOSTS`, a comma-separated list of exact public hostnames controlled by the owner, or an authenticated private upload. Direct URLs must support HEAD, size and content type, with no redirects or credentials. Use JPEG/PNG up to 5 MB or PDF up to 10 MB. Private uploads are limited to 4 MB and signed at dispatch for 24 hours. A private upload expires seven days after upload. Reattach before the last day. Expiry clears the corresponding mapping. Media validation can pause a campaign. Do not put credentials in template text, URLs or Excel.

## Dispatch and operations

- Confirmation atomically activates a complete draft and calls pg_net after commit. Cron invokes the worker every minute and sync every 15 minutes. Catalog reads sync after five minutes of staleness. Verify last sync when choosing the sender. A stale or changed template can pause dispatch. Disabling a template or suppressing a mobile stops subsequent matching work at the dispatch check.
- Jobs use a global worker lease, bounded parallel claims, SKIP LOCKED, a separate job token, and an attempt committed before each outbound call. An expired claim without an attempt returns to the queue. An expired in-flight attempt becomes unknown. The server never retries an uncertain send. Check provider logs by request ID and wamid. With no identifier use the provider's audit trail. Review a paused campaign before resuming. Only verified explicit rejections qualify for manual retry. Accepted means provider acceptance. History counts are exclusive, and dispatch completion can precede delivery.
- Refresh status queues report checks for known Fast2SMS request IDs. Reports and callbacks share one normalized event transaction. No contact-only matching. Inspect conflicting events and attempt timelines in History. Timestamps are IST, and the timeline distinguishes receipt and provider times. Reconciliation uses bounded queries, backoff and a seven-day automatic window. Reports require the provider request ID. Manual refresh has a one-minute cooldown.
- Defaults in [.env.example](.env.example) are conservative application settings. Set SEND_PER_SECOND (1–10), WORKER_BATCH (1–5), LEASE_SECONDS (90–600), MAX_ATTEMPTS (1–6), DRAFT_HOURS (1–168), NEXT_PUBLIC_MAX_MB and NEXT_PUBLIC_POLL_MS (3,000–5,000). Concurrency is the smaller of rate and batch. Confirm limits, deployment duration and function capacity before increasing throughput. Automatic retry requires an explicit rate-limit rejection. A timeout or malformed success is unknown.
- To suspend work, disable templates in Master, disable the worker cron job and remove the worker secret from Vault. Check in-flight attempts in History. Restore the Vault secret and cron job after correction. Rotate both worker-secret copies together. Rotate the callback URL with its environment variable and the provider key separately. Keep secrets out of logs. If a URL secret could have been captured by access logs, rotate it. Inspect state counts and sanitized errors instead of logging recipients or request bodies.
- Cleanup removes abandoned drafts after 24 hours by default, expired uploads, throttling records and seven-day unmatched events. Suppressions persist until an explicit verified removal. Confirmed campaign history stays until the owner chooses a policy. A possible 90-day retention period needs approval. To delete approved expired history, back up first and remove only finished campaign IDs outside the delivery window as database owner. Dependent messages, attempts and attached events cascade. Confirm deletion from backups under the chosen policy.

## Verification

Run `npm test`, `npm run lint`, `npm run typecheck`, `npm run build` and `npm start`. The native tests exercise the .xlsx reader, 5,000-row contract, template resolution, provider fixtures and status correlation. The SQL tests exercise the queue and access controls with synthetic state transitions.

For the SQL suite use an empty disposable PostgreSQL cluster with PL/pgSQL assertions enabled. These PowerShell commands assume the cluster is already running on 55439 and the three roles are absent. The stubs have no network access. They only model the extension interfaces. Run real migrations in Supabase for deployment.

```powershell
psql -U postgres -p 55439 -v ON_ERROR_STOP=1 -f tests/local-postgres.sql
Get-Content supabase/migrations/001_dispatch.sql | Select-Object -Skip 3 | psql -U postgres -p 55439 -1 -v ON_ERROR_STOP=1
psql -U postgres -p 55439 -v ON_ERROR_STOP=1 -f supabase/migrations/002_media.sql
psql -U postgres -p 55439 -v ON_ERROR_STOP=1 -f tests/dispatch.sql
```

External contracts and setup references include [Fast2SMS metadata](https://docs.fast2sms.com/reference/get-waba-template-details), [advanced variables](https://docs.fast2sms.com/reference/sendtemplatewithvariable), [interactive templates](https://docs.fast2sms.com/reference/sendinteractivetemplate), [media](https://docs.fast2sms.com/reference/sendmediatemplate), [CTA](https://docs.fast2sms.com/reference/sendtemplatectabutton), [callbacks](https://docs.fast2sms.com/reference/whatsapp-webhook), [reports](https://docs.fast2sms.com/reference/fetch-reports-manually), [Supabase scheduling](https://supabase.com/docs/guides/functions/schedule-functions), [Supabase SSR](https://supabase.com/docs/guides/auth/server-side/nextjs) and [Vercel duration](https://vercel.com/docs/functions/configuring-functions/duration).
