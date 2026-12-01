# Architecture & Project Guide

This document explains **what was built, why each technical choice was made, how the core mechanics work, and what remains before full production scale**. Keep it handy for onboarding teammates or revisiting the project later.

---

## 1. Core Architectural Decisions ("What & Why")

| Decision | Why We Chose This |
| :--- | :--- |
| **Raw Parameterized SQL (`mysql2/promise`), No ORM** | Every query is explicit (`?` placeholders), making multi-tenant ownership filters (`WHERE user_id = ?`) obvious and allowing MySQL 8 features like `FOR UPDATE OF r SKIP LOCKED` and `VIRTUAL` generated columns without ORM abstractions getting in the way. |
| **Standardized on `Reminder` (No `Services` / WhatsApp)** | Early project notes mixed "Services" and "Reminders" and mentioned WhatsApp. We standardized 100% on `reminders` across the schema, routes (`/api/reminders`), and UI (`MyReminders.jsx`), and scoped delivery strictly to **Web Push**, **Email (SMTP)**, and **SMS (HTTP Gateway)**. |
| **Fail-Fast Config (`src/config/env.js`)** | Env vars are parsed with Zod on boot. If a DB credential or `JWT_SECRET` is missing, the process prints the exact variable name and exits immediately instead of failing later mid-request. |
| **Admin-Gated Email & SMS Channels** | **Web Push** is free and enabled by default for every user. **Email** and **SMS** carry bounce/cost risks, so each account starts with `is_email_channel_enabled = FALSE` and `is_sms_channel_enabled = FALSE` until toggled by a `superadmin` (for testing, promote a user in MySQL or log into `/admin`). |
| **Graceful Console Fallbacks** | If `VAPID_*`, `SMTP_*`, or `SMS_*` credentials are omitted in `.env`, the channel adapters log a startup warning and print outgoing alerts to stdout instead of crashing. |
| **Client Contacts Stored in `users` + `scope_account_id`** | Contacts live in `users` with `account_id = owner.id`, `status = 'contact'`, and `password_hash = NULL` (keeping `reminders.client_id` and `notification_logs.recipient_user_id` uniform and leaving room to invite contacts to log in later). Migration `004` adds `scope_account_id = COALESCE(account_id, 0)` with `UNIQUE(scope_account_id, email)` so two businesses can both store `john@example.com` without colliding with each other or a primary user account. |

---

## 2. Database Schema & Migrations

Raw `.sql` files in `backend/src/db/` run sequentially via `npm run db:migrate` ([migrate.js](backend/src/db/migrate.js)). The runner ignores duplicate-column/key errors (`1060`, `1061`, `1091`) so re-running migrations is safe.

| Table | Role | Key Design Detail |
| :--- | :--- | :--- |
| **`users`** | Primary accounts, superadmins, and managed client contacts | Self-referencing `account_id` FK (`ON DELETE CASCADE`); `uk_users_scope_email (scope_account_id, email)` enforces per-owner uniqueness for contacts and global uniqueness for primary accounts. |
| **`categories`** | Reminder tags (system presets + user custom) | Presets have `user_id = NULL, is_system = TRUE`; custom categories have `user_id = owner.id`. |
| **`reminders`** | Core schedule records | Stores local calendar `deadline_date`, `preferred_time`, `lead_days`, `re_remind_interval`, `recurrence`, cached `next_reminder_date`, and UTC `next_trigger_at` (`idx_reminders_trigger`). |
| **`notification_logs`** | Immutable delivery audit trail | Tracks `channel`, `status` (`pending`/`sent`/`failed`), `error_message`, `attempt_count`, and UTC `next_retry_at` (`idx_logs_retry`). |
| **`push_subscriptions`** | Browser Web Push endpoints | Stores W3C Push API `endpoint`, `p256dh`, and `auth` keys per device; auto-pruned if push provider returns `404`/`410`. |
| **`password_resets`** | Time-limited password reset tokens | Stores SHA-256 `token_hash` (never raw token), `expires_at` (1 hour), and single-use `used_at`. |

---

## 3. Reminder Lifecycle, Timezones & Dispatch Engine

### Date Math (`backend/src/utils/dateEngine.js`)
* All calendar math uses **Luxon** in the owner's IANA timezone (`user.timezone`, defaulting to `Asia/Kathmandu`) to prevent native JS `Date` off-by-one UTC shifts.
* Whenever dates are read back from MySQL (`DATE`, `TIME`, `DATETIME`), queries explicitly use `DATE_FORMAT` / `TIME_FORMAT` strings rather than raw `Date` objects.

### Reminder States
1. **`scheduled`**: Today is before `deadline_date - lead_days`. `next_reminder_date` is `deadline_date - lead_days`.
2. **`active`**: Inside the lead window (`>= deadline_date - lead_days` and `< deadline_date`). Each dispatch advances `next_reminder_date` by `re_remind_interval` (`daily` / `every_2_days` / `every_3_days` / `weekly` / `none`), capped at `deadline_date`.
3. **`due_today`**: Fires on exact `deadline_date`.
4. **`overdue`**: Entered after the deadline-day alert fires (`daily` reminders bypass overdue and roll directly to tomorrow):
   * **One-time (`none`)**: Dispatches up to **2 daily grace alerts**, then stops (`next_reminder_date = NULL`, `next_trigger_at = NULL`).
   * **Recurring (`weekly`/`monthly`/`yearly`)**: Dispatches grace alerts over a **3-day grace window**, then auto-rolls `deadline_date` and `next_reminder_date` to the next cycle and resets `grace_reminders_sent = 0`.
