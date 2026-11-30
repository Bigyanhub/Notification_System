# Notification & Reminder System

A full-stack, multi-tenant reminder and notification platform built with **Node.js, Express 5, raw MySQL (`mysql2`)**, and **React 19 + Tailwind CSS**.

Individuals can track personal deadlines (vehicle renewals, insurance, bills), and business accounts can manage external client contacts and send automated alerts across **Browser Web Push**, **Email (SMTP)**, and **SMS**.

For how features work internally and why key engineering decisions were made, see [ARCHITECTURE.md](ARCHITECTURE.md).

---

## Key Features

| Area | What Is Implemented |
| :--- | :--- |
| **Reminders & Recurrence** | Lead-day scheduling (`deadline - lead_days`), re-remind intervals (`none`, `daily`, `every_2_days`, `every_3_days`, `weekly`), recurrence cycles (`none`, `daily`, `weekly`, `monthly`, `yearly`), snooze, disable/enable, auto-delete on completion, and overdue grace alerts. |
| **Multi-Channel Delivery** | Browser **Web Push** (enabled by default with Service Worker), **Email** via pooled SMTP (`nodemailer`), and **SMS** via HTTP gateway. Unconfigured providers safely fall back to console logging. |
| **Client Contacts & Categories** | Multi-tenant client contact management (`/api/clients`) scoped per account without cross-tenant email collisions, plus system preset and custom user categories. |
| **Scheduler & Retries** | Background `node-cron` engine querying an indexed UTC `next_trigger_at` column with MySQL `FOR UPDATE SKIP LOCKED` locking, plus exponential backoff retries (`1m -> 2m -> 4m`, max 3 attempts) recorded in `notification_logs`. |
| **Authentication & Security** | `bcrypt` password hashing, stateless JWT auth, Zod validation, `helmet`, CORS, rate limiting, password reset tokens (`/api/auth/forgot-password`, `/api/auth/reset-password`), and role guards (`user` / `superadmin`). |
| **Admin Backoffice** | Platform metrics, paginated account management, per-account Email/SMS activation switches, system-wide delivery logs, and live channel connection diagnostics + test dispatch. |

---

## Tech Stack

| Layer | Technologies |
| :--- | :--- |
| **Backend** | Node.js (ES Modules), Express 5, `mysql2/promise`, `zod`, `luxon`, `node-cron`, `bcrypt`, `jsonwebtoken` |
| **Delivery & Security** | `web-push` (VAPID), `nodemailer` (pooled SMTP), `helmet`, `cors`, `express-rate-limit`, `morgan` |
| **Frontend** | React 19, Vite, Tailwind CSS v4, React Router v7, Lucide React |
| **Database** | MySQL 8.0+ (InnoDB, `utf8mb4_unicode_ci`, zero ORM — raw parameterized SQL) |
| **Testing & Linting** | Vitest, Supertest, Oxlint |

---

## Project Layout

```text
Notification_System/
├── README.md                 # Project overview, setup, and API reference
├── ARCHITECTURE.md           # Design decisions, lifecycle rules, and remaining production gaps
├── backend/                  # Express API, MySQL migrations, cron scheduler, and Vitest suite
│   ├── src/channels/         # Push, Email, and SMS adapters
│   ├── src/controllers/      # Route handlers + Zod schemas
│   ├── src/db/               # Schema, seeds, sequential SQL migrations, and runner
│   ├── src/services/         # Dispatch engine, audit logger, and retry worker
│   └── tests/                # Vitest + Supertest integration suites
└── frontend/                 # React 19 SPA + Vite dev proxy + Web Push Service Worker (public/sw.js)
```

More module details: [backend/README.md](backend/README.md) | [frontend/README.md](frontend/README.md)

---

## Quick Start

### 1. Prerequisites
* **Node.js** v20+ (tested on v22)
* **MySQL** 8.0+ (needed for `VIRTUAL` generated columns and `FOR UPDATE ... SKIP LOCKED`)

### 2. Create Database
```sql
CREATE DATABASE remainder_db CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
```

### 3. Backend Setup & Migrations
```bash
cd backend
cp .env.example .env
# Edit .env with your MySQL credentials, JWT_SECRET, and optional SMTP / VAPID / SMS settings

npm install
npm run db:migrate
npm run dev
```
Backend runs at `http://localhost:5000` (health check: `GET /api/health`).

### 4. Frontend Setup
```bash
cd frontend
npm install
npm run dev
```
Frontend runs at `http://localhost:5173` and proxies `/api/*` requests to `http://localhost:5000`.

