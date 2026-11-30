# Backend — Notification & Reminder System

Node.js (ES Modules) + Express 5 + MySQL 8 backend powering reminder scheduling, multi-channel notification delivery, audit logging, and admin controls.

See the root [README.md](../README.md) for full API endpoints and [ARCHITECTURE.md](../ARCHITECTURE.md) for design details.

---

## Core Rules

1. **No ORMs:** All SQL runs through `mysql2/promise` with parameterized `?` placeholders.
2. **ES Modules Only:** Use `import` / `export` across all source and test files.
3. **Immutable Migrations:** Add new schema changes as sequential `.sql` files in `src/db/migrations/` and register them in `src/db/migrate.js`.
4. **UTC Triggers:** Store reminder schedule triggers in UTC (`next_trigger_at`) and keep user display dates/times timezone-aware via `luxon`.
5. **Never Commit Secrets:** `.env` and `.env.test` are gitignored. Use `.env.example`, `.env.test.example`, and `.env.production.example` as templates.

---

## Environment Files

| File | Purpose |
| :--- | :--- |
| `.env` | Local development config (`cp .env.example .env`) |
| `.env.test` | Optional isolated test DB config (`cp .env.test.example .env.test`). If absent, `npm test` automatically isolates to `<DB_NAME>_test` and disables external SMTP/SMS/VAPID sends. |
| `.env.production.example` | Reference configuration for production servers |

---

## Scripts

```bash
npm install          # Install dependencies
npm run db:migrate   # Run schema, category seeds, and all migrations idempotently
npm run dev          # Start API server + background cron scheduler with nodemon
npm start            # Start in standard Node mode (handles SIGTERM/SIGINT graceful shutdown)
npm test             # Run Vitest + Supertest integration suites against isolated test DB
```

---

## Folder Structure

```text
backend/
├── src/
│   ├── channels/        # Push (web-push), Email (nodemailer pooled), SMS (HTTP fetch), console fallbacks
│   ├── config/          # Zod env loader (env.js) and MySQL connection pool (db.js)
│   ├── controllers/     # Auth, password reset, categories, clients, reminders, push subs, logs, admin
│   ├── db/              # schema.sql, seeds/categories.sql, migrations/002..005, migrate.js
│   ├── middleware/      # JWT auth + RBAC, Zod request validation, rate limiters, error handler
│   ├── routes/          # Express route definitions mounted under /api/*
│   ├── scheduler/       # node-cron initialization and graceful drain
│   ├── services/        # dispatchEngine.js (SKIP LOCKED), loggerService.js, retryService.js
│   ├── utils/           # dateEngine.js (luxon calculations) and response.js helpers
│   └── server.js        # Express app setup and startup lifecycle
└── tests/               # globalSetup.js + 5 Vitest/Supertest integration test suites
```