5. **`completed` / `disabled`**: Completing a recurring reminder rolls `deadline_date` forward; completing a one-time reminder either archives it (`completed`) or deletes it (`auto_delete_on_complete = TRUE`). Editing a `disabled` or `completed` reminder via `PUT` preserves its paused state.

### How the Scheduler Avoids Full-Table Scans & Duplicate Sends
* **UTC Indexing (`next_trigger_at`):** Whenever a reminder is created, updated, snoozed, enabled, or advanced (or when the user changes their profile timezone), `computeTriggerAtUtc(nextReminderDate, preferredTime, userTimezone)` converts the user's local schedule into a single UTC `DATETIME`. Every 60 seconds, `node-cron` runs a fast index scan (`WHERE status IN (...) AND next_trigger_at <= ? LIMIT 50`)—returning 0 rows during idle minutes and working reliably even when MySQL has no named timezone tables installed.
* **Claim-First Transaction (`FOR UPDATE ... SKIP LOCKED`):** `processDueReminders()` opens a short MySQL transaction, locks up to 50 due `reminders` rows (`FOR UPDATE OF r SKIP LOCKED`), computes and updates their next state & `next_trigger_at` immediately, and commits before doing any network I/O. Multiple workers won't double-send the same alert, and DB locks aren't held while waiting on SMTP or HTTP gateways.
* **Concurrent Delivery & Retries:** `dispatchChannels()` sends enabled Push/Email/SMS alerts via `Promise.allSettled` across batches of 10 reminders. Nodemailer uses `pool: true` to reuse SMTP TLS connections. Failed deliveries get logged with `attempt_count = 1` and `next_retry_at` in UTC, and `retryService.js` claims failed logs (`FOR UPDATE OF nl SKIP LOCKED`) with exponential backoff (`1m -> 2m -> 4m`), stopping permanently after 3 attempts.

---

## 4. Security & Frontend Integration

* **API Safety:** `helmet` security headers, strict CORS methods/headers, `express-rate-limit` (`authLimiter`: 5 tries/15 min in non-test mode; `apiLimiter`: 100 req/min), HTML entity escaping in [emailChannel.js](backend/src/channels/emailChannel.js), and multi-tenant ownership checks returning `404` when probing another account's clients or reminders.
* **Frontend Wiring:**
  * [client.js](frontend/src/api/client.js) injects Bearer JWTs and fires `auth:unauthorized` on `401` responses.
  * [timezones.js](frontend/src/utils/timezones.js) auto-detects the browser's IANA timezone during account signup and client creation.
  * [sw.js](frontend/public/sw.js) + [pushHelper.js](frontend/src/utils/pushHelper.js) implement real W3C Browser Web Push registration using `/api/notifications/push/vapid-key`.
  * Admin views live under `/admin/*` guarded by `AdminLayout.jsx` (`role === 'superadmin'`) and include live channel connection verification & test sending in [ChannelControls.jsx](frontend/src/admin/ChannelControls.jsx).

---

## 5. Known Trade-Offs & What Remains for Scale

The codebase is solid for single-node or small multi-worker deployments today. Before launching as a high-volume public SaaS, consider addressing these remaining items:

| Item | Current State | Production Upgrade Path |
| :--- | :--- | :--- |
| **Job Queue & Separate Worker** | `node-cron` runs inside the Express web server process (`cron.js`). | Move reminder/retry jobs to **BullMQ + Redis** and run delivery workers in a standalone process separate from Express HTTP traffic. |
| **Live Email / SMS / Push Keys** | Mailtrap Sandbox SMTP works in `.env`; SMS and VAPID keys are unset (console fallback). | Plug in a production transactional email API (Resend, AWS SES, Postmark, or Mailtrap Live), configure an SMS provider URL/key, and generate VAPID keys (`npx web-push generate-vapid-keys`). |
| **Email Verification & Opt-Out** | Accounts become active immediately on signup; client emails have no opt-out link. | Add email verification tokens on signup and signed one-click unsubscribe links on external client emails. |
| **Separate `contacts` Table** | Contacts share the `users` table (`account_id`, `scope_account_id`). | Extract external contacts into a standalone `contacts` table linked optionally to `users` if client-portal logins grow complex. |
| **Token Revocation** | JWTs last 7 days statelessly without server-side logout invalidation. | Add short-lived access tokens + refresh token table (or Redis blacklist) if instant session revocation is required. |
| **Frontend Tests & CI/CD** | Backend has 51 Vitest/Supertest tests; frontend only has `oxlint` + `vite build`. | Add React Testing Library / Playwright E2E tests, Dockerfiles, Nginx reverse-proxy configs, and GitHub Actions CI. |