### 5. Running Tests & Checks
Backend tests run automatically against an isolated test database (`remainder_test_db` via `.env.test`, or `<DB_NAME>_test` if `.env.test` is absent) with external channels in console-fallback mode:
```bash
cd backend
npm test

cd ../frontend
npm run lint
npm run build
```

---

## API Reference

All responses follow `{ "success": true, "data": ... }` or `{ "success": false, "error": { "message", "code" } }`.

### Health & Auth
| Method | Endpoint | Access | Purpose |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/health` | Public | Server and MySQL connection check |
| `POST` | `/api/auth/register` | Public | Register a new account (rate-limited) |
| `POST` | `/api/auth/login` | Public | Authenticate and receive JWT (rate-limited) |
| `POST` | `/api/auth/forgot-password` | Public | Generate password reset token |
| `POST` | `/api/auth/reset-password` | Public | Reset password with valid token |
| `GET` | `/api/auth/me` | Authenticated | Fetch current user profile |
| `PUT` | `/api/auth/me` | Authenticated | Update name, phone, or timezone (recomputes reminder triggers) |

### Categories & Client Contacts
| Method | Endpoint | Access | Purpose |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/categories` | Authenticated | List system presets and user custom categories |
| `POST` | `/api/categories` | Authenticated | Create a custom category |
| `DELETE` | `/api/categories/:id` | Authenticated | Delete custom category (system presets return `403`) |
| `GET` | `/api/clients` | Authenticated | List client contacts owned by current account |
| `POST` | `/api/clients` | Authenticated | Add a client contact |
| `GET` | `/api/clients/:id` | Authenticated | Fetch a single owned client contact |
| `PUT` | `/api/clients/:id` | Authenticated | Update a client contact |
| `DELETE` | `/api/clients/:id` | Authenticated | Delete a client contact |

### Reminders & Notifications
| Method | Endpoint | Access | Purpose |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/reminders` | Authenticated | List reminders (`?status=...&client_id=...&category_id=...&search=...`) |
| `POST` | `/api/reminders` | Authenticated | Create reminder and calculate initial schedule |
| `GET` | `/api/reminders/:id` | Authenticated | Get reminder details and last 10 delivery logs |
| `PUT` | `/api/reminders/:id` | Authenticated | Update reminder fields and recalculate schedule if active |
| `PATCH` | `/api/reminders/:id/status` | Authenticated | Transition state: `complete`, `snooze`, `disable`, `enable` |
| `DELETE` | `/api/reminders/:id` | Authenticated | Delete a reminder |
| `GET` | `/api/notifications/push/vapid-key` | Authenticated | Fetch public VAPID key for browser push signup |
| `POST` | `/api/notifications/push/subscribe` | Authenticated | Register a device push subscription |
| `DELETE` | `/api/notifications/push/unsubscribe` | Authenticated | Remove a device push subscription |
| `GET` | `/api/notifications/logs` | Authenticated | View paginated delivery logs (`?page=&limit=&channel=&status=`) |

### Admin Backoffice (`superadmin` Only)
| Method | Endpoint | Access | Purpose |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/admin/metrics` | Superadmin | Account, reminder, and channel delivery counts |
| `GET` | `/api/admin/accounts` | Superadmin | Search/paginate accounts (`?page=&limit=&search=&role=&status=`) |
| `PATCH` | `/api/admin/accounts/:id/channels` | Superadmin | Enable/disable Email or SMS on an account, or change status |
| `GET` | `/api/admin/logs` | Superadmin | Search system-wide delivery logs |
| `GET` | `/api/admin/channels/status` | Superadmin | Inspect Push, SMTP, and SMS configuration and connectivity |
| `POST` | `/api/admin/channels/test` | Superadmin | Send a live or fallback test alert (`push`, `email`, or `sms`) |

---

## Deployment Notes

1. Copy `backend/.env.production.example` to `backend/.env` and generate strong secrets (`JWT_SECRET`, database credentials, VAPID keys via `npx web-push generate-vapid-keys`, live SMTP/SMS keys).
2. Run `cd backend && npm run db:migrate` before starting the server.
3. Build static frontend assets with `cd frontend && npm run build` (`frontend/dist/`).
4. Start the backend as a single instance (e.g., `pm2 start src/server.js --name "notification-api"`) behind Nginx with HTTPS (Web Push Service Workers require HTTPS outside `localhost`). See [ARCHITECTURE.md](ARCHITECTURE.md) before scaling horizontally.
