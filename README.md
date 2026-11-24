# 🔔 Full-Stack Notification & Reminder System

A high-performance, multi-tenant notification and reminder platform built with **Node.js, Express, raw MySQL (mysql2)**, and **React 19 + Tailwind CSS**. The system supports multi-channel notification dispatching (Web Push, Email, SMS), automated recurrence scheduling, exponential backoff retries, and comprehensive backoffice administration.

---

## 🏗️ Architecture & Core Philosophy

- **Zero ORM / Raw Parameterized SQL**: Strict multi-tenant isolation (`WHERE user_id = ?`) with parameterized queries preventing SQL injection and maximizing query predictability.
- **Fail-Fast Bootstrapping**: Environment variables are strictly validated with **Zod** on startup; the server halts immediately with human-readable errors if required configs or database connectivity fail.
- **Lead-Time Calculation Engine**: Reminders activate $X$ lead days before deadlines with configurable re-remind intervals (`daily`, `every_2_days`, `every_3_days`, `weekly`) and recurrence cycles (`daily`, `weekly`, `monthly`, `yearly`).
- **Resilient Delivery & Exponential Backoff**: Notification delivery tracks attempts and schedules retries with exponential backoff ($1\text{m}, 2\text{m}, 4\text{m}$) capped strictly at 3 attempts.
- **Graceful Shutdown**: Intercepts `SIGTERM` and `SIGINT` to halt cron jobs, drain in-flight requests, and cleanly close the MySQL connection pool.

---

## 🛠️ Tech Stack

| Layer | Technologies |
| :--- | :--- |
| **Backend** | Node.js (v22+), Express 5, `mysql2/promise`, `zod`, `luxon`, `node-cron`, `bcrypt`, `jsonwebtoken` |
| **Security & Middleware** | `helmet`, `cors`, `express-rate-limit`, Morgan |
| **Testing** | Vitest, Supertest (100% automated integration test coverage) |
| **Notification Channels** | Web Push (`web-push` / VAPID), Email (`nodemailer` / SMTP), SMS Gateway (HTTP adapter) with console fallbacks |
| **Frontend** | React 19, Vite, Tailwind CSS v4, Lucide React, React Router v7 |
| **Database** | MySQL 8.0+ (InnoDB, `utf8mb4_unicode_ci`) |

---

## 🚀 Getting Started

### 1. Prerequisites
- **Node.js**: `v20.x` or `v22.x`
- **MySQL Server**: `v8.0+`
- **npm** or **yarn**

### 2. Database Setup
Create a database for the application:
```sql
CREATE DATABASE remainder_db CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
```

### 3. Backend Setup & Migrations
```bash
cd backend

# Copy environment template
cp .env.example .env # or configure .env

# Install dependencies
npm install

# Run sequential raw SQL migrations
npm run db:migrate

# Start development server
npm run dev
```

### 4. Running Automated Integration Tests
The test suite runs with Vitest and Supertest across authentication, reminder calculation engines, RBAC barriers, and multi-tenant data isolation:
```bash
cd backend
npm test
```

### 5. Frontend Setup
```bash
cd frontend

# Install dependencies
npm install

# Start Vite development server
npm run dev

# Build for production
npm run build
```
Frontend runs at `http://localhost:5173` and automatically proxies `/api/*` to the backend at `http://localhost:5000`.

---

## 🌐 API Reference

### Authentication & Account
| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `POST` | `/api/auth/register` | Register new user account |
| `POST` | `/api/auth/login` | Authenticate and obtain JWT token |
| `GET` | `/api/auth/me` | Fetch authenticated user profile |
| `POST` | `/api/auth/forgot-password`| Request password reset token |
| `POST` | `/api/auth/reset-password` | Reset password using verified token |

### Reminders & Categories
| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/categories` | List system presets and user categories |
| `POST` | `/api/categories` | Create custom category |
| `GET` | `/api/reminders` | Query user reminders (`?status=...&category_id=...`) |
| `POST` | `/api/reminders` | Create reminder with lead days and recurrence |
| `GET` | `/api/reminders/:id` | Get reminder details (owner-scoped) |
| `PUT` | `/api/reminders/:id` | Update reminder schedule and channels |
| `PATCH` | `/api/reminders/:id/status`| Transition status (`complete`, `snooze`, `disable`, `enable`) |
| `DELETE` | `/api/reminders/:id` | Delete reminder (owner-scoped) |

### Managed Client Contacts
| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/clients` | List client contacts owned by account |
| `POST` | `/api/clients` | Create client profile |
| `GET` | `/api/clients/:id` | Get client details |
| `PUT` | `/api/clients/:id` | Update client contact information |
| `DELETE` | `/api/clients/:id` | Delete client contact |

### Notification Delivery & Logs
| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/notifications/vapid-key` | Public VAPID key for browser subscription |
| `POST` | `/api/notifications/push/subscribe` | Register browser push subscription |
| `POST` | `/api/notifications/push/unsubscribe` | Remove push subscription |
| `GET` | `/api/notifications/logs` | Delivery logs for user's reminders |

### Admin Backoffice (Superadmin Only)
| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/admin/metrics` | Platform overview (counts, statuses, delivery rates) |
| `GET` | `/api/admin/accounts` | Paginated accounts listing with search |
| `PATCH` | `/api/admin/accounts/:id/channels` | Toggle SMS/Email capabilities or suspend account |
| `GET` | `/api/admin/logs` | System-wide notification audit trail |

---

## 🔒 Production Deployment & Hardening Guide

1. **Environment Configuration**:
   Use `backend/.env.production.example` as a template. Generate a cryptographically secure 64-character JWT secret:
   ```bash
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   ```
2. **Process Management (PM2)**:
   Run using PM2 for cluster mode and zero-downtime restarts:
   ```bash
   pm2 start src/server.js --name "notification-api" -i max
   ```
3. **Web Push VAPID Generation**:
   ```bash
   npx web-push generate-vapid-keys
   ```
4. **Reverse Proxy (Nginx)**:
   Proxy traffic through Nginx with SSL termination (Let's Encrypt / Certbot) and configure standard proxy headers (`X-Forwarded-For`, `X-Forwarded-Proto`).
